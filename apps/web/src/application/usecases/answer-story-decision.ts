import { err, ok, type Result } from "neverthrow";
import { ulid } from "ulid";
import {
  type DecisionAnswer,
  parseDecisionAnswer,
  type StoryDecision,
} from "../../domain/entities/story-decision";
import type {
  DecisionActor,
  StoryDecisionRepository,
} from "../../domain/repositories/story-decision-repository";
import type { StoryRepository } from "../../domain/repositories/story-repository";
import { buildAssigneeCommentNotifications } from "./create-assignee-comment-notifications";
import { type DecisionError, getStoryDecision } from "./manage-story-decisions";

const fail = (code: DecisionError["code"], message: string) =>
  err({ code, message } satisfies DecisionError);

// The texts are plain, so nothing in them may turn into a link, a mention or
// formatting inside the comment.
function plain(text: string): string {
  return text.replace(/[\\`*_[\]<>|~#@]/g, "\\$&").replace(/\r?\n/g, "\n  ");
}

function summarize(decision: StoryDecision, answer: DecisionAnswer): string {
  const lines = decision.components.map((component) => {
    const value = answer.values[component.id];
    let text = "";
    if (typeof value === "string") {
      text = value.trim() ? plain(value) : "";
    } else if (value && component.type === "choice") {
      text = [
        ...component.options
          .filter((option) => value.selected.includes(option.id))
          .map((option) => plain(option.label)),
        ...(value.other === null ? [] : [`その他「${plain(value.other)}」`]),
      ].join("、");
    }
    return `- ${plain(component.label)}: ${text || "（未回答）"}`;
  });
  return `要判断 ${decision.number}「${plain(decision.question)}」に回答しました\n\n${lines.join("\n")}`;
}

/**
 * Saves a person's answer. It may be replaced until the agent has received it.
 * Only the Web calls this (ADR-0022).
 */
export async function answerStoryDecision(
  deps: { decisions: StoryDecisionRepository; stories: StoryRepository },
  input: {
    projectId: string;
    number: number;
    answer: unknown;
    actor: DecisionActor;
  },
): Promise<Result<StoryDecision, DecisionError>> {
  const current = await getStoryDecision(deps.decisions, input);
  if (current.isErr()) return err(current.error);
  const decision = current.value;
  const answer = parseDecisionAnswer(decision.components, input.answer);
  if (answer.isErr()) return fail("invalid", answer.error);

  const story = await deps.stories.findById(input.projectId, decision.storyId);
  if (story.isErr() || !story.value) {
    return fail("internal", "Failed to handle the decision");
  }
  const id = ulid();
  const createdAt = new Date().toISOString();
  const body = summarize(decision, answer.value);
  const saved = await deps.decisions.answer({
    projectId: input.projectId,
    number: input.number,
    answer: answer.value,
    actor: input.actor,
    comment: {
      id,
      body,
      createdAt,
      notifications: buildAssigneeCommentNotifications({
        projectId: input.projectId,
        storyId: decision.storyId,
        storyTitle: story.value.title,
        ownerIds: story.value.ownerIds,
        actorUserId: input.actor.userId,
        actorName: input.actor.name,
        commentId: id,
        commentBody: body,
        createdAt,
      }),
    },
  });
  if (saved.isErr()) return fail("internal", "Failed to handle the decision");
  if (!saved.value) {
    return fail(
      "conflict",
      "The decision has already been received or withdrawn, or its story is archived",
    );
  }
  const updated = await getStoryDecision(deps.decisions, input);
  return updated.isErr() ? err(updated.error) : ok(updated.value);
}
