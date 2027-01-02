const ENDPOINT = "/api/auth/me/push-subscription";
const WORKER_URL = "/push-sw.js";

export function isWebPushSupported(): boolean {
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

async function send(method: string, path: string, body: unknown) {
  const response = await fetch(path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  return response;
}

export async function fetchPushPublicKey(): Promise<string | null> {
  const response = await fetch(ENDPOINT);
  if (!response.ok) throw new Error(`Request failed: ${response.status}`);
  return ((await response.json()) as { publicKey: string | null }).publicKey;
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** Whether this browser receives notifications for the signed-in person. */
export async function isPushRegistered(): Promise<boolean> {
  const subscription = await currentSubscription();
  if (!subscription) return false;
  const response = await send("POST", `${ENDPOINT}/status`, {
    endpoint: subscription.endpoint,
  });
  return ((await response.json()) as { registered: boolean }).registered;
}

function decodeKey(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function isSameKey(current: ArrayBuffer | null, expected: Uint8Array) {
  if (!current) return false;
  const bytes = new Uint8Array(current);
  return (
    bytes.length === expected.length &&
    bytes.every((byte, index) => byte === expected[index])
  );
}

/** Call only after permission was granted. */
export async function enablePush(publicKey: string): Promise<void> {
  await navigator.serviceWorker.register(WORKER_URL);
  const registration = await navigator.serviceWorker.ready;
  const key = decodeKey(publicKey);
  let subscription = await registration.pushManager.getSubscription();
  // A subscription is bound to one server key, so a replaced key needs a new one.
  if (
    subscription &&
    !isSameKey(subscription.options.applicationServerKey, key)
  ) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  await send("PUT", ENDPOINT, subscription.toJSON());
}

export async function disablePush(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await send("DELETE", ENDPOINT, { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}
