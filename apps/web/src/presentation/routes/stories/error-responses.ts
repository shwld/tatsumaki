import {
  INVALID_STORY_INITIAL_STATUS_ERROR,
  type CreateStoryError,
} from "../../../application/usecases/create-story";
import {
  CURRENT_ITERATION_ASSIGN_FAILED_ERROR,
  CURRENT_ITERATION_ASSIGN_ROLLBACK_FAILED_ERROR,
  type CreateStoryForPanelError,
} from "../../../application/usecases/create-story-for-panel";
import { STORY_NOT_FOUND_ERROR as DELETE_STORY_NOT_FOUND_ERROR } from "../../../application/usecases/delete-story";
import {
  INVALID_STORY_PLACEMENT_ERROR,
  STORY_MOVE_ANCHOR_IS_TARGET_ERROR,
  STORY_MOVE_ANCHOR_NOT_FOUND_ERROR,
  STORY_MOVE_NOT_IN_BACKLOG_ERROR,
  STORY_MOVE_TARGET_NOT_FOUND_ERROR,
  type MoveStoryToPositionError,
} from "../../../application/usecases/move-story-to-position";
import {
  INVALID_STORY_ORDER_ERROR,
  type ReorderStoriesError,
} from "../../../application/usecases/reorder-stories";
import {
  NO_STORY_FIELDS_TO_UPDATE_ERROR,
  STORY_NOT_FOUND_ERROR,
  type UpdateStoryError,
} from "../../../application/usecases/update-story";
import {
  STORY_OWNER_NOT_PROJECT_MEMBER_ERROR,
  STORY_REPOSITORY_ERROR,
  ACCEPTANCE_REQUIRES_HUMAN_ERROR,
  STORY_STATUS_CHANGED_CONCURRENTLY_ERROR,
  STORY_ARCHIVED_ERROR,
  STORY_REQUESTER_NOT_PROJECT_MEMBER_ERROR,
  STORY_LABEL_NOT_IN_PROJECT_ERROR,
} from "../../../domain/repositories/story-repository";
import {
  INVALID_STORY_REVIEW_URL_ERROR,
  INVALID_STORY_REVIEW_URL_TYPE_ERROR,
  STORY_REVIEW_URL_LIMIT_ERROR,
  STORY_REVIEW_URL_LIMITS,
  STORY_REVIEW_URL_TYPES,
} from "../../../domain/entities/story-review-url";
import {
  INVALID_STORY_LABELS_ERROR,
  INVALID_STORY_OWNER_IDS_ERROR,
  INVALID_STORY_POINT_ERROR,
  INVALID_STORY_REQUESTER_ID_ERROR,
  INVALID_STORY_STATUS_ERROR,
  INVALID_STORY_TITLE_ERROR,
  INVALID_STORY_TYPE_ERROR,
  RELEASE_DATE_REQUIRES_RELEASE_TYPE_ERROR,
} from "../../../application/usecases/story-input";
import {
  ITERATION_DATE_OVERLAP_ERROR,
  ITERATION_REPOSITORY_ERROR,
} from "../../../domain/repositories/iteration-repository";
import { PROJECT_REPOSITORY_ERROR } from "../../../domain/repositories/project-repository";
import { NOTIFICATION_REPOSITORY_ERROR } from "../../../domain/repositories/notification-repository";
import {
  INVALID_STORY_IS_ICEBOX_ERROR,
  STORY_TYPES,
} from "../../../domain/entities/story";
import {
  STORY_PLACEMENT_IN_ICEBOX_ERROR,
  type CreateStoryAtPlacementError,
  type UpdateStoryAtPlacementError,
} from "../../../application/usecases/write-story-at-placement";
import type { ArchiveStoryError } from "../../../application/usecases/set-story-archived";
import {
  STORY_ITERATION_UNASSIGN_INVALID_STATUS_ERROR,
  STORY_ITERATION_UNASSIGN_NOT_FOUND_ERROR,
  type UnassignStoryIterationError,
} from "../../../application/usecases/unassign-story-iteration";
import {
  STORY_BLOCKER_STORY_NOT_FOUND_ERROR,
  STORY_BLOCKS_ITSELF_ERROR,
} from "../../../application/usecases/add-story-blocker";
import {
  STORY_BLOCKER_RELOAD_FAILED_ERROR,
  STORY_BLOCKER_RESOLVE_FAILED_ERROR,
  type ChangeStoryBlockerError,
} from "../../../application/usecases/change-story-blocker";

