import { CANARY_PATH, RECORDED_PATH, type RecordedRequest } from "./canary";
import { BASE_URL } from "./server";

export type FetchMetadata = {
  dest?: string;
  site?: string;
  mode?: string;
  origin?: string;
};

export async function recordedRequests(): Promise<RecordedRequest[]> {
  const response = await fetch(`${BASE_URL}${RECORDED_PATH}`);
  if (!response.ok) {
    throw new Error(`the recording proxy is not in front: ${response.status}`);
  }
  return (await response.json()) as RecordedRequest[];
}

export function canaryLines(requests: RecordedRequest[]): string[] {
  return requests
    .filter((request) => request.path.startsWith(CANARY_PATH))
    .map((request) => `${request.headers.host}${request.path}`);
}

/** Fetch Metadata of each file requested under one preview token. */
export async function contentFetchMetadata(
  token: string,
): Promise<Map<string, FetchMetadata>> {
  const prefix = `/artifact-content/${token}/`;
  const result = new Map<string, FetchMetadata>();
  for (const { path, headers } of await recordedRequests()) {
    if (!path.startsWith(prefix)) continue;
    const get = (name: string) => headers[name]?.toString();
    result.set(path.slice(prefix.length), {
      dest: get("sec-fetch-dest"),
      site: get("sec-fetch-site"),
      mode: get("sec-fetch-mode"),
      origin: get("origin"),
    });
  }
  return result;
}
