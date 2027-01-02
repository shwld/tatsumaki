import { err, ok, type Result } from "neverthrow";
import { ulid } from "ulid";
import {
  canTransitionStoryStatus,
  INVALID_STORY_IS_ICEBOX_ERROR,
  listAllowedStoryStatusTransitions,
  requiresEstimateForTransition,
  requiresIterationForStatusChange,
  resolveStoryIsIcebox,
  resolveStoryStatusPath,
  type Story,
  type StoryStatus,
} from "../../domain/entities/story";
import {
  ACCEPTANCE_REQUIRES_HUMAN_ERROR,
  STORY_STATUS_CHANGED_CONCURRENTLY_ERROR,
  type StoryPlacementTarget,
  type StoryRepository,
  type StoryRepositoryError,
} from "../../domain/repositories/story-repository";
import {
  INVALID_STORY_LABELS_ERROR,
  INVALID_STORY_POINT_ERROR,
  INVALID_STORY_OWNER_IDS_ERROR,
  INVALID_STORY_REQUESTER_ID_ERROR,
  INVALID_STORY_STATUS_ERROR,
  INVALID_STORY_TITLE_ERROR,
  INVALID_STORY_TYPE_ERROR,
  RELEASE_DATE_REQUIRES_RELEASE_TYPE_ERROR,
  normalizeStoryDescription,
  normalizeStoryLabelIds,
  normalizeStoryPoint,
  normalizeStoryOwnerIds,
  normalizeStoryRequesterId,
  normalizeStoryStatus,
  normalizeStoryTitle,
  normalizeStoryType,
} from "./story-input";
import {
  canonicalReviewUrl,
  normalizeStoryReviewUrls,
  type StoryReviewUrlError,
  type StoryReviewUrlInput,
} from "../../domain/entities/story-review-url";
import type { StoryActivityField } from "../../domain/entities/story-timeline";
import { createAssigneeStoryActivityNotifications } from "./create-assignee-story-activity-notifications";
import { createMentionNotifications } from "./create-mention-notifications";
import type {
  EnsureProjectCurrentIteration,
  ManageIterationError,
} from "./manage-iterations";
import { sha256Hex } from "../../domain/artifacts/sha256";
import type {
  ProjectRepository,
  ProjectRepositoryError,
} from "../../domain/repositories/project-repository";
import type {
  NotificationRepository,
  NotificationRepositoryError,
} from "../../domain/repositories/notification-repository";
import type {
  RecordStoryActivityInput,
  StoryActivityRepository,
  StoryActivityRepositoryError,
} from "../../domain/repositories/story-activity-repository";

export const STORY_NOT_FOUND_ERROR = "STORY_NOT_FOUND_ERROR" as const;
export const NO_STORY_FIELDS_TO_UPDATE_ERROR =
  "NO_STORY_FIELDS_TO_UPDATE_ERROR" as const;

export type InvalidStoryStatusTransitionError = {
  code: "INVALID_STORY_STATUS_TRANSITION_ERROR";
  from: StoryStatus;
  to: StoryStatus;
  allowedNext: StoryStatus[];
};

export type EstimateRequiredError = {
  code: "ESTIMATE_REQUIRED_ERROR";
  targetStatus: StoryStatus;
};

export type UpdateStoryError =
  | typeof STORY_NOT_FOUND_ERROR
  | typeof NO_STORY_FIELDS_TO_UPDATE_ERROR
  | typeof INVALID_STORY_TITLE_ERROR
  | typeof INVALID_STORY_TYPE_ERROR
  | typeof RELEASE_DATE_REQUIRES_RELEASE_TYPE_ERROR
  | typeof INVALID_STORY_STATUS_ERROR
  | typeof ACCEPTANCE_REQUIRES_HUMAN_ERROR
  | typeof INVALID_STORY_LABELS_ERROR
  | typeof INVALID_STORY_POINT_ERROR
  | typeof INVALID_STORY_OWNER_IDS_ERROR
  | typeof INVALID_STORY_IS_ICEBOX_ERROR
  | typeof INVALID_STORY_REQUESTER_ID_ERROR
  | StoryReviewUrlError
  | InvalidStoryStatusTransitionError
  | EstimateRequiredError
  | StoryActivityRepositoryError
  | StoryRepositoryError
  | NotificationRepositoryError
  | ProjectRepositoryError
  | ManageIterationError;