type ErrorResponse = {
  message: string;
  status: 400 | 404 | 409 | 500;
};

type UpdateStoryErrorResponse = {
  message: string;
  status: ErrorResponse["status"] | 403;
  code?: string;
};

function toStoryReviewUrlErrorResponse(error: unknown): ErrorResponse | null {
  if (error === INVALID_STORY_REVIEW_URL_TYPE_ERROR) {
    return {
      message: `Review URL type must be one of: ${STORY_REVIEW_URL_TYPES.join(", ")}`,
      status: 400,
    };
  }
  if (error === INVALID_STORY_REVIEW_URL_ERROR) {
    return {
      message: `A github review URL must start with https://github.com/ and be at most ${STORY_REVIEW_URL_LIMITS.urlLength} characters`,
      status: 400,
    };
  }
  if (error === STORY_REVIEW_URL_LIMIT_ERROR) {
    return {
      message: `A story can have at most ${STORY_REVIEW_URL_LIMITS.perStory} review URLs`,
      status: 400,
    };
  }
  return null;
}

export function toCreateStoryAtPlacementErrorResponse(
  error: CreateStoryAtPlacementError,
  placed: boolean,
): ErrorResponse {
  if (error === STORY_PLACEMENT_IN_ICEBOX_ERROR) {
    return { message: "Icebox stories cannot be positioned", status: 400 };
  }
  if (
    error === STORY_MOVE_ANCHOR_NOT_FOUND_ERROR ||
    error === STORY_MOVE_NOT_IN_BACKLOG_ERROR ||
    (placed && error === STORY_ARCHIVED_ERROR)
  ) {
    return toMoveStoryErrorResponse(error);
  }
  return toCreateStoryErrorResponse(error as CreateStoryError);
}

export function toUpdateStoryAtPlacementErrorResponse(
  error: UpdateStoryAtPlacementError,
): UpdateStoryErrorResponse {
  if (
    error === STORY_MOVE_TARGET_NOT_FOUND_ERROR ||
    error === STORY_MOVE_ANCHOR_NOT_FOUND_ERROR ||
    error === STORY_MOVE_NOT_IN_BACKLOG_ERROR ||
    error === STORY_MOVE_ANCHOR_IS_TARGET_ERROR ||
    error === INVALID_STORY_PLACEMENT_ERROR
  ) {
    return toMoveStoryErrorResponse(error);
  }
  return toUpdateStoryErrorResponse(error as UpdateStoryError);
}

export function toStoryArchiveErrorResponse(
  error: ArchiveStoryError,
): ErrorResponse {
  if (error === "STORY_ARCHIVE_INVALID_STATUS") {
    return {
      message: "Only unstarted or rejected stories can be archived",
      status: 409,
    };
  }
  if (error === "STORY_ARCHIVE_CONFLICT") {
    return { message: "Story changed concurrently", status: 409 };
  }
  if (error === "STORY_NOT_FOUND") {
    return { message: "Story not found", status: 404 };
  }
  return { message: "Failed to change archive state", status: 500 };
}

