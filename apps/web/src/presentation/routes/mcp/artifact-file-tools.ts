import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  getArtifact,
  getArtifactFileContent,
  getArtifactVersion,
} from "../../../application/usecases/artifacts/artifact-queries";
import { artifactError } from "../../../application/usecases/artifacts/errors";
import {
  publishArtifactFiles,
  type PublishArtifactFilesInput,
} from "../../../application/usecases/artifacts/publish-artifact-files";
import { R2ArtifactObjectStore } from "../../../infrastructure/storage/r2-artifact-object-store";
import {
  toArtifactFileResponse,
  toArtifactVersionResponse,
} from "../artifacts/responses";
import {
  decodeArtifactFileContent,
  encodeArtifactFileContent,
  MCP_ARTIFACT_LIMITS,
} from "./artifact-file-content";
import {
  artifactFailure,
  artifactIdField,
  createArtifactToolContext,
  projectIdField,
  type ArtifactToolDependencies,
} from "./artifact-tool-context";
import {
  readOnlyToolAnnotations,
  writeToolAnnotations,
} from "./tool-annotations";
import { toolFailure, toolJson, type ToolResult } from "./tool-result";

const versionField = z.number().int().min(1);

const publishFields = {
  entrypoint: z
    .string()
    .describe("The path of the HTML file to open, e.g. index.html"),
  files: z
    .array(
      z.object({
        path: z
          .string()
          .describe("Relative path inside the artifact, separated by /"),
        content: z.string(),
        encoding: z
          .enum(["utf-8", "base64"])
          .optional()
          .describe("How content is encoded. Default: utf-8"),
      }),
    )
    .describe(
      "Every file of the version; files left out are not carried over from earlier versions",
    ),
  idempotencyKey: z
    .string()
    .describe(
      "1-255 printable ASCII characters, new for each publish. Repeat it only to retry the same call; use a new one after SESSION_EXPIRED",
    ),
};

const PUBLISH_LIMITS_NOTE = `Up to ${MCP_ARTIFACT_LIMITS.fileCount} files and ${MCP_ARTIFACT_LIMITS.totalBytes / 1024 / 1024} MiB in total (use tm artifact beyond that). The server cannot read local files, so send their contents.`;

const STORAGE_NOT_CONFIGURED =
  "STORAGE_ERROR: Artifact storage is not configured";