type StoryUpdateActor = {
  id: string;
  name: string;
};

export function checkStoryStatusChange(
  story: Pick<Story, "status" | "type" | "storyPoint">,
  target: StoryStatus,
  storyPoint: number | null = story.storyPoint,
): InvalidStoryStatusTransitionError | EstimateRequiredError | null {
  if (!canTransitionStoryStatus(story.status, target)) {
    return {
      code: "INVALID_STORY_STATUS_TRANSITION_ERROR",
      from: story.status,
      to: target,
      allowedNext: listAllowedStoryStatusTransitions(story.status),
    };
  }
  if (requiresEstimateForTransition(target, storyPoint, story.type)) {
    return { code: "ESTIMATE_REQUIRED_ERROR", targetStatus: target };
  }
  return null;
}

/**
 * Validates every step of the path to `target` before anything is saved, so a
 * multi-step change never stops half way for a reason known up front.
 */
export function checkStoryStatusPath(
  story: Pick<Story, "status" | "type" | "storyPoint">,
  target: StoryStatus,
  storyPoint: number | null = story.storyPoint,
): EstimateRequiredError | null {
  for (const hop of resolveStoryStatusPath(story.status, target)) {
    if (requiresEstimateForTransition(hop, storyPoint, story.type)) {
      return { code: "ESTIMATE_REQUIRED_ERROR", targetStatus: hop };
    }
  }
  if (story.status === target) {
    const sameStatusError = checkStoryStatusChange(story, target, storyPoint);
    return sameStatusError?.code === "ESTIMATE_REQUIRED_ERROR"
      ? sameStatusError
      : null;
  }
  return null;
}

function serializeStoryFieldValue(
  fieldName: StoryActivityField,
  story: Story,
): string | null {
  switch (fieldName) {
    case "title":
      return story.title;
    case "description":
      return story.description;
    case "type":
      return story.type;
    case "status":
      return story.status;
    case "storyPoint":
      return story.storyPoint === null ? null : String(story.storyPoint);
    case "labels":
      return JSON.stringify(story.labels.map((label) => label.name));
    case "labelIds":
      return JSON.stringify(story.labels.map((label) => label.id).sort());
    case "reviewUrls":
      return JSON.stringify(story.reviewUrls.map((entry) => entry.url).sort());
    case "story":
      return story.title;
    case "decision":
      // Written by the decision repository, not from story changes.
      return null;
  }
}

function buildStoryActivities(params: {
  before: Story;
  after: Story;
  actor: StoryUpdateActor;
}): RecordStoryActivityInput[] {
  const fields: StoryActivityField[] = [
    "title",
    "description",
    "type",
    "status",
    "storyPoint",
    "labelIds",
    "reviewUrls",
  ];

  return fields.flatMap((fieldName) => {
    const oldValue = serializeStoryFieldValue(fieldName, params.before);
    const newValue = serializeStoryFieldValue(fieldName, params.after);

    if (oldValue === newValue) {
      return [];
    }

    return [
      {
        projectId: params.before.projectId,
        storyId: params.after.id,
        actorUserId: params.actor.id,
        actorName: params.actor.name,
        action: "field_changed",
        fieldName,
        oldValue,
        newValue,
      },
    ];
  });
}

