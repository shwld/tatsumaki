import type { AcceptancePolicy } from "../entities/project";
import type { Result } from "neverthrow";
import type {
  INVALID_STORY_IS_ICEBOX_ERROR,
  Story,
  StoryPoint,
  StoryPriorityHistory,
  StoryStatus,
  StoryType,
} from "../entities/story";
import type {
  StoryReviewUrl,
  STORY_REVIEW_URL_LIMIT_ERROR,
} from "../entities/story-review-url";

export type StoryBlockerPair = {
  blockingStoryId: string;
  blockedStoryId: string;
};

/**
 * Where a story lands among the non-Icebox stories. A before/after anchor is
 * checked by the same write that places the story: if the anchor was archived
 * or moved to the Icebox meanwhile, nothing is written.
 */
export type StoryPlacementTarget =
  | { position: "top" }
  | { position: "end" }
  | { position: "before" | "after"; anchorId: string };

export type CreateStoryInput = {
  projectId: string;
  title: string;
  description: string;
  type: StoryType;
  status: StoryStatus;
  storyPoint: StoryPoint | null;
  labelIds: string[];
  isIcebox: boolean;
  ownerIds: string[];
  requesterId: string | null;
  releaseDate?: string | null;
  placement?: StoryPlacementTarget;
  reviewUrls?: StoryReviewUrl[];
  reviewUrlCreatedBy?: string;
};

export type UpdateStoryInput = {
  projectId: string;
  id: string;
  title?: string;
  description?: string;
  type?: StoryType;
  status?: StoryStatus;
  /** The status the transition was validated against; the write fails if the stored status differs. */
  expectedStatus?: StoryStatus;
  /** Also fails the write if the status changed and came back since it was seen. */
  expectedStatusRevision?: number;
  /** Fails the write unless the project still lets agents accept (ADR-0022). */
  requireOpenAcceptance?: boolean;
  storyPoint?: StoryPoint | null;
  /** Replaces the whole label set. */
  labelIds?: string[];
  /** Applied atomically so concurrent edits do not remove each other's labels. */
  addLabelIds?: string[];
  removeLabelIds?: string[];
  /** Like labels, edited by adding and removing so that no edit is overwritten. */
  addReviewUrls?: StoryReviewUrl[];
  removeReviewUrls?: string[];
  reviewUrlCreatedBy?: string;
  /** Called with the URLs just before and after this write changed them. */
  onReviewUrlsWritten?: (change: { before: string[]; after: string[] }) => void;
  isIcebox?: boolean;
  /** Put the story at the top of the position order in the same write that takes it out of the Icebox. */
  moveToTop?: boolean;
  /** Takes precedence over `moveToTop`. Only valid for a story that stays outside the Icebox. */
  placement?: StoryPlacementTarget;
  ownerIds?: string[];
  requesterId?: string | null;
  releaseDate?: string | null;
};

export type StoryPosition = { id: string; position: number };

export type PlaceStoryNextToInput = {
  projectId: string;
  storyId: string;
  anchorStoryId: string;
  position: "before" | "after";
};

export type ReorderStoriesInput = {
  projectId: string;
  /** Subset of story IDs in desired order. Only these stories are repositioned; others retain their positions. */
  orderedIds: string[];
};
export type ReassignStoriesAcrossIterationsInput = {
  projectId: string;
  fromIterationId: string;
  toIterationId: string;
  statuses: StoryStatus[];
};

export type ListStoriesInput = {
  projectId: string;
  archived?: "exclude" | "include" | "only";
  query?: string;
  status?: StoryStatus;
  statuses?: StoryStatus[];
  types?: StoryType[];
  ownerId?: string;
  ownerIds?: string[];
  requesterId?: string;
  /** OR match: a story qualifies when it carries any of these labels. */
  labelIds?: string[];
  epicId?: string;
  epicIds?: string[];
  isIcebox?: boolean;
  iterationId?: string;
  excludeIterationId?: string;
  iterationDateScope?: "past" | "current" | "future";
  includeUnassignedIteration?: boolean;
  limit?: number;
  offset?: number;
  order?:
    | "positionAsc"
    | "statusChangedAtAsc"
    | "statusChangedAtDesc"
    | "currentAcceptedFirst"
    /**
     * UI panel order including its tie-breakers: Done (newest status change
     * first), Current (accepted first, oldest first), Backlog, Icebox.
     */
    | { panelCurrentIterationId: string | null };
  detailLevel?: "full" | "summary";
};

export type ListStoriesSummary = {
  total: number;
  totalPoints: number;
  pointsByIterationId: Record<string, number>;
};

/** Accepted stories only; used when rebuilding iterations after sprint calendar changes. */
export type AcceptedStoryIterationAnchor = {
  id: string;
  completedAt: string | null;
  statusChangedAt: string;
};

export const STORY_REPOSITORY_ERROR = "STORY_REPOSITORY_ERROR" as const;
export const STORY_OWNER_NOT_PROJECT_MEMBER_ERROR =
  "STORY_OWNER_NOT_PROJECT_MEMBER_ERROR" as const;