export function toUnassignStoryIterationErrorResponse(
  error: UnassignStoryIterationError,
): ErrorResponse {
  if (error === STORY_ITERATION_UNASSIGN_NOT_FOUND_ERROR) {
    return { message: "Story not found", status: 404 };
  }
  if (error === STORY_ARCHIVED_ERROR) {
    return { message: "Archived stories are read-only", status: 409 };
  }
  if (error === STORY_ITERATION_UNASSIGN_INVALID_STATUS_ERROR) {
    return {
      message: "Only unstarted stories can be removed from an iteration",
      status: 409,
    };
  }
  return { message: "Failed to unassign story iteration", status: 500 };
}

export function toChangeStoryBlockerErrorResponse(
  error: ChangeStoryBlockerError,
): ErrorResponse {
  if (typeof error === "object") {
    const { blockingStoryNumber: blocking, blockedStoryNumber: blocked } =
      error;
    return {
      message: `Cannot make #${blocking} block #${blocked}: #${blocked} already blocks #${blocking} (directly or through other stories)`,
      status: 409,
    };
  }
  switch (error) {
    case STORY_ARCHIVED_ERROR:
      return { message: "Archived stories are read-only", status: 409 };
    case STORY_BLOCKS_ITSELF_ERROR:
      return { message: "A story cannot block itself", status: 400 };
    case STORY_BLOCKER_STORY_NOT_FOUND_ERROR:
      return { message: "Story not found", status: 404 };
    case STORY_BLOCKER_RESOLVE_FAILED_ERROR:
      return { message: "Failed to resolve story", status: 500 };
    case STORY_BLOCKER_RELOAD_FAILED_ERROR:
      return { message: "Failed to load updated story", status: 500 };
    default:
      return { message: "Failed to update story blockers", status: 500 };
  }
}

function formatStoryTypeList(): string {
  const [first, ...rest] = [...STORY_TYPES];
  const last = rest.at(-1);
  const middle = rest.slice(0, -1);
  return [first, ...middle].join(", ") + `, or ${last}`;
}

export const STORY_TYPE_ERROR_MESSAGE = `Story type must be ${formatStoryTypeList()}`;

export function toCreateStoryErrorResponse(
  error: CreateStoryError | CreateStoryForPanelError,
): ErrorResponse {
  if (error === INVALID_STORY_TITLE_ERROR) {
    return { message: "Story title is required", status: 400 };
  }

  if (error === RELEASE_DATE_REQUIRES_RELEASE_TYPE_ERROR) {
    return {
      message: "releaseDate can only be set on release stories",
      status: 400,
    };
  }

  if (error === INVALID_STORY_TYPE_ERROR) {
    return {
      message: STORY_TYPE_ERROR_MESSAGE,
      status: 400,
    };
  }

  if (error === INVALID_STORY_STATUS_ERROR) {
    return {
      message:
        "Story status must be Unstarted, Started, Finished, Delivered, Accepted, or Rejected",
      status: 400,
    };
  }

  if (error === INVALID_STORY_INITIAL_STATUS_ERROR) {
    return {
      message: "A new story must be created as Unstarted",
      status: 409,
    };
  }

  if (error === INVALID_STORY_LABELS_ERROR) {
    return { message: "Story labels cannot contain blank values", status: 400 };
  }

  const reviewUrlError = toStoryReviewUrlErrorResponse(error);
  if (reviewUrlError) {
    return reviewUrlError;
  }

  if (error === INVALID_STORY_POINT_ERROR) {
    return {
      message: "Story point must be a valid integer or null",
      status: 400,
    };
  }

  if (error === INVALID_STORY_OWNER_IDS_ERROR) {
    return { message: "Story owners must be valid user IDs", status: 400 };
  }

  if (error === INVALID_STORY_REQUESTER_ID_ERROR) {
    return { message: "Requester must be a valid user ID", status: 400 };
  }

  if (error === INVALID_STORY_IS_ICEBOX_ERROR) {
    return {
      message:
        "Only an Unstarted story without an iteration can be in the Icebox",
      status: 400,
    };
  }

  if (error === STORY_OWNER_NOT_PROJECT_MEMBER_ERROR) {
    return { message: "All story owners must be project members", status: 400 };
  }

  if (error === STORY_REQUESTER_NOT_PROJECT_MEMBER_ERROR) {
    return { message: "Requester must be a project member", status: 400 };
  }

  if (error === STORY_LABEL_NOT_IN_PROJECT_ERROR) {
    return { message: "All labels must belong to the project", status: 400 };
  }

  if (error === STORY_REPOSITORY_ERROR) {
    return { message: "Failed to create story", status: 500 };
  }

  if (error === NOTIFICATION_REPOSITORY_ERROR) {
    return { message: "Failed to create notifications", status: 500 };
  }

  if (error === CURRENT_ITERATION_ASSIGN_FAILED_ERROR) {
    return {
      message:
        "Failed to create the story in Current panel. Please retry in a moment.",
      status: 409,
    };
  }

  if (error === CURRENT_ITERATION_ASSIGN_ROLLBACK_FAILED_ERROR) {
    return {
      message:
        "Failed to rollback story creation after Current assignment error",
      status: 500,
    };
  }

  return { message: "Unexpected error", status: 500 };
}

