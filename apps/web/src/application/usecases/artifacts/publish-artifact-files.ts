import { err, ok, type Result } from "neverthrow";
import type { ArtifactObjectStore } from "../../ports/artifact-object-store";
import { computeArtifactTreeDigest } from "../../../domain/artifacts/manifest";
import { sha256Hex } from "../../../domain/artifacts/sha256";
import type { ProjectMemberRole } from "../../../domain/entities/project-member";
import type { ArtifactRepository } from "../../../domain/repositories/artifact-repository";
import { createArtifactUpload } from "./create-artifact-upload";
import type { ArtifactError } from "./errors";
import { finalizeArtifactUpload } from "./finalize-artifact-upload";
import { uploadArtifactFile } from "./upload-artifact-file";

export type PublishArtifactFilesInput = {
  projectId: string;
  userId: string;
  role: ProjectMemberRole;
  idempotencyKey: string;
  artifactId?: string;
  title?: string;
  baseVersion?: number;
  entrypoint: string;
  files: { path: string; bytes: Uint8Array<ArrayBuffer> }[];
};

export type PublishedArtifactFiles = {
  artifactId: string;
  version: number;
  /** The files equal the latest version, so no version was created. */
  noop: boolean;
};

/**
 * The upload protocol for a caller that holds every file at once. Calling it
 * again with the same key sends only what the server does not have yet.
 */
export async function publishArtifactFiles(
  repository: ArtifactRepository,
  objectStore: ArtifactObjectStore,
  input: PublishArtifactFilesInput,
): Promise<Result<PublishedArtifactFiles, ArtifactError>> {
  const { projectId, userId, files, ...upload } = input;
  const manifest = await Promise.all(
    files.map(async (file) => ({
      path: file.path,
      size: file.bytes.byteLength,
      sha256: await sha256Hex(file.bytes),
    })),
  );

  const created = await createArtifactUpload(repository, {
    ...upload,
    projectId,
    userId,
    treeDigest: await computeArtifactTreeDigest(manifest),
    files: manifest,
  });
  if (created.isErr()) return err(created.error);
  if (created.value.kind === "noop") {
    return ok({
      artifactId: created.value.artifact.id,
      version: created.value.version,
      noop: true,
    });
  }

  const { session, uploadedPaths } = created.value;
  const uploaded = new Set(uploadedPaths);
  const pending =
    session.status === "published"
      ? []
      : files.filter((file) => !uploaded.has(file.path));
  for (const file of pending) {
    const stored = await uploadArtifactFile(repository, objectStore, {
      projectId,
      userId,
      sessionId: session.id,
      rawPath: file.path.split("/").map(encodeURIComponent).join("/"),
      body: new Blob([file.bytes]).stream(),
    });
    if (stored.isErr()) return err(stored.error);
  }

  const published = await finalizeArtifactUpload(repository, {
    projectId,
    userId,
    sessionId: session.id,
  });
  if (published.isErr()) return err(published.error);
  return ok({ ...published.value, noop: false });
}
