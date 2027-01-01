import { listStoryComments } from "../../../../application/usecases/list-story-comments";
import { D1StoryTimelineReadRepository } from "../../../../infrastructure/db/repositories/d1-story-timeline-read-repository";
import {
  decodeTimelineCursor,
  encodeTimelineCursor,
} from "../../../lib/timeline-cursor";
import { actorOriginOf } from "../../../middleware/actor-origin";
import { Hono } from "hono";
import {
  getStoryByNumber,
  STORY_NOT_FOUND_ERROR,
} from "../../../../application/usecases/get-story-by-number";
import { listStories } from "../../../../application/usecases/list-stories";
import {
  moveStoryToPosition,
  parseStoryPlacement,
  type StoryPlacement,
} from "../../../../application/usecases/move-story-to-position";
import { reorderStories } from "../../../../application/usecases/reorder-stories";
import { unassignStoryIterationByNumber } from "../../../../application/usecases/unassign-story-iteration";
import {
  findCurrentIterationId,
  resolveStorySection,
} from "../../../../domain/entities/story-section";
import { todayIso } from "../../../../shared/date/today-iso";
import { D1IterationRepository } from "../../../../infrastructure/db/repositories/d1-iteration-repository";
import { INVALID_STORY_STATUS_ERROR } from "../../../../application/usecases/story-input";
import { createStoryAtPlacement } from "../../../../application/usecases/write-story-at-placement";
import { createStoryComment } from "../../../../application/usecases/create-story-comment";
import { D1NotificationRepository } from "../../../../infrastructure/db/repositories/d1-notification-repository";
import { D1ProjectRepository } from "../../../../infrastructure/db/repositories/d1-project-repository";
import { D1StoryActivityRepository } from "../../../../infrastructure/db/repositories/d1-story-activity-repository";
import { D1StoryCommentRepository } from "../../../../infrastructure/db/repositories/d1-story-comment-repository";
import { D1StoryRepository } from "../../../../infrastructure/db/repositories/d1-story-repository";
import type { Env } from "../../../../index";
import { resolveActorName } from "../../../lib/actor-name";
import { withStoryUrl, withStoryUrls } from "../../../lib/story-url";
import { parseStoryNumberReference } from "../../../lib/story-number-reference";
import {
  requireProjectEditor,
  requireProjectMembership,
} from "../../project-membership";
import {
  toCreateStoryAtPlacementErrorResponse,
  toMoveStoryErrorResponse,
  toReorderStoriesErrorResponse,
  toUnassignStoryIterationErrorResponse,
} from "../../stories/error-responses";
import {
  STORY_COMMENT_NOT_FOUND_ERROR,
  STORY_COMMENT_ARCHIVED_ERROR,
} from "../../../../domain/repositories/story-comment-repository";
import { getPointScale } from "../../../../domain/entities/project";
import { changeStoryBlocker } from "../../stories/blocker-handlers";
import { handleStoryArchive } from "../../stories/archive-handler";
import {
  parseReviewUrlFields,
  isValidReleaseDateField,
  LABEL_NAMES_WRITE_REMOVED_MESSAGE,
  RELEASE_DATE_INVALID_MESSAGE,
} from "../../stories/request-parsers";
import {
  handleCliStoryUpdate,
  resolveStoryIdByNumber,
  parseJsonBody,
} from "./story-handlers";

export const cliV1StoriesRoute = new Hono<Env>();
const originOf = (c: { req: { url: string } }) => new URL(c.req.url).origin;
cliV1StoriesRoute.post("/:projectId/stories/:storyNumber/archive", (c) =>
  handleStoryArchive(c, true, { storyUrlOrigin: originOf(c) }),
);
cliV1StoriesRoute.post("/:projectId/stories/:storyNumber/unarchive", (c) =>
  handleStoryArchive(c, false, { storyUrlOrigin: originOf(c) }),
);

cliV1StoriesRoute.get("/:projectId/stories/:storyNumber", async (c) => {
  const projectId = c.req.param("projectId");
  const membership = await requireProjectMembership(c, projectId);
  if (!membership.ok) {
    return membership.response;
  }

  const storyNumber = parseStoryNumberReference(c.req.param("storyNumber"));
  if (storyNumber === null) {
    return c.json({ error: "Story not found" }, 404);
  }

  const storyRepository = new D1StoryRepository(c.env.DB);
  const storyResult = await getStoryByNumber(storyRepository, {
    projectId,
    storyNumber,
  });
  if (storyResult.isErr() && storyResult.error === STORY_NOT_FOUND_ERROR) {
    return c.json({ error: "Story not found" }, 404);
  }
  if (storyResult.isErr()) {
    return c.json({ error: "Failed to fetch story" }, 500);
  }

  return c.json({ story: withStoryUrl(originOf(c), storyResult.value) });
});

