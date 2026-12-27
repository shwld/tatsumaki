import { err, ok, type Result } from "neverthrow";
import type { Story } from "../../domain/entities/story";
import type {
  IterationRepository,
  IterationRepositoryError,
} from "../../domain/repositories/iteration-repository";
import type {
  StoryActivityRepository,
  StoryActivityRepositoryError,
} from "../../domain/repositories/story-activity-repository";
import type {
  StoryRepository,
  StoryRepositoryError,
} from "../../domain/repositories/story-repository";
import type { NotificationRepository } from "../../domain/repositories/notification-repository";
import { createStory, type CreateStoryError } from "./create-story";
import type { EnsureProjectCurrentIteration } from "./manage-iterations";

export const STORY_PANELS = ["icebox", "backlog", "current"] as const;
export type StoryPanel = (typeof STORY_PANELS)[number];

export const CURRENT_ITERATION_ASSIGN_FAILED_ERROR =
  "CURRENT_ITERATION_ASSIGN_FAILED_ERROR" as const;
export const CURRENT_ITERATION_ASSIGN_ROLLBACK_FAILED_ERROR =
  "CURRENT_ITERATION_ASSIGN_ROLLBACK_FAILED_ERROR" as const;

export type CreateStoryForPanelError =
  | CreateStoryError
  | Extract<
      Awaited<ReturnType<EnsureProjectCurrentIteration>>,
      { error: unknown }
    >["error"]
  | typeof CURRENT_ITERATION_ASSIGN_FAILED_ERROR
  | typeof CURRENT_ITERATION_ASSIGN_ROLLBACK_FAILED_ERROR
  | IterationRepositoryError
  | StoryRepositoryError
  | StoryActivityRepositoryError;

export function isStoryPanel(value: unknown): value is StoryPanel {
  return (
    typeof value === "string" &&
    (STORY_PANELS as readonly string[]).includes(value)
  );
}

type CreateStoryForPanelInput = {
  projectId: string;
  panel: StoryPanel;
  title: string;
  description: string;
  type: string;
  status: string;
  storyPoint: number | null;
  allowedStoryPoints?: number[];
  labelIds?: string[];
  ownerIds?: string[];
  requesterId?: string | null;
  releaseDate?: string | null;
  actorUserId: string;
  actorName: string;
};

export async function createStoryForPanel(
  storyRepository: StoryRepository,
  activityRepository: StoryActivityRepository,
  iterationRepository: IterationRepository,
  input: CreateStoryForPanelInput,
  options: {
    ensureCurrentIteration: EnsureProjectCurrentIteration;
    notificationRepository?: NotificationRepository;
  },
): Promise<Result<Story, CreateStoryForPanelError>> {
  const isIcebox = input.panel === "icebox";

  if (input.panel === "current") {
    // A new project has no iteration until the next cron run.
    const ensured = await options.ensureCurrentIteration(input.projectId);
    if (ensured.isErr()) {
      return err(ensured.error);
    }
    const currentIteration = ensured.value;

    const created = await createStory(
      storyRepository,
      activityRepository,
      {
        ...input,
        isIcebox: false,
      },
      { notificationRepository: options.notificationRepository },
    );
    if (created.isErr()) {
      return err(created.error);
    }

    const assignment = await iterationRepository.assignStory({
      projectId: input.projectId,
      iterationId: currentIteration.id,
      storyId: created.value.id,
    });
    if (assignment.isErr() || !assignment.value) {
      const rollback = await storyRepository.delete(
        input.projectId,
        created.value.id,
      );
      if (rollback.isErr() || !rollback.value) {
        return err(CURRENT_ITERATION_ASSIGN_ROLLBACK_FAILED_ERROR);
      }
      return err(CURRENT_ITERATION_ASSIGN_FAILED_ERROR);
    }

    return ok({ ...created.value, iterationId: currentIteration.id });
  }

  return createStory(
    storyRepository,
    activityRepository,
    {
      ...input,
      isIcebox,
    },
    { notificationRepository: options.notificationRepository },
  );
}