export function toUpdateStoryErrorResponse(
  error: UpdateStoryError,
): UpdateStoryErrorResponse {
  if (error === STORY_ARCHIVED_ERROR) {
    return { message: "Archived stories are read-only", status: 409 };
  }
  if (error === NO_STORY_FIELDS_TO_UPDATE_ERROR) {
    return { message: "At least one field is required", status: 400 };
  }

  if (error === INVALID_STORY_TITLE_ERROR) {
    return { message: "Story title is required", status: 400 };
  }

  if (error === RELEASE_DATE_REQUIRES_RELEASE_TYPE_ERROR) {
    return {
      message: "releaseDate can only be set on release stories",
      status: 400,
    };
  }

  if (error === INVALID_STORY_TYPE_ERROR) {
    return {
      message: STORY_TYPE_ERROR_MESSAGE,
      status: 400,
    };
  }

  if (error === INVALID_STORY_STATUS_ERROR) {
    return {
      message:
        "Story status must be Unstarted, Started, Finished, Delivered, Accepted, or Rejected",
      status: 400,
    };
  }

  if (
    typeof error === "object" &&
    error.code === "INVALID_STORY_STATUS_TRANSITION_ERROR"
  ) {
    const allowedMessage =
      error.allowedNext.length > 0
        ? `Move to one of: ${error.allowedNext.join(", ")} before choosing ${error.to}.`
        : "No further transition is allowed from the current status.";

    return {
      message: `Cannot change status from ${error.from} to ${error.to}. ${allowedMessage}`,
      status: 409,
    };
  }

  if (typeof error === "object" && error.code === "ESTIMATE_REQUIRED_ERROR") {
    return {
      message: `Cannot change status to ${error.targetStatus} without an estimate. Please set a story point first.`,
      status: 409,
    };
  }

  if (error === INVALID_STORY_LABELS_ERROR) {
    return { message: "Story labels cannot contain blank values", status: 400 };
  }

  const reviewUrlError = toStoryReviewUrlErrorResponse(error);
  if (reviewUrlError) {
    return reviewUrlError;
  }

  if (error === INVALID_STORY_POINT_ERROR) {
    return {
      message: "Story point must be a valid integer or null",
      status: 400,
    };
  }

  if (error === INVALID_STORY_OWNER_IDS_ERROR) {
    return { message: "Story owners must be valid user IDs", status: 400 };
  }

  if (error === INVALID_STORY_REQUESTER_ID_ERROR) {
    return { message: "Requester must be a valid user ID", status: 400 };
  }

  if (error === INVALID_STORY_IS_ICEBOX_ERROR) {
    return {
      message:
        "Only an Unstarted story without an iteration can be in the Icebox",
      status: 400,
    };
  }

  if (error === STORY_OWNER_NOT_PROJECT_MEMBER_ERROR) {
    return { message: "All story owners must be project members", status: 400 };
  }

  if (error === STORY_REQUESTER_NOT_PROJECT_MEMBER_ERROR) {
    return { message: "Requester must be a project member", status: 400 };
  }

  if (error === STORY_LABEL_NOT_IN_PROJECT_ERROR) {
    return { message: "All labels must belong to the project", status: 400 };
  }

  if (error === STORY_NOT_FOUND_ERROR) {
    return { message: "Story not found", status: 404 };
  }

  if (error === ACCEPTANCE_REQUIRES_HUMAN_ERROR) {
    return {
      message:
        "このプロジェクトでは accept は人が行います（Web 画面か、エージェントを介さない tm）",
      status: 403,
      code: ACCEPTANCE_REQUIRES_HUMAN_ERROR,
    };
  }

  if (error === STORY_STATUS_CHANGED_CONCURRENTLY_ERROR) {
    return {
      message: "Story status was changed by another request. Reload and retry.",
      status: 409,
    };
  }

  if (error === STORY_REPOSITORY_ERROR) {
    return { message: "Failed to update story", status: 500 };
  }

  if (error === NOTIFICATION_REPOSITORY_ERROR) {
    return { message: "Failed to create notifications", status: 500 };
  }

  if (error === PROJECT_REPOSITORY_ERROR) {
    return { message: "Failed to resolve project members", status: 500 };
  }

  if (error === ITERATION_DATE_OVERLAP_ERROR) {
    return {
      message:
        "The current iteration could not be created because it overlaps another iteration. Check the project's iteration settings.",
      status: 409,
    };
  }

  if (error === ITERATION_REPOSITORY_ERROR) {
    return { message: "Failed to create the current iteration", status: 500 };
  }

  return { message: "Unexpected error", status: 500 };
}

