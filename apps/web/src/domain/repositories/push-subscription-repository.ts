import type { Result } from "neverthrow";
import type {
  PushSubscription,
  RegisteredPushSubscription,
} from "../entities/push-subscription";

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
  /** Removes one registration, not a later one of the same browser. */
  deleteById(id: string): Outcome<void>;
  /**
   * Removes the user's subscription of the browser named by `pushBrowserKey`,
   * however often it was registered again.
   */
  deleteBrowser(userId: string, browserKey: string): Outcome<void>;
  /**
   * The subscriptions of those `userIds` who are members of the project with a
   * role other than viewer at the time of the call.
   */
  listForProjectWriters(
    projectId: string,
    userIds: string[],
  ): Outcome<RegisteredPushSubscription[]>;
}
