import type { Result } from "neverthrow";
import type {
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

export interface StoryDecisionRepository {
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
    actor: DecisionActor;
  }): Promise<Result<boolean, StoryDecisionRepositoryError>>;
}