cliV1StoriesRoute.get("/:projectId/stories", async (c) => {
  const projectId = c.req.param("projectId");
  const membership = await requireProjectMembership(c, projectId);
  if (!membership.ok) {
    return membership.response;
  }

  const status = c.req.query("status");
  const iterationDateScope = c.req.query("iterationDateScope");
  const iceboxRaw = c.req.query("icebox");
  const archived = c.req.query("archived");
  const labelIds = (c.req.query("labelIds") ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  if (
    archived !== undefined &&
    archived !== "only" &&
    archived !== "include" &&
    archived !== "exclude"
  )
    return c.json({ error: "Invalid archived filter" }, 400);
  const limitRaw = c.req.query("limit");

  if (iceboxRaw !== undefined && iceboxRaw !== "true") {
    return c.json({ error: "icebox must be 'true'" }, 400);
  }
  if (iceboxRaw !== undefined && iterationDateScope !== undefined) {
    return c.json(
      { error: "icebox and iterationDateScope cannot be combined" },
      400,
    );
  }

  if (iterationDateScope !== undefined && iterationDateScope !== "current") {
    return c.json({ error: "iterationDateScope must be 'current'" }, 400);
  }

  const CLI_DEFAULT_LIMIT = 100;
  const CLI_MAX_LIMIT = 500;

  let limit: number = CLI_DEFAULT_LIMIT;
  if (limitRaw !== undefined) {
    const parsed = Number(limitRaw);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      return c.json({ error: "limit must be a positive integer" }, 400);
    }
    limit = Math.min(parsed, CLI_MAX_LIMIT);
  }

  const iterations = await new D1IterationRepository(c.env.DB).list(projectId);
  if (iterations.isErr()) {
    return c.json({ error: "Failed to fetch stories" }, 500);
  }
  const currentIterationId = findCurrentIterationId(
    iterations.value,
    todayIso(),
  );
  const storyRepository = new D1StoryRepository(c.env.DB);
  const result = await listStories(storyRepository, {
    projectId,
    ...(archived ? { archived } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(iterationDateScope === "current"
      ? { iterationDateScope: "current" as const }
      : {}),
    ...(iceboxRaw === "true" ? { isIcebox: true } : {}),
    ...(labelIds.length > 0 ? { labelIds } : {}),
    order: { panelCurrentIterationId: currentIterationId },
    limit,
    detailLevel: "summary",
  });

  if (result.isErr()) {
    if (result.error === INVALID_STORY_STATUS_ERROR) {
      return c.json({ error: "Invalid status" }, 400);
    }
    return c.json({ error: "Failed to fetch stories" }, 500);
  }

  const iterationNumberById = new Map(
    iterations.value.map((iteration) => [
      iteration.id,
      iteration.iterationNumber,
    ]),
  );
  const origin = originOf(c);
  return c.json({
    stories: result.value.map((story) => ({
      ...withStoryUrl(origin, story),
      section: resolveStorySection(story, currentIterationId),
      iterationNumber: iterationNumberById.get(story.iterationId ?? "") ?? null,
    })),
  });
});

cliV1StoriesRoute.post("/:projectId/stories", async (c) => {
  const projectId = c.req.param("projectId");
  const membership = await requireProjectEditor(c, projectId);
  if (!membership.ok) {
    return membership.response;
  }

  const payload = await parseJsonBody(c);
  if (payload === null) {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  if (payload.labels !== undefined) {
    return c.json({ error: LABEL_NAMES_WRITE_REMOVED_MESSAGE }, 400);
  }
  if (
    payload.labelIds !== undefined &&
    (!Array.isArray(payload.labelIds) ||
      payload.labelIds.some((id: unknown) => typeof id !== "string"))
  ) {
    return c.json({ error: "labelIds must be an array of strings" }, 400);
  }
  if (
    payload.storyPoint !== undefined &&
    payload.storyPoint !== null &&
    typeof payload.storyPoint !== "number"
  ) {
    return c.json({ error: "Story point must be a number or null" }, 400);
  }
  if (!isValidReleaseDateField(payload.releaseDate)) {
    return c.json({ error: RELEASE_DATE_INVALID_MESSAGE }, 400);
  }
  const reviewUrlFields = parseReviewUrlFields(payload);
  if (!reviewUrlFields.ok) {
    return c.json({ error: reviewUrlFields.message }, 400);
  }
  let placement: StoryPlacement | null = null;
  if (payload.placement !== undefined) {
    const parsedPlacement = parseStoryPlacement(payload.placement);
    if (parsedPlacement.isErr()) {
      return c.json({ error: "Invalid placement" }, 400);
    }
    placement = parsedPlacement.value;
  }
  const repository = new D1StoryRepository(c.env.DB);
  const projectRepository = new D1ProjectRepository(c.env.DB);
  const projectResult = await projectRepository.findById(projectId);
  if (projectResult.isErr()) {
    return c.json({ error: "Failed to load project" }, 500);
  }
  if (!projectResult.value) {
    return c.json({ error: "Project not found" }, 404);
  }
  const allowedStoryPoints = getPointScale(
    projectResult.value.pointScaleType,
    projectResult.value.customPointScale,
  );
  const activityRepository = new D1StoryActivityRepository(
    c.env.DB,
    actorOriginOf(c),
  );
  const notificationRepository = new D1NotificationRepository(c.env.DB);
  const result = await createStoryAtPlacement(
    repository,
    activityRepository,
    {
      projectId,
      title: payload.title ?? "",
      type: payload.type ?? "",
      description: payload.description ?? "",
      status: "Unstarted",
      isIcebox: payload.isIcebox ?? false,
      storyPoint: payload.storyPoint ?? null,
      allowedStoryPoints,
      placement,
      labelIds: Array.isArray(payload.labelIds) ? payload.labelIds : [],
      reviewUrls: reviewUrlFields.value.reviewUrls ?? [],
      ...(payload.releaseDate !== undefined
        ? { releaseDate: payload.releaseDate }
        : {}),
      actorUserId: membership.member.userId,
      actorName: resolveActorName(c),
    },
    { notificationRepository },
  );

  if (result.isErr()) {
    const response = toCreateStoryAtPlacementErrorResponse(
      result.error,
      placement !== null,
    );
    return c.json({ error: response.message }, response.status);
  }

  return c.json({ story: withStoryUrl(originOf(c), result.value) }, 201);
});

cliV1StoriesRoute.post("/:projectId/stories/reorder", async (c) => {
  const projectId = c.req.param("projectId");
  const membership = await requireProjectEditor(c, projectId);
  if (!membership.ok) {
    return membership.response;
  }

  const payload = await parseJsonBody(c);
  if (payload === null) {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  if (payload.orderedIds !== undefined && payload.storyNumber !== undefined) {
    return c.json(
      { error: "orderedIds and storyNumber cannot be combined" },
      400,
    );
  }
  if (payload.storyNumber !== undefined) {
    const placement = parseStoryPlacement(payload.placement);
    if (
      placement.isErr() ||
      typeof payload.storyNumber !== "number" ||
      !Number.isInteger(payload.storyNumber)
    ) {
      return c.json({ error: "storyNumber and placement must be valid" }, 400);
    }
    const moved = await moveStoryToPosition(new D1StoryRepository(c.env.DB), {
      projectId,
      storyNumber: payload.storyNumber,
      placement: placement.value,
    });
    if (moved.isErr()) {
      const response = toMoveStoryErrorResponse(moved.error);
      return c.json({ error: response.message }, response.status);
    }
    return c.json({ stories: withStoryUrls(originOf(c), moved.value) });
  }
  const orderedIds = Array.isArray(payload.orderedIds)
    ? payload.orderedIds.filter(
        (id: unknown): id is string => typeof id === "string",
      )
    : null;
  if (!orderedIds || orderedIds.length === 0) {
    return c.json({ error: "orderedIds must be a string array" }, 400);
  }

  const repository = new D1StoryRepository(c.env.DB);
  const result = await reorderStories(repository, projectId, orderedIds);
  if (result.isErr()) {
    const response = toReorderStoriesErrorResponse(result.error);
    return c.json({ error: response.message }, response.status);
  }

  return c.json({ stories: withStoryUrls(originOf(c), result.value) });
});

cliV1StoriesRoute.delete(
  "/:projectId/stories/:storyNumber/iteration",
  async (c) => {
    const projectId = c.req.param("projectId");
    const membership = await requireProjectMembership(c, projectId);
    if (!membership.ok) {
      return membership.response;
    }
    if (membership.member.role === "viewer") {
      return c.json({ error: "Viewers cannot change story iterations" }, 403);
    }
    const storyNumber = parseStoryNumberReference(c.req.param("storyNumber"));
    if (storyNumber === null) {
      return c.json({ error: "Story not found" }, 404);
    }

    const result = await unassignStoryIterationByNumber(
      new D1StoryRepository(c.env.DB),
      new D1IterationRepository(c.env.DB),
      { projectId, storyNumber },
    );
    if (result.isErr()) {
      const response = toUnassignStoryIterationErrorResponse(result.error);
      return c.json({ error: response.message }, response.status);
    }

    return c.json({
      ...result.value,
      story: withStoryUrl(originOf(c), result.value.story),
    });
  },
);

cliV1StoriesRoute.patch("/:projectId/stories/:storyNumber", async (c) => {
  const projectId = c.req.param("projectId");
  const membership = await requireProjectEditor(c, projectId);
  if (!membership.ok) {
    return membership.response;
  }

  return handleCliStoryUpdate(
    c,
    membership.member,
    membership.member.userId,
    resolveActorName(c),
  );
});

cliV1StoriesRoute.get(
  "/:projectId/stories/:storyNumber/comments",
  async (c) => {
    const projectId = c.req.param("projectId");
    const membership = await requireProjectMembership(c, projectId);
    if (!membership.ok) {
      return membership.response;
    }
    const order = c.req.query("order") ?? "oldest";
    if (order !== "oldest" && order !== "newest") {
      return c.json({ error: "order must be oldest or newest" }, 400);
    }
    const limitRaw = c.req.query("limit");
    const limit = limitRaw === undefined ? undefined : Number(limitRaw);
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
      return c.json({ error: "limit must be a positive integer" }, 400);
    }
    const cursorRaw = c.req.query("cursor");
    const cursor = cursorRaw ? decodeTimelineCursor(cursorRaw) : undefined;
    if (cursor && !cursor.ok) {
      return c.json({ error: "Invalid cursor" }, 400);
    }
    const storyId = await resolveStoryIdByNumber(
      new D1StoryRepository(c.env.DB),
      projectId,
      c.req.param("storyNumber"),
    );
    if (!storyId) {
      return c.json({ error: "Story not found" }, 404);
    }
    const result = await listStoryComments(
      new D1StoryTimelineReadRepository(c.env.DB),
      { projectId, storyId, order, limit, cursor },
    );
    if (result.isErr()) {
      return c.json({ error: "Failed to load comments" }, 500);
    }
    const { comments, hasMore, nextBefore } = result.value;
    return c.json({
      comments,
      hasMore,
      nextCursor: nextBefore
        ? encodeTimelineCursor(nextBefore.createdAt, nextBefore.id)
        : null,
    });
  },
);

cliV1StoriesRoute.post(
  "/:projectId/stories/:storyNumber/comments",
  async (c) => {
    const projectId = c.req.param("projectId");
    const membership = await requireProjectEditor(c, projectId);
    if (!membership.ok) {
      return membership.response;
    }
    const payload = await parseJsonBody(c);
    if (payload === null) {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if (typeof payload.body !== "string" || payload.body.length === 0) {
      return c.json({ error: "body is required" }, 400);
    }
    const storyRepository = new D1StoryRepository(c.env.DB);
    const resolvedStoryId = await resolveStoryIdByNumber(
      storyRepository,
      projectId,
      c.req.param("storyNumber"),
    );
    if (!resolvedStoryId) {
      return c.json({ error: "Story not found" }, 404);
    }
    const repository = new D1StoryCommentRepository(c.env.DB, actorOriginOf(c));
    const result = await createStoryComment(repository, {
      projectId,
      storyId: resolvedStoryId,
      userId: membership.member.userId,
      actorName: resolveActorName(c),
      body: payload.body,
    });
    if (result.isErr()) {
      if (result.error === STORY_COMMENT_ARCHIVED_ERROR)
        return c.json({ error: "Archived stories are read-only" }, 409);
      if (result.error === STORY_COMMENT_NOT_FOUND_ERROR) {
        return c.json({ error: "Story not found" }, 404);
      }
      return c.json({ error: "Failed to create comment" }, 500);
    }
    return c.json({ comment: result.value }, 201);
  },
);

for (const [method, action] of [
  ["post", "add"],
  ["delete", "remove"],
] as const) {
  cliV1StoriesRoute[method](
    "/:projectId/stories/:storyNumber/blockers",
    async (c) => {
      const projectId = c.req.param("projectId");
      const membership = await requireProjectEditor(c, projectId);
      if (!membership.ok) {
        return membership.response;
      }

      const change = await changeStoryBlocker(c, { projectId, action });
      if (!change.ok) {
        return change.response;
      }

      return c.json({
        story: withStoryUrl(originOf(c), change.story),
        relatedStory: withStoryUrl(originOf(c), change.relatedStory),
        changed: change.changed,
      });
    },
  );
}