export const STORY_REQUESTER_NOT_PROJECT_MEMBER_ERROR =
  "STORY_REQUESTER_NOT_PROJECT_MEMBER_ERROR" as const;
export const ACCEPTANCE_REQUIRES_HUMAN_ERROR =
  "ACCEPTANCE_REQUIRES_HUMAN" as const;

export const STORY_STATUS_CHANGED_CONCURRENTLY_ERROR =
  "STORY_STATUS_CHANGED_CONCURRENTLY_ERROR" as const;
export const STORY_ARCHIVED_ERROR = "STORY_ARCHIVED_ERROR" as const;
export const STORY_LABEL_NOT_IN_PROJECT_ERROR =
  "STORY_LABEL_NOT_IN_PROJECT_ERROR" as const;
export const STORY_EPIC_NOT_FOUND_ERROR = "STORY_EPIC_NOT_FOUND_ERROR" as const;
export const STORY_PLACEMENT_ANCHOR_NOT_FOUND_ERROR =
  "STORY_PLACEMENT_ANCHOR_NOT_FOUND_ERROR" as const;
export const STORY_PLACEMENT_ANCHOR_NOT_IN_BACKLOG_ERROR =
  "STORY_PLACEMENT_ANCHOR_NOT_IN_BACKLOG_ERROR" as const;

export type StoryRepositoryError =
  | typeof STORY_REPOSITORY_ERROR
  | typeof STORY_OWNER_NOT_PROJECT_MEMBER_ERROR
  | typeof STORY_REQUESTER_NOT_PROJECT_MEMBER_ERROR
  | typeof STORY_EPIC_NOT_FOUND_ERROR
  | typeof STORY_PLACEMENT_ANCHOR_NOT_FOUND_ERROR
  | typeof STORY_PLACEMENT_ANCHOR_NOT_IN_BACKLOG_ERROR
  | typeof ACCEPTANCE_REQUIRES_HUMAN_ERROR
  | typeof STORY_STATUS_CHANGED_CONCURRENTLY_ERROR
  | typeof STORY_ARCHIVED_ERROR
  | typeof STORY_LABEL_NOT_IN_PROJECT_ERROR
  | typeof INVALID_STORY_IS_ICEBOX_ERROR
  | typeof STORY_REVIEW_URL_LIMIT_ERROR;

export interface StoryRepository {
  findAcceptancePolicy(
    projectId: string,
  ): Promise<Result<AcceptancePolicy, StoryRepositoryError>>;
  create(input: CreateStoryInput): Promise<Result<Story, StoryRepositoryError>>;
  findById(
    projectId: string,
    id: string,
  ): Promise<Result<Story | null, StoryRepositoryError>>;
  findByStoryNumber(
    projectId: string,
    storyNumber: number,
  ): Promise<Result<Story | null, StoryRepositoryError>>;
  update(
    input: UpdateStoryInput,
  ): Promise<Result<Story | null, StoryRepositoryError>>;
  delete(
    projectId: string,
    id: string,
  ): Promise<Result<boolean, StoryRepositoryError>>;
  list(input: ListStoriesInput): Promise<Result<Story[], StoryRepositoryError>>;
  summarize(
    input: ListStoriesInput,
  ): Promise<Result<ListStoriesSummary, StoryRepositoryError>>;
  /**
   * Places a story next to another one in the same Icebox / non-Icebox list,
   * atomically against the order at write time. Stories sharing a position are
   * ordered by id. The two stories end up with distinct positions, as reordering
   * by ids cannot swap tied ones. Fails when either story cannot take part, and
   * writes nothing when they are already adjacent and distinct. Returns the
   * resulting positions of that list.
   */
  placeNextTo(
    input: PlaceStoryNextToInput,
  ): Promise<Result<StoryPosition[], StoryRepositoryError>>;
  reorder(
    input: ReorderStoriesInput,
  ): Promise<Result<Story[] | null, StoryRepositoryError>>;
  reassignStoriesAcrossIterations(
    input: ReassignStoriesAcrossIterationsInput,
  ): Promise<Result<number, StoryRepositoryError>>;
  listPriorityHistory(
    projectId: string,
  ): Promise<Result<StoryPriorityHistory[], StoryRepositoryError>>;
  /** Resolves to false when the pair was already registered. */
  addBlocker(
    blockingStoryId: string,
    blockedStoryId: string,
  ): Promise<Result<boolean, StoryRepositoryError>>;
  listBlockerPairs(
    projectId: string,
  ): Promise<Result<StoryBlockerPair[], StoryRepositoryError>>;
  removeBlocker(
    blockingStoryId: string,
    blockedStoryId: string,
  ): Promise<Result<boolean, StoryRepositoryError>>;
  listByOwnerAcrossProjects(
    userId: string,
    projectIds: string[],
  ): Promise<Result<Story[], StoryRepositoryError>>;
  listAcceptedForIterationRebuild(
    projectId: string,
  ): Promise<Result<AcceptedStoryIterationAnchor[], StoryRepositoryError>>;
}
