import { err, ok, type Result } from "neverthrow";

export const ARTIFACT_MAX_PATH_BYTES = 512;

export type ArtifactPathError =
  | "INVALID_PERCENT_ENCODING"
  | "EMPTY_PATH"
  | "PATH_TOO_LONG"
  | "FORBIDDEN_CHARACTER"
  | "ABSOLUTE_PATH"
  | "EMPTY_SEGMENT"
  | "DOT_SEGMENT"
  | "NOT_NFC";

const FORBIDDEN_CHARACTERS = /[\\\u0000-\u001f\u007f]/;
const textEncoder = new TextEncoder();
const WINDOWS_FORBIDDEN_CHARACTERS = /[:<>"|?*]/;
const WINDOWS_RESERVED_NAMES =
  /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[1-9¹²³]) *$/i;
const WINDOWS_MAX_NAME_UTF16_UNITS = 255;

/**
 * Validates a path that is already a plain string (e.g. from a JSON body).
 * It is never percent-decoded and must already be NFC, so the client and the
 * server agree on the exact bytes that enter the tree digest.
 */
export function validateArtifactPath(
  path: string,
): Result<string, ArtifactPathError> {
  if (path.length === 0) return err("EMPTY_PATH");
  if (path.normalize("NFC") !== path) return err("NOT_NFC");
  if (FORBIDDEN_CHARACTERS.test(path)) return err("FORBIDDEN_CHARACTER");
  if (path.startsWith("/")) return err("ABSOLUTE_PATH");
  if (textEncoder.encode(path).length > ARTIFACT_MAX_PATH_BYTES) {
    return err("PATH_TOO_LONG");
  }

  for (const segment of path.split("/")) {
    if (segment === "") return err("EMPTY_SEGMENT");
    if (segment === "." || segment === "..") return err("DOT_SEGMENT");
  }

  return ok(path);
}

/**
 * Why a path cannot be created on Windows, or null. Applied to new publishes
 * only, so published versions stay readable. The CLI's `windows_incompatibility`
 * must reject the same names.
 */
export function findWindowsIncompatibility(path: string): string | null {
  for (const segment of path.split("/")) {
    if (segment.length > WINDOWS_MAX_NAME_UTF16_UNITS) {
      return "a name is longer than 255 characters";
    }
    if (segment.endsWith(".") || segment.endsWith(" ")) {
      return "a name ends with a dot or a space";
    }
    const forbidden = segment.match(WINDOWS_FORBIDDEN_CHARACTERS);
    if (forbidden) {
      return `a name contains "${forbidden[0]}", which Windows does not allow`;
    }
    const [stem = segment] = segment.split(".");
    if (WINDOWS_RESERVED_NAMES.test(stem)) {
      return `"${segment}" is a reserved name on Windows`;
    }
  }
  return null;
}

/** Canonicalizes a path taken from a URL: percent-decode once, then NFC. */
export function canonicalizeArtifactPath(
  rawPath: string,
): Result<string, ArtifactPathError> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return err("INVALID_PERCENT_ENCODING");
  }

  return validateArtifactPath(decoded.normalize("NFC"));
}

/** Returns canonical paths that collide when compared case-insensitively. */
export function findCaseInsensitiveDuplicates(
  canonicalPaths: readonly string[],
): string[] {
  const seen = new Map<string, string>();
  const duplicates = new Set<string>();
  for (const path of canonicalPaths) {
    const folded = path.toLowerCase();
    const existing = seen.get(folded);
    if (existing === undefined) {
      seen.set(folded, path);
    } else {
      duplicates.add(existing);
      duplicates.add(path);
    }
  }
  return [...duplicates];
}

/**
 * Returns canonical paths that are also a directory prefix of another path
 * (`a` and `a/b`), compared case-insensitively. Such a tree cannot be extracted.
 */
export function findFileDirectoryConflicts(
  canonicalPaths: readonly string[],
): string[] {
  const folded = new Set(canonicalPaths.map((path) => path.toLowerCase()));
  const conflicts = new Set<string>();
  for (const path of canonicalPaths) {
    const segments = path.toLowerCase().split("/");
    for (let end = 1; end < segments.length; end += 1) {
      if (folded.has(segments.slice(0, end).join("/"))) conflicts.add(path);
    }
  }
  return [...conflicts];
}
