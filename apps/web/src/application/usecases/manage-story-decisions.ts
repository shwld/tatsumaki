import { err, ok, type Result } from "neverthrow";
import { ulid } from "ulid";
import {
  DECISION_STATUSES,
  type DecisionStatus,
  parseDecisionRequest,
  type StoryDecision,
} from "../../domain/entities/story-decision";
import type { ProjectRepository } from "../../domain/repositories/project-repository";
import type {
  DecisionActor,
  StoryDecisionRepository,
} from "../../domain/repositories/story-decision-repository";
import type { StoryRepository } from "../../domain/repositories/story-repository";
import type { DecisionAnnouncement } from "./push-decision-announcement";

export const DEFAULT_DECISION_LIMIT = 50;
export const MAX_DECISION_LIMIT = 100;

export type DecisionErrorCode =
  | "invalid"
  | "story_not_found"
  | "story_archived"
  | "decision_not_found"
  | "conflict"
  | "internal";
export type DecisionError = { code: DecisionErrorCode; message: string };

const fail = (code: DecisionErrorCode, message: string) =>
  err({ code, message } satisfies DecisionError);
const internal = () => fail("internal", "Failed to handle the decision");
const notFound = () => fail("decision_not_found", "Decision not found");

export async function requestStoryDecision(
  deps: {
    decisions: StoryDecisionRepository;
    stories: StoryRepository;
    projects: ProjectRepository;
    /** Called once the decision exists; must not block or throw. */
    announce: (announcement: DecisionAnnouncement) => void;
  },
  input: {
    projectId: string;
    storyId: string;
    question: unknown;
    context?: unknown;
    components: unknown;
    actor: DecisionActor;
  },
): Promise<Result<StoryDecision, DecisionError>> {
  const request = parseDecisionRequest(input);
  if (request.isErr()) return fail("invalid", request.error);

  const story = await deps.stories.findById(input.projectId, input.storyId);
  if (story.isErr()) return internal();
  if (!story.value) return fail("story_not_found", "Story not found");
  if (story.value.archivedAt !== null) {
    return fail("story_archived", "Archived stories are read-only");
  }
  const members = await deps.projects.listMembers(input.projectId);
  if (members.isErr()) return internal();

  const id = ulid();
  const now = new Date().toISOString();
  const title = story.value.title;
  // Agents act as their user, so the actor is told too.
  const recipients = members.value.filter((member) => member.role !== "viewer");
  const created = await deps.decisions.create({
    id,
    projectId: input.projectId,
    storyId: input.storyId,
    ...request.value,
    actor: input.actor,
    notifications: recipients.map((member) => ({
      id: ulid(),
      projectId: input.projectId,
      recipientUserId: member.userId,
      actorUserId: input.actor.userId,
      actorName: input.actor.name,
      storyId: input.storyId,
      storyTitleSnapshot: title,
      invitationId: null,
      kind: "decision_requested",
      message: request.value.question,
      sourceType: "story_decision",
      sourceId: id,
      dedupeKey: `story_decision:${id}:${member.userId}`,
      createdAt: now,
      updatedAt: now,
    })),
  });
  if (created.isErr()) return internal();
  if (created.value === null) {
    return fail("story_archived", "Archived stories are read-only");
  }
  deps.announce({
    projectId: input.projectId,
    storyNumber: story.value.storyNumber,
    storyTitle: title,
    decisionNumber: created.value,
    question: request.value.question,
    recipientUserIds: recipients.map((member) => member.userId),
  });
  return getStoryDecision(deps.decisions, {
    projectId: input.projectId,
    number: created.value,
  });
}

export async function getStoryDecision(
  decisions: StoryDecisionRepository,
  input: { projectId: string; number: number },
): Promise<Result<StoryDecision, DecisionError>> {
  const found = await decisions.findByNumber(input.projectId, input.number);
  if (found.isErr()) return internal();
  return found.value ? ok(found.value) : notFound();
}

export async function listStoryDecisions(
  decisions: StoryDecisionRepository,
  input: {
    projectId: string;
    status?: string;
    after?: number;
    limit?: number;
  },
): Promise<
  Result<{ decisions: StoryDecision[]; hasMore: boolean }, DecisionError>
> {
  const { status } = input;
  if (
    status !== undefined &&
    !DECISION_STATUSES.includes(status as DecisionStatus)
  ) {
    return fail(
      "invalid",
      `status must be one of ${DECISION_STATUSES.join(", ")}`,
    );
  }
  for (const value of [input.after, input.limit]) {
    if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
      return fail("invalid", "after and limit must be positive integers");
    }
  }
  const limit = Math.min(
    input.limit ?? DEFAULT_DECISION_LIMIT,
    MAX_DECISION_LIMIT,
  );
  const result = await decisions.list(input.projectId, {
    status: status as DecisionStatus | undefined,
    after: input.after,
    limit: limit + 1,
  });
  if (result.isErr()) return internal();
  return ok({
    decisions: result.value.slice(0, limit),
    hasMore: result.value.length > limit,
  });
}

const TRANSITIONS = {
  acknowledge: { from: ["answered"], to: "acknowledged" },
  cancel: { from: ["open", "answered"], to: "cancelled" },
} as const;

/** Repeating a change that already happened succeeds, so agents can retry. */
export async function changeStoryDecision(
  decisions: StoryDecisionRepository,
  input: {
    projectId: string;
    number: number;
    change: keyof typeof TRANSITIONS;
    actor: DecisionActor;
    /** The answer revision the agent read; only for acknowledge. */
    revision?: unknown;
  },
): Promise<Result<StoryDecision, DecisionError>> {
  const { from, to } = TRANSITIONS[input.change];
  const { revision } = input;
  if (
    revision !== undefined &&
    !(typeof revision === "number" && Number.isSafeInteger(revision))
  ) {
    return fail("invalid", "revision must be an integer");
  }
  const changed = await decisions.transition({
    projectId: input.projectId,
    number: input.number,
    from: [...from],
    to,
    revision,
    actor: input.actor,
  });
  if (changed.isErr()) return internal();
  const current = await getStoryDecision(decisions, input);
  if (current.isErr() || changed.value || current.value.status === to) {
    return current;
  }
  if (from.some((status) => status === current.value.status)) {
    return fail(
      "conflict",
      "The answer was replaced. Read the decision again and acknowledge with its answer.revision",
    );
  }
  return fail(
    "conflict",
    `The decision is ${current.value.status}, so it cannot be ${to}`,
  );
}
