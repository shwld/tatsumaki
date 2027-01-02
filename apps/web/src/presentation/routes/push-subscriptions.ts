import { type Context, Hono } from "hono";
import {
  parsePushEndpoint,
  parsePushSubscription,
  pushBrowserKey,
} from "../../domain/entities/push-subscription";
import { D1ProjectRepository } from "../../infrastructure/db/repositories/d1-project-repository";
import { D1PushSubscriptionRepository } from "../../infrastructure/db/repositories/d1-push-subscription-repository";
import type { Env } from "../../index";
import { rememberPushBrowser } from "../push-browser-cookie";
import { resolveVapidKeys } from "../web-push";

// The signed-in person's own browsers, on the Web only. No response carries an
// endpoint or its keys.
export const pushSubscriptionsRoute = new Hono<Env>();

const BASE = "/auth/me/push-subscription";

const repositoryOf = (c: Context<Env>) =>
  new D1PushSubscriptionRepository(c.env.DB);

const vapidOf = (c: Context<Env>) =>
  resolveVapidKeys(c.env, new URL(c.req.url).origin);

const readJson = (c: Context<Env>) =>
  c.req.json<{ endpoint?: unknown } | null>().catch(() => null);

const failed = (c: Context<Env>) =>
  c.json({ error: "Failed to handle the subscription" }, 500);

/**
 * Who is signed in here and whether they are in the project, for the service
 * worker to check before it shows what a notification is about.
 */
export const pushViewerRoute = new Hono<Env>().get(
  `${BASE}/viewer`,
  async (c) => {
    const userId = c.get("currentUser").id;
    const member = await new D1ProjectRepository(c.env.DB).findMember(
      c.req.query("project") ?? "",
      userId,
    );
    if (member.isErr()) return failed(c);
    c.header("Cache-Control", "no-store");
    return c.json({ userId, member: member.value !== null });
  },
);

pushSubscriptionsRoute.get(BASE, (c) =>
  c.json({ publicKey: vapidOf(c)?.publicKey ?? null }),
);

pushSubscriptionsRoute.put(BASE, async (c) => {
  if (!vapidOf(c)) {
    return c.json({ error: "Web Push is not configured" }, 503);
  }
  const subscription = parsePushSubscription(await readJson(c));
  if (subscription.isErr()) return c.json({ error: subscription.error }, 400);
  const userId = c.get("currentUser").id;
  const saved = await repositoryOf(c).save(userId, subscription.value);
  if (saved.isErr()) return failed(c);
  rememberPushBrowser(
    c,
    await pushBrowserKey(subscription.value.endpoint),
    userId,
  );
  return c.body(null, 204);
});

// A POST keeps the endpoint out of URLs, and so out of logs.
pushSubscriptionsRoute.post(`${BASE}/status`, async (c) => {
  const endpoint = parsePushEndpoint((await readJson(c))?.endpoint);
  if (endpoint.isErr()) return c.json({ registered: false });
  const owned = await repositoryOf(c).isOwnedBy(
    c.get("currentUser").id,
    endpoint.value,
  );
  if (owned.isErr()) return failed(c);
  return c.json({ registered: owned.value });
});

pushSubscriptionsRoute.delete(BASE, async (c) => {
  const endpoint = parsePushEndpoint((await readJson(c))?.endpoint);
  if (endpoint.isErr()) return c.json({ error: endpoint.error }, 400);
  const deleted = await repositoryOf(c).deleteOwn(
    c.get("currentUser").id,
    endpoint.value,
  );
  if (deleted.isErr()) return failed(c);
  return c.body(null, 204);
});
