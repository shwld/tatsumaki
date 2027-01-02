import {
  type DecisionAnnouncement,
  pushDecisionAnnouncement,
} from "../application/usecases/push-decision-announcement";
import { D1PushSubscriptionRepository } from "../infrastructure/db/repositories/d1-push-subscription-repository";
import {
  type VapidKeys,
  WebPushSender,
} from "../infrastructure/push/web-push-sender";
import type { Bindings } from "../index";

/** `null` while the keys are not set, which turns Web Push off. */
export function resolveVapidKeys(
  env: Bindings,
  origin: string,
): VapidKeys | null {
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  // The push service's contact for this sender (RFC 8292 §2.1).
  return {
    publicKey,
    privateKey,
    subject: env.VAPID_SUBJECT?.trim() || origin,
  };
}

/**
 * Sends after the response, so a slow or failing push service never delays or
 * fails the request that raised the decision.
 */
export function decisionAnnouncer(
  env: Bindings,
  origin: string,
  defer: (work: Promise<unknown>) => void,
): (announcement: DecisionAnnouncement) => void {
  return (announcement) => {
    const vapid = resolveVapidKeys(env, origin);
    if (!vapid) return;
    defer(
      pushDecisionAnnouncement(
        {
          subscriptions: new D1PushSubscriptionRepository(env.DB),
          sender: new WebPushSender(vapid),
        },
        announcement,
      ).catch(() => console.error("Failed to announce a decision")),
    );
  };
}
