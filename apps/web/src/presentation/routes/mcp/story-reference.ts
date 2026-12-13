import { z } from "zod";
import type { D1StoryRepository } from "../../../infrastructure/db/repositories/d1-story-repository";
import { parseStoryNumberReference } from "../../lib/story-number-reference";

export const mcpStoryReferenceSchemaFields = {
  storyId: z
    .string()
    .min(1)
    .optional()
    .describe(
      "The story ID (ULID). Provide exactly one of storyId or storyNumber.",
    ),
  storyNumber: z
    .union([z.number().int().positive(), z.string().min(1)])
    .optional()
    .describe(
      'Human-visible story number (e.g. 42 or "#42"). Provide exactly one of storyId or storyNumber.',
    ),
};

export function refineMcpStoryReference(
  data: { storyId?: string; storyNumber?: number | string },
  ctx: z.RefinementCtx,
) {
  const hasId = data.storyId !== undefined;
  const hasNum = data.storyNumber !== undefined;
  if (hasId === hasNum) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Specify exactly one of storyId or storyNumber.",
    });
  }
}

function parseMcpStoryNumber(value: number | string): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  return parseStoryNumberReference(value);
}

export async function resolveMcpStoryId(
  repository: D1StoryRepository,
  projectId: string,
  storyId: string | undefined,
  storyNumber: number | string | undefined,
  fields: { id: string; number: string } = {
    id: "storyId",
    number: "storyNumber",
  },
): Promise<{ ok: true; storyId: string } | { ok: false; message: string }> {
  const hasId = storyId !== undefined;
  const hasNum = storyNumber !== undefined;
  if (hasId && hasNum) {
    return {
      ok: false,
      message: `Specify exactly one of ${fields.id} or ${fields.number}.`,
    };
  }
  if (!hasId && !hasNum) {
    return {
      ok: false,
      message: `Specify ${fields.id} or ${fields.number}.`,
    };
  }
  if (hasId) {
    return { ok: true, storyId: storyId! };
  }
  const num = parseMcpStoryNumber(storyNumber as number | string);
  if (num === null) {
    return {
      ok: false,
      message: `Invalid ${fields.number}. Use a positive integer or a string such as "42" or "#42".`,
    };
  }
  const found = await repository.findByStoryNumber(projectId, num);
  if (found.isErr()) {
    return {
      ok: false,
      message: `Failed to resolve story: ${found.error}`,
    };
  }
  if (!found.value) {
    return {
      ok: false,
      message: `Story not found for storyNumber ${num}.`,
    };
  }
  return { ok: true, storyId: found.value.id };
}