export function toDeleteStoryErrorResponse(error: string): ErrorResponse {
  if (error === STORY_ARCHIVED_ERROR)
    return { message: "Archived stories are read-only", status: 409 };
  if (error === DELETE_STORY_NOT_FOUND_ERROR) {
    return { message: "Story not found", status: 404 };
  }

  if (error === STORY_REPOSITORY_ERROR) {
    return { message: "Failed to delete story", status: 500 };
  }

  if (error === NOTIFICATION_REPOSITORY_ERROR) {
    return { message: "Failed to create notifications", status: 500 };
  }

  return { message: "Unexpected error", status: 500 };
}

export function toReorderStoriesErrorResponse(
  error: ReorderStoriesError,
): ErrorResponse {
  if (error === INVALID_STORY_ORDER_ERROR) {
    return { message: "Invalid story order", status: 400 };
  }

  if (error === STORY_REPOSITORY_ERROR) {
    return { message: "Failed to reorder stories", status: 500 };
  }

  return { message: "Unexpected error", status: 500 };
}

export function toMoveStoryErrorResponse(
  error: MoveStoryToPositionError,
): ErrorResponse {
  if (error === STORY_MOVE_TARGET_NOT_FOUND_ERROR) {
    return { message: "Story not found", status: 404 };
  }
  if (error === STORY_MOVE_ANCHOR_NOT_FOUND_ERROR) {
    return { message: "Reference story not found", status: 404 };
  }
  if (error === STORY_MOVE_NOT_IN_BACKLOG_ERROR) {
    return {
      message: "Only stories outside the Icebox can be positioned",
      status: 409,
    };
  }
  if (error === STORY_MOVE_ANCHOR_IS_TARGET_ERROR) {
    return {
      message: "A story cannot be positioned relative to itself",
      status: 400,
    };
  }
  if (error === INVALID_STORY_PLACEMENT_ERROR) {
    return { message: "Invalid placement", status: 400 };
  }
  if (error === STORY_ARCHIVED_ERROR) {
    return { message: "Archived stories are read-only", status: 409 };
  }
  return { message: "Failed to position story", status: 500 };
}
