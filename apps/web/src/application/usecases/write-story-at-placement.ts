import { err, ok, type Result } from "neverthrow";
import type { Story } from "../../domain/entities/story";
import type { StoryActivityRepository } from "../../domain/repositories/story-activity-repository";
import type { StoryRepository } from "../../domain/repositories/story-repository";
import { createStory, type CreateStoryError } from "./create-story";
import {
  moveStoryToPosition,
  resolveStoryPlacementAnchor,
  STORY_MOVE_NOT_IN_BACKLOG_ERROR,
  toPlacementTarget,
  type MoveStoryToPositionError,
  type StoryPlacement,
} from "./move-story-to-position";
import {
  NO_STORY_FIELDS_TO_UPDATE_ERROR,
  STORY_NOT_FOUND_ERROR,
  updateStory,
  type UpdateStoryError,
} from "./update-story";

export const STORY_PLACEMENT_IN_ICEBOX_ERROR =
  "STORY_PLACEMENT_IN_ICEBOX_ERROR" as const;

export type CreateStoryAtPlacementError =
  | CreateStoryError
  | MoveStoryToPositionError
  | typeof STORY_PLACEMENT_IN_ICEBOX_ERROR;

export type UpdateStoryAtPlacementError =
  | UpdateStoryError
  | MoveStoryToPositionError;

export async function createStoryAtPlacement(
  repository: StoryRepository,
  activityRepository: StoryActivityRepository,
  input: Omit<Parameters<typeof createStory>[2], "placement"> & {
    placement?: StoryPlacement | null;
  },
  options?: Parameters<typeof createStory>[3],
): Promise<Result<Story, CreateStoryAtPlacementError>> {
  const { placement, ...story } = input;
  if (!placement) {
    return createStory(repository, activityRepository, story, options);
  }
  if (story.isIcebox === true) {
    return err(STORY_PLACEMENT_IN_ICEBOX_ERROR);
  }

  const anchor = await resolveStoryPlacementAnchor(
    repository,
    story.projectId,
    placement,
  );
  if (anchor.isErr()) {
    return err(anchor.error);
  }

  const created = await createStory(
    repository,
    activityRepository,
    { ...story, placement: toPlacementTarget(placement, anchor.value) },
    options,
  );
  if (created.isErr()) {
    return err(created.error);
  }

  const positioned = await repository.findByStoryNumber(
    story.projectId,
    created.value.storyNumber,
  );
  return ok(
    positioned.isOk() && positioned.value ? positioned.value : created.value,
  );
}

export async function updateStoryAtPlacement(
  repository: StoryRepository,
  activityRepository: StoryActivityRepository,
  input: Omit<Parameters<typeof updateStory>[2], "placement"> & {
    placement?: StoryPlacement | null;
  },
  options: Parameters<typeof updateStory>[3],
): Promise<Result<Story, UpdateStoryAtPlacementError>> {
  const { placement, ...changes } = input;
  if (!placement) {
    return updateStory(repository, activityRepository, changes, options);
  }

  const current = await repository.findById(changes.projectId, changes.id);
  if (current.isErr() || !current.value) {
    return err(STORY_NOT_FOUND_ERROR);
  }
  if ((changes.isIcebox ?? current.value.isIcebox) === true) {
    return err(STORY_MOVE_NOT_IN_BACKLOG_ERROR);
  }
  const anchor = await resolveStoryPlacementAnchor(
    repository,
    changes.projectId,
    placement,
    current.value.storyNumber,
  );
  if (anchor.isErr()) {
    return err(anchor.error);
  }

  const updated = await updateStory(
    repository,
    activityRepository,
    { ...changes, placement: toPlacementTarget(placement, anchor.value) },
    options,
  );
  // Fields and placement are written together; only a placement-only request
  // still needs the move.
  if (updated.isErr()) {
    if (updated.error !== NO_STORY_FIELDS_TO_UPDATE_ERROR) {
      return err(updated.error);
    }
    const moved = await moveStoryToPosition(repository, {
      projectId: changes.projectId,
      storyNumber: current.value.storyNumber,
      placement,
    });
    if (moved.isErr()) {
      return err(moved.error);
    }
  }

  const positioned = await repository.findById(changes.projectId, changes.id);
  if (positioned.isOk() && positioned.value) {
    return ok(positioned.value);
  }
  return updated.isOk() ? ok(updated.value) : err(STORY_NOT_FOUND_ERROR);
}
