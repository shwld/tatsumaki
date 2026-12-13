import { z } from "zod";
import type { ArtifactError } from "../../../application/usecases/artifacts/errors";
import type { ProjectMember } from "../../../domain/entities/project-member";
import { D1ArtifactRepository } from "../../../infrastructure/db/repositories/d1-artifact-repository";
import { D1ProjectRepository } from "../../../infrastructure/db/repositories/d1-project-repository";
import type { ProjectWriteGuardBindings } from "../../../infrastructure/entitlements/project-write-guard";
import { R2ArtifactObjectStore } from "../../../infrastructure/storage/r2-artifact-object-store";
import type { CurrentUser } from "../../middleware/access-auth";
import { requireProjectAccess } from "./project-access";
import { toolFailure, type ToolResult } from "./tool-result";

export const projectIdField = z.string().min(1).describe("The project ID");
export const artifactIdField = z
  .string()
  .min(1)
  .describe("The artifact ID (see list_artifacts)");

export function artifactFailure(error: ArtifactError): ToolResult {
  return toolFailure(`${error.code}: ${error.message}`);
}

export type ArtifactToolDependencies = {
  db: D1Database;
  env: ProjectWriteGuardBindings & { ARTIFACTS?: R2Bucket };
  currentUser: CurrentUser;
  /** Origin of the web app, for the URLs that open an artifact. */
  origin: string;
};

export function createArtifactToolContext({
  db,
  env,
  currentUser,
  origin,
}: ArtifactToolDependencies) {
  const projectRepository = new D1ProjectRepository(db);

  const latestUrl = (projectId: string, artifactId: string) =>
    `${origin}/projects/${encodeURIComponent(projectId)}/artifacts/${encodeURIComponent(artifactId)}`;

  return {
    artifactRepository: new D1ArtifactRepository(db),
    /** null when the deployment has no artifact bucket. */
    objectStore: env.ARTIFACTS
      ? new R2ArtifactObjectStore(env.ARTIFACTS)
      : null,
    latestUrl,
    versionUrl: (projectId: string, artifactId: string, version: number) =>
      `${latestUrl(projectId, artifactId)}/versions/${version}`,
    async withMember(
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
    },
  };
}
