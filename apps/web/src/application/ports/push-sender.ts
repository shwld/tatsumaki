import type { PushSubscription } from "../../domain/entities/push-subscription";

export type PushNotificationPayload = {
  title: string;
  body: string;
  /** Path in the app that a click opens. */
  url: string;
  /** Notifications with the same tag replace each other on a device. */
  tag: string;
  /** Whom it is for, so that a browser can tell who else is signed in. */
  userId: string;
};

/** "gone" means the push service no longer knows the subscription. */
export type PushSendResult = "sent" | "gone" | "failed";

export interface PushSender {
  send(
    subscription: PushSubscription,
    payload: PushNotificationPayload,
  ): Promise<PushSendResult>;
}
