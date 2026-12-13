import { err, ok, type Result } from "neverthrow";
import {
  artifactError,
  type ArtifactError,
} from "../../../application/usecases/artifacts/errors";

/**
 * Contents travel inside one tool call, so they are held in memory in full and
 * each file costs D1 queries in the same Worker invocation.
 * https://developers.cloudflare.com/d1/platform/limits/
 */
export const MCP_ARTIFACT_LIMITS = {
  fileCount: 100,
  totalBytes: 5 * 1024 * 1024,
  readFileBytes: 5 * 1024 * 1024,
} as const;

export function decodeArtifactFileContent(
  files: readonly {
    path: string;
    content: string;
    encoding?: "utf-8" | "base64";
  }[],
): Result<{ path: string; bytes: Uint8Array<ArrayBuffer> }[], ArtifactError> {
  if (files.length > MCP_ARTIFACT_LIMITS.fileCount) {
    return err(artifactError("TOO_MANY_FILES", "Too many files"));
  }

  const decoded: { path: string; bytes: Uint8Array<ArrayBuffer> }[] = [];
  let totalBytes = 0;
  const tooLarge = () =>
    err(artifactError("TOTAL_TOO_LARGE", "Total size is too large"));
  for (const file of files) {
    // Refuses before decoding allocates a copy. UTF-8 never has fewer bytes
    // than the string has code units; base64 is allowed room for line breaks.
    const remaining = MCP_ARTIFACT_LIMITS.totalBytes - totalBytes;
    const maxLength =
      file.encoding === "base64" ? 2 * remaining + 4 : remaining;
    if (file.content.length > maxLength) return tooLarge();
    let bytes: Uint8Array<ArrayBuffer>;
    if (file.encoding === "base64") {
      try {
        bytes = Uint8Array.from(atob(file.content), (char) =>
          char.charCodeAt(0),
        );
      } catch {
        return err(
          artifactError(
            "INVALID_REQUEST",
            `content of ${file.path} is not valid base64`,
          ),
        );
      }
    } else {
      bytes = new TextEncoder().encode(file.content);
    }
    totalBytes += bytes.byteLength;
    if (totalBytes > MCP_ARTIFACT_LIMITS.totalBytes) return tooLarge();
    decoded.push({ path: file.path, bytes });
  }
  return ok(decoded);
}

const TEXT_CONTENT_TYPE = /^(text\/|application\/json|image\/svg\+xml)/;

/** base64 unless the bytes survive a round trip through a JSON string. */
export function encodeArtifactFileContent(
  bytes: Uint8Array,
  contentType: string,
): { encoding: "utf-8" | "base64"; content: string } {
  if (TEXT_CONTENT_TYPE.test(contentType)) {
    try {
      const content = new TextDecoder("utf-8", {
        fatal: true,
        ignoreBOM: true,
      }).decode(bytes);
      return { encoding: "utf-8", content };
    } catch {
      // Not UTF-8 despite its extension.
    }
  }
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    chunks.push(
      String.fromCharCode(...bytes.subarray(offset, offset + 0x8000)),
    );
  }
  return { encoding: "base64", content: btoa(chunks.join("")) };
}