export async function updateStory(
  repository: StoryRepository,
  activityRepository: StoryActivityRepository,
  input: {
    projectId: string;
    id: string;
    title?: string;
    description?: string;
    type?: string;
    status?: string;
    storyPoint?: number | null;
    labelIds?: string[];
    addLabelIds?: string[];
    removeLabelIds?: string[];
    addReviewUrls?: StoryReviewUrlInput[];
    removeReviewUrls?: string[];
    ownerIds?: string[];
    isIcebox?: boolean;
    moveToTopOnLeavingIcebox?: boolean;
    placement?: StoryPlacementTarget;
    requesterId?: string | null;
    releaseDate?: string | null;
    /** What the person saw when deciding; a change since then rejects the write. */
    expected?: { status: string; statusRevision: number };
    allowedStoryPoints?: number[];
    /**
     * The request came through the web app's routes. Left out, it counts as an
     * agent's, which a `humans_only` project does not let accept (ADR-0022).
     */
    viaWebApp?: boolean;
    /** Set on the steps of a longer change that ends in an agent accepting. */
    stepOfAgentAccept?: boolean;
    actor: StoryUpdateActor;
  },
  options: {
    ensureCurrentIteration: EnsureProjectCurrentIteration;
    notificationRepository?: NotificationRepository;
    projectRepository?: Pick<ProjectRepository, "listMembers">;
  },
  /** The story as the previous step of a longer change just left it. */
  known?: Story,
): Promise<Result<Story, UpdateStoryError>> {
  const hasUpdates =
    input.title !== undefined ||
    input.description !== undefined ||
    input.type !== undefined ||
    input.status !== undefined ||
    input.storyPoint !== undefined ||
    input.labelIds !== undefined ||
    input.addLabelIds !== undefined ||
    input.removeLabelIds !== undefined ||
    input.addReviewUrls !== undefined ||
    input.removeReviewUrls !== undefined ||
    input.ownerIds !== undefined ||
    input.isIcebox !== undefined ||
    input.requesterId !== undefined ||
    input.releaseDate !== undefined;

  if (!hasUpdates) {
    return err(NO_STORY_FIELDS_TO_UPDATE_ERROR);
  }

  const currentResult = known
    ? ok(known)
    : await repository.findById(input.projectId, input.id);
  if (currentResult.isErr()) {
    return err(currentResult.error);
  }
  if (!currentResult.value) {
    return err(STORY_NOT_FOUND_ERROR);
  }
  // The revision is compared by the write itself.
  if (input.expected && currentResult.value.status !== input.expected.status) {
    return err(STORY_STATUS_CHANGED_CONCURRENTLY_ERROR);
  }

  const normalizedTitle =
    input.title !== undefined ? normalizeStoryTitle(input.title) : undefined;
  if (normalizedTitle?.isErr()) {
    return err(normalizedTitle.error);
  }

  const normalizedDescription =
    input.description !== undefined
      ? normalizeStoryDescription(input.description)
      : undefined;

  const normalizedType =
    input.type !== undefined ? normalizeStoryType(input.type) : undefined;
  if (normalizedType?.isErr()) {
    return err(normalizedType.error);
  }

  const effectiveType = normalizedType?.isOk()
    ? normalizedType.value
    : currentResult.value.type;
  if (typeof input.releaseDate === "string" && effectiveType !== "release") {
    return err(RELEASE_DATE_REQUIRES_RELEASE_TYPE_ERROR);
  }

  const normalizedStatus =
    input.status !== undefined ? normalizeStoryStatus(input.status) : undefined;
  if (normalizedStatus?.isErr()) {
    return err(normalizedStatus.error);
  }

  const addReviewUrls =
    input.addReviewUrls !== undefined
      ? normalizeStoryReviewUrls(input.addReviewUrls)
      : undefined;
  if (addReviewUrls?.isErr()) {
    return err(addReviewUrls.error);
  }

  const normalizedStoryPoint =
    input.storyPoint !== undefined
      ? normalizeStoryPoint(input.storyPoint, input.allowedStoryPoints)
      : undefined;
  if (normalizedStoryPoint?.isErr()) {
    return err(normalizedStoryPoint.error);
  }

  // Use the incoming storyPoint if provided, otherwise fall back to the current value
  const effectiveStoryPoint = normalizedStoryPoint?.isOk()
    ? normalizedStoryPoint.value
    : currentResult.value.storyPoint;

  const statusPath = normalizedStatus?.isOk()
    ? resolveStoryStatusPath(currentResult.value.status, normalizedStatus.value)
    : [];
  if (normalizedStatus?.isOk()) {
    const statusError = checkStoryStatusPath(
      currentResult.value,
      normalizedStatus.value,
      effectiveStoryPoint,
    );
    if (statusError) {
      return err(statusError);
    }
  }

  const agentAccepts =
    !input.viaWebApp &&
    (input.stepOfAgentAccept === true || statusPath.includes("Accepted"));
  // Checked before the first step, so a refused change leaves nothing behind.
  // Every write of that change checks again.
  if (agentAccepts) {
    const policy = await repository.findAcceptancePolicy(input.projectId);
    if (policy.isErr()) {
      return err(policy.error);
    }
    if (policy.value === "humans_only") {
      return err(ACCEPTANCE_REQUIRES_HUMAN_ERROR);
    }
  }

  if (statusPath.length > 1) {
    // Every other field goes with the first step: it is the only step that can
    // still be rejected for a reason other than the status, so a failure never
    // leaves the story half way along the path.
    const [firstStatus, ...restStatuses] = statusPath;
    let stepResult = await updateStory(
      repository,
      activityRepository,
      { ...input, status: firstStatus, stepOfAgentAccept: agentAccepts },
      options,
      currentResult.value,
    );
    for (const nextStatus of restStatuses) {
      if (stepResult.isErr()) {
        return stepResult;
      }
      stepResult = await updateStory(
        repository,
        activityRepository,
        {
          projectId: input.projectId,
          id: input.id,
          status: nextStatus,
          actor: input.actor,
          viaWebApp: input.viaWebApp,
          stepOfAgentAccept: agentAccepts,
        },
        options,
        stepResult.value,
      );
    }
    return stepResult;
  }

  const normalizedLabelIds = {
    labelIds: input.labelIds,
    addLabelIds: input.addLabelIds,
    removeLabelIds: input.removeLabelIds,
  };
  for (const key of Object.keys(normalizedLabelIds) as Array<
    keyof typeof normalizedLabelIds
  >) {
    const ids = normalizedLabelIds[key];
    if (ids === undefined) continue;
    const result = normalizeStoryLabelIds(ids);
    if (result.isErr()) {
      return err(result.error);
    }
    normalizedLabelIds[key] = result.value;
  }

  const normalizedOwnerIds =
    input.ownerIds !== undefined
      ? normalizeStoryOwnerIds(input.ownerIds)
      : undefined;
  if (normalizedOwnerIds?.isErr()) {
    return err(normalizedOwnerIds.error);
  }

  const normalizedRequesterId =
    input.requesterId !== undefined
      ? normalizeStoryRequesterId(input.requesterId)
      : undefined;
  if (normalizedRequesterId?.isErr()) {
    return err(normalizedRequesterId.error);
  }

  const resolvedIsIcebox = resolveStoryIsIcebox({
    requested: input.isIcebox,
    current: currentResult.value,
    nextStatus: normalizedStatus?.isOk()
      ? normalizedStatus.value
      : currentResult.value.status,
  });
  if (resolvedIsIcebox.isErr()) {
    return err(resolvedIsIcebox.error);
  }

  if (
    normalizedStatus?.isOk() &&
    currentResult.value.iterationId === null &&
    !(resolvedIsIcebox.value ?? currentResult.value.isIcebox) &&
    requiresIterationForStatusChange(
      currentResult.value.status,
      normalizedStatus.value,
    )
  ) {
    const iterationResult = await options.ensureCurrentIteration(
      input.projectId,
    );
    if (iterationResult.isErr()) {
      return err(iterationResult.error);
    }
  }

  let reviewUrlChange: { before: string[]; after: string[] } | undefined;
  const result = await repository.update({
    projectId: input.projectId,
    id: input.id,
    ...(normalizedTitle?.isOk() ? { title: normalizedTitle.value } : {}),
    ...(normalizedDescription !== undefined
      ? { description: normalizedDescription }
      : {}),
    ...(normalizedType?.isOk() ? { type: normalizedType.value } : {}),
    ...(normalizedStatus?.isOk()
      ? {
          status: normalizedStatus.value,
          expectedStatus: currentResult.value.status,
        }
      : {}),
    ...(agentAccepts ? { requireOpenAcceptance: true } : {}),
    ...(input.expected
      ? { expectedStatusRevision: input.expected.statusRevision }
      : {}),
    ...(normalizedStoryPoint?.isOk()
      ? { storyPoint: normalizedStoryPoint.value }
      : {}),
    ...(normalizedLabelIds.labelIds !== undefined
      ? { labelIds: normalizedLabelIds.labelIds }
      : {}),
    ...(normalizedLabelIds.addLabelIds !== undefined
      ? { addLabelIds: normalizedLabelIds.addLabelIds }
      : {}),
    ...(normalizedLabelIds.removeLabelIds !== undefined
      ? { removeLabelIds: normalizedLabelIds.removeLabelIds }
      : {}),
    ...(addReviewUrls?.isOk() ? { addReviewUrls: addReviewUrls.value } : {}),
    ...(input.removeReviewUrls !== undefined
      ? {
          removeReviewUrls: input.removeReviewUrls.map(canonicalReviewUrl),
        }
      : {}),
    reviewUrlCreatedBy: input.actor.id,
    onReviewUrlsWritten: (change) => {
      reviewUrlChange = change;
    },
    ...(normalizedOwnerIds?.isOk()
      ? { ownerIds: normalizedOwnerIds.value }
      : {}),
    ...(resolvedIsIcebox.value !== undefined
      ? { isIcebox: resolvedIsIcebox.value }
      : {}),
    ...(input.placement ? { placement: input.placement } : {}),
    ...(input.moveToTopOnLeavingIcebox &&
    currentResult.value.isIcebox &&
    input.isIcebox === false
      ? { moveToTop: true }
      : {}),
    ...(normalizedRequesterId?.isOk()
      ? { requesterId: normalizedRequesterId.value }
      : {}),
    ...(input.releaseDate !== undefined
      ? { releaseDate: input.releaseDate }
      : {}),
  });

  if (result.isErr()) {
    return err(result.error);
  }

  if (!result.value) {
    return err(STORY_NOT_FOUND_ERROR);
  }

  // The stories read around the write also hold other writers' URL changes.
  const withReviewUrls = (story: Story, urls: string[]): Story => ({
    ...story,
    reviewUrls: urls.map((url) => ({ type: "github", url })),
  });
  const activities: RecordStoryActivityInput[] = buildStoryActivities({
    before: withReviewUrls(currentResult.value, reviewUrlChange?.before ?? []),
    after: withReviewUrls(result.value, reviewUrlChange?.after ?? []),
    actor: input.actor,
  }).map((activity) => ({
    ...activity,
    id: ulid(),
  }));
  const activityResult = await activityRepository.recordMany(activities);
  if (activityResult.isErr()) {
    return err(activityResult.error);
  }

  if (
    options.notificationRepository &&
    activities.length > 0 &&
    result.value.ownerIds.length > 0
  ) {
    const notifyResult = await createAssigneeStoryActivityNotifications(
      options.notificationRepository,
      {
        projectId: input.projectId,
        storyId: result.value.id,
        storyTitle: result.value.title,
        ownerIds: result.value.ownerIds,
        actorUserId: input.actor.id,
        actorName: input.actor.name,
        activityIds: activities.map((row) => row.id!),
        createdAt: result.value.updatedAt,
      },
    );
    if (notifyResult.isErr()) {
      return err(notifyResult.error);
    }
  }

  // 更新は通知作成より先に確定するため、通知作成が失敗してエラーを返した場合でも
  // 同じ description で再送すれば通知を作り直せる。dedupeKey が description の
  // 内容で決まるので、再送しても通知は重複しない。
  if (
    input.description !== undefined &&
    options.notificationRepository &&
    options.projectRepository
  ) {
    const membersResult = await options.projectRepository.listMembers(
      input.projectId,
    );
    if (membersResult.isErr()) {
      return err(membersResult.error);
    }
    const mentionResult = await createMentionNotifications(
      options.notificationRepository,
      {
        projectId: input.projectId,
        storyId: result.value.id,
        storyTitle: result.value.title,
        actorUserId: input.actor.id,
        actorName: input.actor.name,
        sourceType: "story_description",
        sourceId: `${result.value.id}:${await sha256Hex(result.value.description)}`,
        text: result.value.description,
        memberUserIds: membersResult.value.map((member) => member.userId),
      },
    );
    if (mentionResult.isErr()) {
      return err(mentionResult.error);
    }
  }

  return ok(result.value);
}
