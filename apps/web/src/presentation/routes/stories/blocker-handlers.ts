import type { Context } from "hono";
import { changeStoryBlockerByReference } from "../../../application/usecases/change-story-blocker";
import type { Story } from "../../../domain/entities/story";
import { D1StoryRepository } from "../../../infrastructure/db/repositories/d1-story-repository";
import type { Env } from "../../../index";
import { parseStoryNumberReference } from "../../lib/story-number-reference";
import { toChangeStoryBlockerErrorResponse } from "./error-responses";
import { parseStoryBlockerRequest } from "./request-parsers";

export type StoryBlockerChange =
  | { ok: true; story: Story; relatedStory: Story; changed: boolean }
  | { ok: false; response: Response };

/**
 * Shared by the session, CLI and API key routes so that every client enforces
 * the same blocker rules.
 */
export async function changeStoryBlocker(
  c: Context<Env>,
  input: { projectId: string; action: "add" | "remove" },
): Promise<StoryBlockerChange> {
  const fail = (body: { error: string }, status: 400 | 404 | 409 | 500) => {
    return { ok: false, response: c.json(body, status) } as const;
  };

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return fail({ error: "Invalid JSON body" }, 400);
  }

  const parsed = parseStoryBlockerRequest(body);
  if (!parsed.ok) {
    return fail({ error: parsed.message }, 400);
  }

  const storyNumber = parseStoryNumberReference(
    c.req.param("storyNumber") ?? "",
  );
  if (storyNumber === null) {
    return fail({ error: "Story not found" }, 404);
  }
  const targetRef = parsed.value.targetStoryId;
  const targetNumber = parseStoryNumberReference(targetRef);

  const result = await changeStoryBlockerByReference(
    new D1StoryRepository(c.env.DB),
    {
      ...input,
      relation: parsed.value.relation,
      story: { storyNumber },
      target:
        targetNumber === null
          ? { storyId: targetRef }
          : { storyNumber: targetNumber },
    },
  );
  if (result.isErr()) {
    const response = toChangeStoryBlockerErrorResponse(result.error);
    return fail({ error: response.message }, response.status);
  }

  return { ok: true, ...result.value };
}
