import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  getArtifact,
  listArtifactVersions,
  listArtifacts,
  updateArtifactMetadata,
} from "../../../application/usecases/artifacts/artifact-queries";
import type { ArtifactError } from "../../../application/usecases/artifacts/errors";
import type { Artifact } from "../../../domain/entities/artifact";
import type { ProjectMember } from "../../../domain/entities/project-member";
import { D1ArtifactRepository } from "../../../infrastructure/db/repositories/d1-artifact-repository";
import { D1ProjectRepository } from "../../../infrastructure/db/repositories/d1-project-repository";
import type { ProjectWriteGuardBindings } from "../../../infrastructure/entitlements/project-write-guard";
import type { CurrentUser } from "../../middleware/access-auth";
import {
  toArtifactFileResponse,
  toArtifactResponse,
  toArtifactVersionResponse,
} from "../artifacts/responses";
import { requireProjectAccess } from "./project-access";
import {
  readOnlyToolAnnotations,
  writeToolAnnotations,
} from "./tool-annotations";
import { toolFailure, toolJson, type ToolResult } from "./tool-result";

const projectIdField = z.string().min(1).describe("The project ID");
const artifactIdField = z
  .string()
  .min(1)
  .describe("The artifact ID (see list_artifacts)");

function artifactFailure(error: ArtifactError): ToolResult {
  return toolFailure(`${error.code}: ${error.message}`);
}

export function registerArtifactTools(
  server: McpServer,
  {
    db,
    env,
    currentUser,
    origin,
  }: {
    db: D1Database;
    env: ProjectWriteGuardBindings;
    currentUser: CurrentUser;
    /** Origin of the web app, for the URLs that open an artifact. */
    origin: string;
  },
) {
  const projectRepository = new D1ProjectRepository(db);
  const artifactRepository = new D1ArtifactRepository(db);

  async function withMember(
    projectId: string,
    run: (member: ProjectMember) => Promise<ToolResult>,
    { write = false }: { write?: boolean } = {},
  ): Promise<ToolResult> {
    const access = await requireProjectAccess(
      projectRepository,
      projectId,
      currentUser.id,
      write ? env : undefined,
    );
    if (!access.ok) return access.response;
    if (write && access.member.role === "viewer") {
      return toolFailure("FORBIDDEN: Viewers cannot modify artifacts");
    }
    return run(access.member);
  }

  const latestUrl = (projectId: string, artifactId: string) =>
    `${origin}/projects/${encodeURIComponent(projectId)}/artifacts/${encodeURIComponent(artifactId)}`;
  const artifactOutput = (artifact: Artifact) => ({
    ...toArtifactResponse(artifact),
    latestUrl: latestUrl(artifact.projectId, artifact.id),
  });
  const versionUrl = (projectId: string, artifactId: string, version: number) =>
    `${latestUrl(projectId, artifactId)}/versions/${version}`;

  server.registerTool(
    "list_artifacts",
    {
      title: "List Artifacts",
      annotations: readOnlyToolAnnotations,
      description:
        "List the artifacts of a project. The caller's pinned artifacts come first.",
      inputSchema: z.object({
        projectId: projectIdField,
        archived: z
          .boolean()
          .optional()
          .describe("List archived artifacts instead of active ones"),
      }),
    },
    ({ projectId, archived }) =>
      withMember(projectId, async () => {
        const result = await listArtifacts(artifactRepository, {
          projectId,
          userId: currentUser.id,
          archived: archived === true,
        });
        if (result.isErr()) return artifactFailure(result.error);
        return toolJson({
          artifacts: result.value.map(({ artifact }) =>
            artifactOutput(artifact),
          ),
        });
      }),
  );

  server.registerTool(
    "get_artifact",
    {
      title: "Get Artifact",
      annotations: readOnlyToolAnnotations,
      description:
        "Get an artifact and its latest version, optionally with that version's file list. File contents are not returned.",
      inputSchema: z.object({
        projectId: projectIdField,
        artifactId: artifactIdField,
        files: z
          .boolean()
          .optional()
          .describe("Also list the files of the latest version"),
      }),
    },
    ({ projectId, artifactId, files }) =>
      withMember(projectId, async () => {
        const result = await getArtifact(artifactRepository, {
          projectId,
          artifactId,
        });
        if (result.isErr()) return artifactFailure(result.error);
        const { artifact, latest } = result.value;
        return toolJson({
          artifact: artifactOutput(artifact),
          latestVersion: latest
            ? {
                ...toArtifactVersionResponse(latest.version),
                versionUrl: versionUrl(
                  projectId,
                  artifactId,
                  latest.version.version,
                ),
              }
            : null,
          ...(files && latest
            ? { files: latest.files.map(toArtifactFileResponse) }
            : {}),
        });
      }),
  );

  server.registerTool(
    "list_artifact_versions",
    {
      title: "List Artifact Versions",
      annotations: readOnlyToolAnnotations,
      description: "List the versions of an artifact.",
      inputSchema: z.object({
        projectId: projectIdField,
        artifactId: artifactIdField,
      }),
    },
    ({ projectId, artifactId }) =>
      withMember(projectId, async () => {
        const result = await listArtifactVersions(artifactRepository, {
          projectId,
          artifactId,
        });
        if (result.isErr()) return artifactFailure(result.error);
        return toolJson({
          versions: result.value.map((version) => ({
            ...toArtifactVersionResponse(version),
            versionUrl: versionUrl(projectId, artifactId, version.version),
          })),
        });
      }),
  );

  async function updateMetadata(
    projectId: string,
    artifactId: string,
    change: { title?: string; archived?: boolean },
  ): Promise<ToolResult> {
    return withMember(
      projectId,
      async () => {
        const result = await updateArtifactMetadata(artifactRepository, {
          projectId,
          artifactId,
          ...change,
        });
        if (result.isErr()) return artifactFailure(result.error);
        return toolJson({ artifact: artifactOutput(result.value) });
      },
      { write: true },
    );
  }

  server.registerTool(
    "update_artifact",
    {
      title: "Update Artifact",
      annotations: writeToolAnnotations,
      description:
        "Change the title of an artifact. No new version is created. Viewers cannot modify artifacts.",
      inputSchema: z.object({
        projectId: projectIdField,
        artifactId: artifactIdField,
        title: z
          .string()
          .describe("1-200 characters without control characters"),
      }),
    },
    ({ projectId, artifactId, title }) =>
      updateMetadata(projectId, artifactId, { title }),
  );

  for (const archived of [true, false]) {
    server.registerTool(
      archived ? "archive_artifact" : "unarchive_artifact",
      {
        title: archived ? "Archive Artifact" : "Restore Artifact",
        annotations: writeToolAnnotations,
        description: archived
          ? "Remove an artifact from the default list (its versions are kept). Viewers cannot modify artifacts."
          : "Bring an archived artifact back into the default list. Viewers cannot modify artifacts.",
        inputSchema: z.object({
          projectId: projectIdField,
          artifactId: artifactIdField,
        }),
      },
      ({ projectId, artifactId }) =>
        updateMetadata(projectId, artifactId, { archived }),
    );
  }
}