export function registerArtifactFileTools(
  server: McpServer,
  dependencies: ArtifactToolDependencies,
) {
  const { env, currentUser } = dependencies;
  const { artifactRepository, latestUrl, versionUrl, withMember } =
    createArtifactToolContext(dependencies);

  async function publish({
    files,
    ...input
  }: Omit<PublishArtifactFilesInput, "userId" | "role" | "files"> & {
    files: {
      path: string;
      content: string;
      encoding?: "utf-8" | "base64";
    }[];
  }): Promise<ToolResult> {
    return withMember(
      input.projectId,
      async (member) => {
        if (!env.ARTIFACTS) return toolFailure(STORAGE_NOT_CONFIGURED);
        const decoded = decodeArtifactFileContent(files);
        if (decoded.isErr()) return artifactFailure(decoded.error);

        const result = await publishArtifactFiles(
          artifactRepository,
          new R2ArtifactObjectStore(env.ARTIFACTS),
          {
            ...input,
            userId: currentUser.id,
            role: member.role,
            files: decoded.value,
          },
        );
        if (result.isErr()) return artifactFailure(result.error);
        const { artifactId, version } = result.value;
        return toolJson({
          ...result.value,
          latestUrl: latestUrl(input.projectId, artifactId),
          versionUrl: versionUrl(input.projectId, artifactId, version),
        });
      },
      { write: true },
    );
  }

  server.registerTool(
    "create_artifact",
    {
      title: "Create Artifact",
      annotations: writeToolAnnotations,
      description: `Publish files as a new artifact. ${PUBLISH_LIMITS_NOTE} Viewers cannot modify artifacts.`,
      inputSchema: z.object({
        projectId: projectIdField,
        title: z
          .string()
          .describe("1-200 characters without control characters"),
        ...publishFields,
      }),
    },
    (input) => publish(input),
  );

  server.registerTool(
    "publish_artifact_version",
    {
      title: "Publish Artifact Version",
      annotations: writeToolAnnotations,
      description: `Publish files as the next version of an artifact. ${PUBLISH_LIMITS_NOTE} Viewers cannot modify artifacts.`,
      inputSchema: z.object({
        projectId: projectIdField,
        artifactId: artifactIdField,
        baseVersion: versionField.describe(
          "The version these files were made from; a newer latest version is a conflict",
        ),
        ...publishFields,
      }),
    },
    (input) => publish(input),
  );

  server.registerTool(
    "get_artifact_version",
    {
      title: "Get Artifact Version",
      annotations: readOnlyToolAnnotations,
      description:
        "Get one version of an artifact and its file list. File contents are not returned (see read_artifact_file).",
      inputSchema: z.object({
        projectId: projectIdField,
        artifactId: artifactIdField,
        version: versionField,
      }),
    },
    ({ projectId, artifactId, version }) =>
      withMember(projectId, async () => {
        const result = await getArtifactVersion(artifactRepository, {
          projectId,
          artifactId,
          version,
        });
        if (result.isErr()) return artifactFailure(result.error);
        return toolJson({
          version: {
            ...toArtifactVersionResponse(result.value.version),
            versionUrl: versionUrl(projectId, artifactId, version),
          },
          files: result.value.files.map(toArtifactFileResponse),
        });
      }),
  );

  server.registerTool(
    "read_artifact_file",
    {
      title: "Read Artifact File",
      annotations: readOnlyToolAnnotations,
      description: `Read one file of an artifact version. Text comes back as utf-8, anything else as base64. Files over ${MCP_ARTIFACT_LIMITS.readFileBytes / 1024 / 1024} MiB need tm artifact download.`,
      inputSchema: z.object({
        projectId: projectIdField,
        artifactId: artifactIdField,
        path: z.string().describe("A path from the version's file list"),
        version: versionField
          .optional()
          .describe("Defaults to the latest version"),
      }),
    },
    ({ projectId, artifactId, path, version }) =>
      withMember(projectId, async () => {
        if (!env.ARTIFACTS) return toolFailure(STORAGE_NOT_CONFIGURED);
        let target = version;
        if (target === undefined) {
          const found = await getArtifact(artifactRepository, {
            projectId,
            artifactId,
          });
          if (found.isErr()) return artifactFailure(found.error);
          target = found.value.artifact.latestVersion ?? undefined;
        }
        if (target === undefined) {
          return artifactFailure(
            artifactError("VERSION_NOT_FOUND", "Version not found"),
          );
        }

        const detail = await getArtifactVersion(artifactRepository, {
          projectId,
          artifactId,
          version: target,
        });
        if (detail.isErr()) return artifactFailure(detail.error);
        const file = detail.value.files.find((item) => item.path === path);
        if (!file) {
          return artifactFailure(
            artifactError("FILE_NOT_FOUND", "File not found"),
          );
        }
        if (file.size > MCP_ARTIFACT_LIMITS.readFileBytes) {
          return artifactFailure(
            artifactError(
              "FILE_TOO_LARGE",
              "File is too large to return; use tm artifact download",
            ),
          );
        }

        const content = await getArtifactFileContent(
          artifactRepository,
          new R2ArtifactObjectStore(env.ARTIFACTS),
          {
            projectId,
            artifactId,
            version: target,
            rawPath: path.split("/").map(encodeURIComponent).join("/"),
          },
        );
        if (content.isErr()) return artifactFailure(content.error);
        const bytes = new Uint8Array(
          await new Response(content.value.object.body).arrayBuffer(),
        );
        return toolJson({
          version: target,
          ...toArtifactFileResponse(file),
          ...encodeArtifactFileContent(bytes, file.contentType),
        });
      }),
  );
}
