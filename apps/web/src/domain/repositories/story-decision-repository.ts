import type { Result } from "neverthrow";
import type {
  DecisionAnswer,
  DecisionComponent,
  DecisionStatus,
  StoryDecision,
} from "../entities/story-decision";
import type { CreateNotificationInput } from "./notification-repository";

export const STORY_DECISION_REPOSITORY_ERROR =
  "STORY_DECISION_REPOSITORY_ERROR" as const;
export type StoryDecisionRepositoryError =
  typeof STORY_DECISION_REPOSITORY_ERROR;

export type DecisionActor = { userId: string; name: string };

/** An open or answered decision as the Web shows it. */
export type PendingDecision = StoryDecision & {
  projectId: string;
  storyTitle: string;
  storyStatus: string;
  isAssignedToMe: boolean;
};

export interface StoryDecisionRepository {
  /**
   * Open and answered decisions, oldest first, of one story or of every
   * project the user belongs to. Archived stories are left out.
   */
  listPending(input: {
    userId: string;
    projectId?: string;
    storyId?: string;
  }): Promise<Result<PendingDecision[], StoryDecisionRepositoryError>>;

  /**
   * Saves the answer while the decision is open or answered, together with its
   * activity and the comment that sums it up. False when it was neither, or
   * the story is archived.
   */
  answer(input: {
    projectId: string;
    number: number;
    answer: DecisionAnswer;
    actor: DecisionActor;
    comment: {
      id: string;
      body: string;
      createdAt: string;
      notifications: CreateNotificationInput[];
    };
  }): Promise<Result<boolean, StoryDecisionRepositoryError>>;

  /**
   * Saves the decision, its activity and the notifications together. Returns
   * null when the story is missing or archived.
   */
  create(input: {
    id: string;
    projectId: string;
    storyId: string;
    question: string;
    context: string;
    components: DecisionComponent[];
    actor: DecisionActor;
    notifications: CreateNotificationInput[];
  }): Promise<Result<number | null, StoryDecisionRepositoryError>>;

  findByNumber(
    projectId: string,
    number: number,
  ): Promise<Result<StoryDecision | null, StoryDecisionRepositoryError>>;

  /** Oldest first. `after` is the last number of the previous page. */
  list(
    projectId: string,
    input: { status?: DecisionStatus; after?: number; limit: number },
  ): Promise<Result<StoryDecision[], StoryDecisionRepositoryError>>;

  /** Moves the decision out of one of `from`; false when it was in none. */
  transition(input: {
    projectId: string;
    number: number;
    from: DecisionStatus[];
    to: "acknowledged" | "cancelled";
    /**
     * The answer revision the agent read. Without it, only an answer that was
     * never replaced can be acknowledged.
     */
    revision?: number;
    actor: DecisionActor;
  }): Promise<Result<boolean, StoryDecisionRepositoryError>>;
}
