import { err, ok, type Result } from "neverthrow";

export type PushSubscription = {
  endpoint: string;
  p256dh: string;
  auth: string;
};

/** A subscription as registered; registering again gives it a new id. */
export type RegisteredPushSubscription = PushSubscription & {
  id: string;
  userId: string;
};

/** Names a browser's subscription without revealing its endpoint. */
export async function pushBrowserKey(endpoint: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(endpoint),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export const MAX_PUSH_SUBSCRIPTIONS_PER_USER = 10;

// The endpoint is a URL sent by the user and fetched by the server, so only
// the push services of the major browsers are accepted.
const HOSTS = new Set([
  "fcm.googleapis.com",
  // Chrome's non-stable channels and unbranded Chromium.
  "jmt17.google.com",
  "updates.push.services.mozilla.com",
]);
const HOST_SUFFIXES = [".push.apple.com", ".notify.windows.com"];

export function parsePushEndpoint(value: unknown): Result<string, string> {
  if (typeof value !== "string" || value.length > 2048) {
    return err("endpoint is invalid");
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return err("endpoint is invalid");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) {
    return err("endpoint is invalid");
  }
  const { hostname } = url;
  if (
    !HOSTS.has(hostname) &&
    !HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    return err("This push service is not supported");
  }
  return ok(url.href);
}

function decodedBytes(value: unknown): Uint8Array | null {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(value)) {
    return null;
  }
  try {
    const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

/** The shape of `PushSubscription.toJSON()` in the browser. */
export function parsePushSubscription(
  input: unknown,
): Result<PushSubscription, string> {
  const body = (input ?? {}) as {
    endpoint?: unknown;
    keys?: { p256dh?: unknown; auth?: unknown } | null;
  };
  const endpoint = parsePushEndpoint(body.endpoint);
  if (endpoint.isErr()) return err(endpoint.error);

  const p256dh = decodedBytes(body.keys?.p256dh);
  const auth = decodedBytes(body.keys?.auth);
  // An uncompressed P-256 point and a 16-byte secret (RFC 8291).
  if (p256dh?.length !== 65 || p256dh[0] !== 4 || auth?.length !== 16) {
    return err("keys are invalid");
  }
  return ok({
    endpoint: endpoint.value,
    p256dh: body.keys?.p256dh as string,
    auth: body.keys?.auth as string,
  });
}
