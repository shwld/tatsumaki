import { buildPushPayload } from "@block65/webcrypto-web-push";
import type {
  PushNotificationPayload,
  PushSender,
  PushSendResult,
} from "../../application/ports/push-sender";
import type { PushSubscription } from "../../domain/entities/push-subscription";

export type VapidKeys = {
  subject: string;
  publicKey: string;
  privateKey: string;
};

// A decision keeps an agent waiting, but a device off for a day can rely on
// the in-app notification.
const TTL_SECONDS = 24 * 60 * 60;
const TIMEOUT_MS = 10_000;

export class WebPushSender implements PushSender {
  constructor(private readonly vapid: VapidKeys) {}

  async send(
    subscription: PushSubscription,
    payload: PushNotificationPayload,
  ): Promise<PushSendResult> {
    try {
      const request = await buildPushPayload(
        { data: payload, options: { ttl: TTL_SECONDS, urgency: "high" } },
        {
          endpoint: subscription.endpoint,
          expirationTime: null,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        },
        this.vapid,
      );
      const response = await fetch(subscription.endpoint, {
        ...request,
        // The endpoint is limited to known hosts; a redirect would leave them.
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      await response.body?.cancel();
      if (response.ok) return "sent";
      if (response.status === 404 || response.status === 410) return "gone";
      console.error("Push service refused a notification", response.status);
    } catch (error) {
      // Only the name: messages can carry the endpoint.
      console.error(
        "Failed to send a push notification",
        error instanceof Error ? error.name : "unknown",
      );
    }
    return "failed";
  }
}
