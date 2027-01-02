import type { PushSubscriptionRepository } from "../../domain/repositories/push-subscription-repository";
import type { PushSender } from "../ports/push-sender";

/** What to tell whom about a new decision, whatever the way of telling. */
export type DecisionAnnouncement = {
  projectId: string;
  storyNumber: number;
  storyTitle: string;
  decisionNumber: number;
  question: string;
  recipientUserIds: string[];
};

const TITLE_LIMIT = 120;

export async function pushDecisionAnnouncement(
  deps: { subscriptions: PushSubscriptionRepository; sender: PushSender },
  announcement: DecisionAnnouncement,
): Promise<void> {
  const { projectId, storyNumber, decisionNumber } = announcement;
  const found = await deps.subscriptions.listForProjectWriters(
    projectId,
    announcement.recipientUserIds,
  );
  if (found.isErr()) {
    console.error("Failed to load the push subscriptions");
    return;
  }
  const heading = `#${storyNumber} ${announcement.storyTitle}`;
  const payload = {
    projectId,
    title:
      heading.length > TITLE_LIMIT
        ? `${heading.slice(0, TITLE_LIMIT - 1)}…`
        : heading,
    body: announcement.question,
    url: `/projects/${encodeURIComponent(projectId)}/stories/${storyNumber}`,
    tag: `decision:${projectId}:${decisionNumber}`,
  };
  await Promise.all(
    found.value.map(async (subscription) => {
      const result = await deps.sender.send(subscription, {
        ...payload,
        userId: subscription.userId,
      });
      if (result !== "gone") return;
      // By id: the answer is about this registration, and the browser may
      // have registered again while it was on the way.
      const deleted = await deps.subscriptions.deleteById(subscription.id);
      if (deleted.isErr()) {
        console.error("Failed to delete a push subscription");
      }
    }),
  );
}
