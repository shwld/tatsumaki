import { err, ok, type Result } from "neverthrow";
import { PRESET_POINT_SCALES } from "./project";
import type { StoryReviewUrl } from "./story-review-url";

export const STORY_TYPES = ["feature", "bug", "chore", "release"] as const;
export const DEFAULT_STORY_POINTS = PRESET_POINT_SCALES.fibonacci;
export const STORY_STATUSES = [
  "Unstarted",
  "Started",
  "Finished",
  "Delivered",
  "Accepted",
  "Rejected",
] as const;
export const CARRY_OVER_STORY_STATUSES = [...STORY_STATUSES].filter(
  (status): status is StoryStatus => status !== "Accepted",
);

export type StoryType = (typeof STORY_TYPES)[number];
export type StoryPoint = number;
export type StoryStatus = (typeof STORY_STATUSES)[number];

export function canArchiveStory(status: StoryStatus): boolean {
  return status === "Unstarted" || status === "Rejected";
}

const RESOLVED_BLOCKER_STATUSES: readonly StoryStatus[] = [
  "Accepted",
  "Rejected",
];

export function isResolvedStoryStatus(status: StoryStatus): boolean {
  return RESOLVED_BLOCKER_STATUSES.includes(status);
}

export type StoryRelation = {
  id: string;
  storyNumber: number;
  title: string;
  status: StoryStatus;
};

/** A story is always created Unstarted so that it reaches Started (and an iteration) before any later status. */
export const INITIAL_STORY_STATUS: StoryStatus = "Unstarted";

const STORY_STATUS_TRANSITIONS: Record<StoryStatus, StoryStatus[]> = {
  Unstarted: ["Started"],
  Started: ["Unstarted", "Finished"],
  Finished: ["Started", "Delivered"],
  Delivered: ["Finished", "Accepted", "Rejected"],
  Accepted: ["Unstarted", "Started"],
  Rejected: ["Started"],
};

const ESTIMATE_REQUIRED_STATUSES: Set<StoryStatus> = new Set(["Started"]);

/** Story types that are exempt from the estimate requirement (PivotalTracker convention). */
const ESTIMATE_EXEMPT_TYPES: Set<StoryType> = new Set([
  "chore",
  "bug",
  "release",
]);

/**
 * Returns true if an estimate (storyPoint) is required before
 * transitioning to the given target status.
 * Chore and bug stories are exempt — only features require an estimate to Start.
 */
export function requiresEstimateForTransition(
  targetStatus: StoryStatus,
  storyPoint: number | null,
  storyType: StoryType,
): boolean {
  if (ESTIMATE_EXEMPT_TYPES.has(storyType)) {
    return false;
  }
  return ESTIMATE_REQUIRED_STATUSES.has(targetStatus) && storyPoint === null;
}

export function listAllowedStoryStatusTransitions(
  status: StoryStatus,
): StoryStatus[] {
  return STORY_STATUS_TRANSITIONS[status];
}

export function canTransitionStoryStatus(
  from: StoryStatus,
  to: StoryStatus,
): boolean {
  if (from === to) {
    return true;
  }

  return STORY_STATUS_TRANSITIONS[from].includes(to);
}

/**
 * Returns the statuses to pass through, in order and ending at `to`, to move
 * from `from` along STORY_STATUS_TRANSITIONS. Accepted and Rejected are only
 * ever the destination, never a stop on the way to another status. A directly
 * permitted transition is always the single step. Returns [] when from === to.
 */
export function resolveStoryStatusPath(
  from: StoryStatus,
  to: StoryStatus,
): StoryStatus[] {
  if (from === to) {
    return [];
  }
  const previous = new Map<StoryStatus, StoryStatus>();
  const visited = new Set<StoryStatus>([from]);
  let frontier: StoryStatus[] = [from];
  while (frontier.length > 0 && !visited.has(to)) {
    const next: StoryStatus[] = [];
    for (const status of frontier) {
      for (const candidate of STORY_STATUS_TRANSITIONS[status]) {
        if (visited.has(candidate)) continue;
        if (candidate !== to && RESOLVED_BLOCKER_STATUSES.includes(candidate)) {
          continue;
        }
        visited.add(candidate);
        previous.set(candidate, status);
        next.push(candidate);
      }
    }
    frontier = next;
  }
  const path: StoryStatus[] = [];
  for (
    let cursor: StoryStatus | undefined = to;
    cursor !== undefined && cursor !== from;
    cursor = previous.get(cursor)
  ) {
    path.unshift(cursor);
  }
  return path;
}

export const INVALID_STORY_IS_ICEBOX_ERROR =
  "INVALID_STORY_IS_ICEBOX_ERROR" as const;

/**
 * Domain invariant: isIcebox=true requires status=Unstarted and iterationId=null.
 *
 * - An explicit isIcebox=true that contradicts the resulting state is rejected.
 * - When the story is already in the Icebox and its status leaves Unstarted
 *   without an explicit isIcebox, it is taken out of the Icebox (starting work
 *   on a story schedules it) instead of rejecting the status change.
 *
 * Returns undefined when isIcebox should stay as it is.
 */
export function resolveStoryIsIcebox(input: {
  requested: boolean | undefined;
  current: { isIcebox: boolean; iterationId: string | null } | null;
  nextStatus: string;
}): Result<boolean | undefined, typeof INVALID_STORY_IS_ICEBOX_ERROR> {
  if (input.requested === true) {
    if (
      input.nextStatus !== "Unstarted" ||
      (input.current?.iterationId ?? null) !== null
    ) {
      return err(INVALID_STORY_IS_ICEBOX_ERROR);
    }
    return ok(true);
  }

  if (input.requested === false) {
    return ok(false);
  }

  if (input.current?.isIcebox && input.nextStatus !== "Unstarted") {
    return ok(false);
  }
  return ok(undefined);
}

export type StoryLabel = { id: string; name: string };

export type Story = {
  __typename: "Story";
  id: string;
  storyNumber: number;
  projectId: string;
  title: string;
  description: string;
  type: StoryType;
  status: StoryStatus;
  statusChangedAt: string;
  /** When status became Accepted; cleared when leaving Accepted. ISO timestamp. */
  completedAt: string | null;
  archivedAt: string | null;
  storyPoint: StoryPoint | null;
  labels: StoryLabel[];
  iterationId: string | null;
  isIcebox: boolean;
  ownerIds: string[];
  requesterId: string | null;
  releaseDate: string | null;
  /** In the order they were added. */
  reviewUrls: StoryReviewUrl[];
  position: number;
  createdAt: string;
  updatedAt: string;
  isBlocked?: boolean;
  isBlocking?: boolean;
  /** Set while a decision of the story waits for a person's answer. */
  isAwaitingDecision?: boolean;
  blockingStories?: StoryRelation[];
  blockedStories?: StoryRelation[];
};

export type StoryPriorityHistory = {
  __typename: "StoryPriorityHistory";
  id: string;
  storyId: string;
  fromPosition: number;
  toPosition: number;
  changedAt: string;
};

/** A story must not enter these statuses without belonging to an iteration. */
export function requiresIterationForStatusChange(
  from: StoryStatus,
  to: StoryStatus,
): boolean {
  return from !== to && to !== "Unstarted" && to !== "Rejected";
}
