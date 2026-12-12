import { err, ok, type Result } from "neverthrow";
import type { Story } from "../../domain/entities/story";
import {
  STORY_ARCHIVED_ERROR,
  type StoryRepository,
} from "../../domain/repositories/story-repository";
import {
  addStoryBlocker,
  STORY_BLOCKER_CYCLE_ERROR,
  STORY_BLOCKER_STORY_NOT_FOUND_ERROR,
  STORY_BLOCKS_ITSELF_ERROR,
} from "./add-story-blocker";
import { removeStoryBlocker } from "./remove-story-blocker";

export const STORY_BLOCKER_RESOLVE_FAILED_ERROR =
  "STORY_BLOCKER_RESOLVE_FAILED_ERROR" as const;
export const STORY_BLOCKER_RELOAD_FAILED_ERROR =
  "STORY_BLOCKER_RELOAD_FAILED_ERROR" as const;
export const STORY_BLOCKER_UPDATE_FAILED_ERROR =
  "STORY_BLOCKER_UPDATE_FAILED_ERROR" as const;

export type StoryReference = { storyId: string } | { storyNumber: number };

export type ChangeStoryBlockerError =
  | typeof STORY_ARCHIVED_ERROR
  | typeof STORY_BLOCKS_ITSELF_ERROR
  | typeof STORY_BLOCKER_STORY_NOT_FOUND_ERROR
  | typeof STORY_BLOCKER_RESOLVE_FAILED_ERROR
  | typeof STORY_BLOCKER_RELOAD_FAILED_ERROR
  | typeof STORY_BLOCKER_UPDATE_FAILED_ERROR
  | {
      code: typeof STORY_BLOCKER_CYCLE_ERROR;
      blockingStoryNumber: number;
      blockedStoryNumber: number;
    };

/** `changed` is false when the request was a no-op. */
export async function changeStoryBlockerByReference(
  repository: StoryRepository,
  input: {
    projectId: string;
    action: "add" | "remove";
    relation: "blockedBy" | "blocks";
    story: StoryReference;
    target: StoryReference;
  },
): Promise<
  Result<
    { story: Story; relatedStory: Story; changed: boolean },
    ChangeStoryBlockerError
  >
> {
  const { projectId } = input;
  const find = (reference: StoryReference) =>
    "storyId" in reference
      ? repository.findById(projectId, reference.storyId)
      : repository.findByStoryNumber(projectId, reference.storyNumber);

  const resolved: Story[] = [];
  for (const reference of [input.story, input.target]) {
    const found = await find(reference);
    if (found.isErr()) {
      return err(STORY_BLOCKER_RESOLVE_FAILED_ERROR);
    }
    if (!found.value) {
      return err(STORY_BLOCKER_STORY_NOT_FOUND_ERROR);
    }
    resolved.push(found.value);
  }
  const [story, target] = resolved;

  const [blocking, blocked] =
    input.relation === "blockedBy" ? [target, story] : [story, target];
  const change = {
    projectId,
    blockingStoryId: blocking.id,
    blockedStoryId: blocked.id,
  };
  const result =
    input.action === "add"
      ? await addStoryBlocker(repository, change)
      : await removeStoryBlocker(repository, change);
  if (result.isErr()) {
    switch (result.error) {
      case STORY_ARCHIVED_ERROR:
      case STORY_BLOCKS_ITSELF_ERROR:
      case STORY_BLOCKER_STORY_NOT_FOUND_ERROR:
        return err(result.error);
      case STORY_BLOCKER_CYCLE_ERROR:
        return err({
          code: STORY_BLOCKER_CYCLE_ERROR,
          blockingStoryNumber: blocking.storyNumber,
          blockedStoryNumber: blocked.storyNumber,
        });
      default:
        return err(STORY_BLOCKER_UPDATE_FAILED_ERROR);
    }
  }

  const [updatedStory, relatedStory] = await Promise.all([
    repository.findById(projectId, story.id),
    repository.findById(projectId, target.id),
  ]);
  if (
    updatedStory.isErr() ||
    !updatedStory.value ||
    relatedStory.isErr() ||
    !relatedStory.value
  ) {
    return err(STORY_BLOCKER_RELOAD_FAILED_ERROR);
  }

  return ok({
    story: updatedStory.value,
    relatedStory: relatedStory.value,
    changed: result.value,
  });
}
