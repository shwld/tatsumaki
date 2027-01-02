import type { Result } from "neverthrow";
import type { PushSubscription } from "../entities/push-subscription";

export const PUSH_SUBSCRIPTION_REPOSITORY_ERROR =
  "PUSH_SUBSCRIPTION_REPOSITORY_ERROR" as const;
export type PushSubscriptionRepositoryError =
  typeof PUSH_SUBSCRIPTION_REPOSITORY_ERROR;

type Outcome<T> = Promise<Result<T, PushSubscriptionRepositoryError>>;

export interface PushSubscriptionRepository {
  /**
   * Gives this browser's subscription to `userId`, taking it over from whoever
   * had it, and returns its new id.
   */
  save(userId: string, subscription: PushSubscription): Outcome<string>;
  isOwnedBy(userId: string, endpoint: string): Outcome<boolean>;
  /** Removes only the user's own subscription. */
  deleteOwn(userId: string, endpoint: string): Outcome<void>;
  deleteById(id: string): Outcome<void>;
  deleteByEndpoint(endpoint: string): Outcome<void>;
  /**
   * The subscriptions of those `userIds` who are members of the project with a
   * role other than viewer at the time of the call.
   */
  listForProjectWriters(
    projectId: string,
    userIds: string[],
  ): Outcome<PushSubscription[]>;
}
