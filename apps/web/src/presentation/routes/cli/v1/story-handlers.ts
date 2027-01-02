import { actorOriginOf, actsAsPerson } from "../../../middleware/actor-origin";
import { d1EnsureCurrentIteration } from "../../../lib/ensure-current-iteration";
import type { Context } from "hono";
import type { ProjectMember } from "../../../../domain/entities/project-member";
import { getPointScale } from "../../../../domain/entities/project";
import { D1NotificationRepository } from "../../../../infrastructure/db/repositories/d1-notification-repository";
import { D1ProjectRepository } from "../../../../infrastructure/db/repositories/d1-project-repository";
import { D1StoryActivityRepository } from "../../../../infrastructure/db/repositories/d1-story-activity-repository";
import { D1StoryRepository } from "../../../../infrastructure/db/repositories/d1-story-repository";
import type { Env } from "../../../../index";
import {
  parseStoryPlacement,
  type StoryPlacement,
} from "../../../../application/usecases/move-story-to-position";
import { updateStoryAtPlacement } from "../../../../application/usecases/write-story-at-placement";
import { toUpdateStoryAtPlacementErrorResponse } from "../../stories/error-responses";
import {
  parseReviewUrlFields,
  parseUpdateStoryRequest,
} from "../../stories/request-parsers";
import { parseStoryNumberReference } from "../../../lib/story-number-reference";
import { withStoryUrl } from "../../../lib/story-url";

export async function resolveStoryIdByNumber(
  repository: D1StoryRepository,
  projectId: string,
  storyNumberRef: string,
) {
  const storyNumber = parseStoryNumberReference(storyNumberRef);
  if (storyNumber === null) {
    return null;
  }
  return repository
    .findIdByStoryNumber(projectId, storyNumber)
    .catch(() => null);
}

export async function parseJsonBody(c: Context<Env>) {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

/**
 * Shared PATCH handler for story update.
 * Caller provides actorId and actorName to allow different auth contexts
 * (OAuth user vs. API key) to record the correct actor in activity logs.
 */
export async function handleCliStoryUpdate(
  c: Context<Env>,
  member: ProjectMember,
  actorId: string,
  actorName: string,
): Promise<Response> {
  const projectId = c.req.param("projectId") ?? "";
  const storyNumberRef = c.req.param("storyNumber") ?? "";

  const storyRepository = new D1StoryRepository(c.env.DB);
  const projectRepository = new D1ProjectRepository(c.env.DB);
  const resolvedStoryId = await resolveStoryIdByNumber(
    storyRepository,
    projectId,
    storyNumberRef,
  );
  if (!resolvedStoryId) {
    return c.json({ error: "Story not found" }, 404);
  }

  const payload = await parseJsonBody(c);
  if (payload === null) {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  const parsed = parseUpdateStoryRequest(payload);
  if (!parsed.ok) {
    return c.json({ error: parsed.message }, 400);
  }

  // Only an estimate needs the project; membership already proves it exists.
  let allowedStoryPoints: number[] | undefined;
  if (parsed.value.storyPoint !== undefined) {
    const projectResult = await projectRepository.findById(projectId);
    if (projectResult.isErr()) {
      return c.json({ error: "Failed to load project" }, 500);
    }
    if (!projectResult.value) {
      return c.json({ error: "Project not found" }, 404);
    }
    allowedStoryPoints = getPointScale(
      projectResult.value.pointScaleType,
      projectResult.value.customPointScale,
    );
  }

  const reviewUrlFields = parseReviewUrlFields(payload);
  if (!reviewUrlFields.ok) {
    return c.json({ error: reviewUrlFields.message }, 400);
  }
  // Replacing the whole list would let one writer undo another.
  if (reviewUrlFields.value.reviewUrls !== undefined) {
    return c.json(
      { error: "Use addReviewUrls and removeReviewUrls to change review URLs" },
      400,
    );
  }

  let placement: StoryPlacement | null = null;
  if (payload.placement !== undefined) {
    const parsedPlacement = parseStoryPlacement(payload.placement);
    if (parsedPlacement.isErr()) {
      return c.json({ error: "Invalid placement" }, 400);
    }
    placement = parsedPlacement.value;
  }

  const activityRepository = new D1StoryActivityRepository(
    c.env.DB,
    actorOriginOf(c),
  );
  const notificationRepository = new D1NotificationRepository(c.env.DB);
  const result = await updateStoryAtPlacement(
    storyRepository,
    activityRepository,
    {
      projectId,
      id: resolvedStoryId,
      allowedStoryPoints,
      ...parsed.value,
      ...reviewUrlFields.value,
      moveToTopOnLeavingIcebox: true,
      placement,
      byPerson: actsAsPerson(c),
      actor: {
        id: actorId,
        name: actorName,
      },
    },
    {
      ensureCurrentIteration: d1EnsureCurrentIteration(c.env.DB),
      notificationRepository,
      projectRepository,
    },
  );

  if (result.isErr()) {
    const response = toUpdateStoryAtPlacementErrorResponse(result.error);
    return c.json(
      {
        error: response.message,
        ...(response.code && { code: response.code }),
      },
      response.status,
    );
  }
  return c.json({
    story: withStoryUrl(new URL(c.req.url).origin, result.value),
  });
}
