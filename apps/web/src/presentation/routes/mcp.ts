import { d1EnsureCurrentIteration } from "../lib/ensure-current-iteration";
import { withStoryUrl, withStoryUrls } from "../lib/story-url";
import { decisionAnnouncer } from "../web-push";
import { Hono } from "hono";
import {
  McpServer,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  createStoryAtPlacement,
  updateStoryAtPlacement,
} from "../../application/usecases/write-story-at-placement";
import {
  moveStoryToPosition,
  parseStoryPlacement,
} from "../../application/usecases/move-story-to-position";
import {
  findCurrentIterationId,
  resolveStorySection,
} from "../../domain/entities/story-section";
import type { ActorOrigin } from "../../domain/entities/story-timeline";
import {
  DEFAULT_STORY_COMMENT_LIMIT,
  listStoryComments,
  MAX_STORY_COMMENT_LIMIT,
} from "../../application/usecases/list-story-comments";
import { D1StoryTimelineReadRepository } from "../../infrastructure/db/repositories/d1-story-timeline-read-repository";
import {
  decodeTimelineCursor,
  encodeTimelineCursor,
} from "../lib/timeline-cursor";
import { createStoryComment } from "../../application/usecases/create-story-comment";
import { getProject } from "../../application/usecases/get-project";
import { getStory } from "../../application/usecases/get-story";
import { listStories } from "../../application/usecases/list-stories";
import { reorderStories } from "../../application/usecases/reorder-stories";
import { updateStory } from "../../application/usecases/update-story";
import { setStoryArchived } from "../../application/usecases/set-story-archived";
import { D1StoryArchiveRepository } from "../../infrastructure/db/repositories/d1-story-archive-repository";
import { STORY_STATUSES, STORY_TYPES } from "../../domain/entities/story";
import { getPointScale } from "../../domain/entities/project";
import {
  STORY_REVIEW_URL_LIMITS,
  STORY_REVIEW_URL_TYPES,
} from "../../domain/entities/story-review-url";
import { D1StoryActivityRepository } from "../../infrastructure/db/repositories/d1-story-activity-repository";
import { D1NotificationRepository } from "../../infrastructure/db/repositories/d1-notification-repository";
import { D1IterationRepository } from "../../infrastructure/db/repositories/d1-iteration-repository";
import { D1ProjectRepository } from "../../infrastructure/db/repositories/d1-project-repository";
import { D1StoryCommentRepository } from "../../infrastructure/db/repositories/d1-story-comment-repository";
import { D1StoryRepository } from "../../infrastructure/db/repositories/d1-story-repository";
import type { Env } from "../../index";
import { todayIso } from "../../shared/date/today-iso";
import {
  mcpStoryReferenceSchemaFields,
  refineMcpStoryReference,
  resolveMcpStoryId,
} from "./mcp/story-reference";
import { toolFailure, toolJson } from "./mcp/tool-result";
import type { CurrentUser } from "../middleware/access-auth";
import {
  STORY_COMMENT_ARCHIVED_ERROR,
  STORY_COMMENT_NOT_FOUND_ERROR,
} from "../../domain/repositories/story-comment-repository";
import {
  toCreateStoryAtPlacementErrorResponse,
  toMoveStoryErrorResponse,
  toReorderStoriesErrorResponse,
  toStoryArchiveErrorResponse,
  toUpdateStoryAtPlacementErrorResponse,
  toUpdateStoryErrorResponse,
} from "./stories/error-responses";
import {
  isValidReleaseDateField,
  LABEL_NAMES_WRITE_REMOVED_MESSAGE,
  RELEASE_DATE_INVALID_MESSAGE,
} from "./stories/request-parsers";
import { registerCurrentUserTool } from "./mcp/current-user-tool";
import { registerLabelTools } from "./mcp/label-tools";
import { registerStoryRelationTools } from "./mcp/story-relation-tools";
import {
  DECISION_INSTRUCTIONS,
  registerDecisionTools,
} from "./mcp/decision-tools";
import { registerEpicTools } from "./mcp/epic-tools";
import { registerStoryMapTools } from "./mcp/story-map-tools";
import { registerArtifactTools } from "./mcp/artifact-tools";
import { registerArtifactFileTools } from "./mcp/artifact-file-tools";
import { mcpStoryPlacementSchema } from "./mcp/story-placement";
import { requireProjectAccess } from "./mcp/project-access";
import {
  readOnlyToolAnnotations,
  writeToolAnnotations,
} from "./mcp/tool-annotations";

type McpRequestContext = {
  db: D1Database;
  env: Env["Bindings"];
  currentUser: CurrentUser;
  origin: string;
  actor: ActorOrigin;
};

const mcpStoryReviewUrlSchema = z.object({
  type: z.string().describe(`One of: ${STORY_REVIEW_URL_TYPES.join(", ")}.`),
  url: z.string().describe("For github, starts with https://github.com/."),
});

/** Declared only so a client still sending label names gets an error instead of a silently dropped field. */
const legacyLabelNames = z
  .unknown()
  .optional()
  .refine((value) => value === undefined, {
    message: LABEL_NAMES_WRITE_REMOVED_MESSAGE,
  });

function createMcpServer({
  db,
  env,
  currentUser,
  origin,
  actor,
  defer,
}: McpRequestContext & {
  defer: (work: Promise<unknown>) => void;
}): McpServer {
  const server = new McpServer(
    {
      name: "tatsumaki",
      version: "0.0.1",
    },
    { instructions: DECISION_INSTRUCTIONS },
  );

  for (const archived of [true, false]) {
    server.registerTool(
      archived ? "archive_story" : "unarchive_story",
      {
        title: archived ? "Archive Story" : "Restore Story",
        annotations: writeToolAnnotations,
        description: archived
          ? "Archive an unstarted or rejected story."
          : "Restore an archived story.",
        inputSchema: z
          .object({
            projectId: z.string().min(1),
            ...mcpStoryReferenceSchemaFields,
          })
          .superRefine(refineMcpStoryReference),
      },
      async ({ projectId, storyId, storyNumber }) => {
        const access = await requireProjectAccess(
          new D1ProjectRepository(db),
          projectId,
          currentUser.id,
          env,
          archived
            ? "Viewers cannot archive stories."
            : "Viewers cannot restore stories.",
        );
        if (!access.ok) return access.response;
        const repository = new D1StoryRepository(db);
        const resolved = await resolveMcpStoryId(
          repository,
          projectId,
          storyId,
          storyNumber,
        );
        if (!resolved.ok)
          return {
            content: [{ type: "text" as const, text: resolved.message }],
            isError: true,
          };
        const result = await setStoryArchived(
          repository,
          new D1StoryArchiveRepository(db, actor),
          {
            projectId,
            storyId: resolved.storyId,
            archived,
            actorId: currentUser.id,
            actorName: currentUser.email ?? currentUser.id,
          },
        );
        if (result.isErr())
          return toolFailure(toStoryArchiveErrorResponse(result.error).message);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                story: withStoryUrl(origin, result.value),
              }),
            },
          ],
        };
      },
    );
  }

  server.registerTool(
    "get_project",
    {
      title: "Get Project",
      annotations: readOnlyToolAnnotations,
      description:
        "Get a project's information from tatsumaki by its ID. Returns project name, settings (pointScaleType, sprintDurationDays, etc.), and the caller's role. When acceptancePolicy is humans_only, only a person can move a story to Accepted; agents cannot. Also verifies that the caller has access to this project.",
      inputSchema: z.object({
        projectId: z.string().min(1).describe("The project ID"),
      }),
    },
    async ({ projectId }) => {
      const projectRepository = new D1ProjectRepository(db);
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
      );

      if (!access.ok) {
        return access.response;
      }

      const result = await getProject(projectRepository, { projectId });

      if (result.isErr()) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Failed to fetch project: ${result.error}`,
            },
          ],
          isError: true,
        };
      }

      if (!result.value) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Project not found: ${projectId}`,
            },
          ],
          isError: true,
        };
      }

      return toolJson({
        project: { ...result.value, currentUserRole: access.member.role },
      });
    },
  );

  server.registerTool(
    "list_stories",
    {
      title: "List Stories",
      annotations: readOnlyToolAnnotations,
      description:
        "Fetch stories from a tatsumaki project. Returns stories in priority order with their section and iteration number. Each story has `url`, its page in the web app. Supports filtering to the current iteration or the Icebox and limiting to the top N stories.",
      inputSchema: z.object({
        projectId: z.string().min(1).describe("The project ID"),
        archived: z.enum(["exclude", "include", "only"]).optional(),
        status: z
          .enum(STORY_STATUSES)
          .optional()
          .describe("Filter by status. Omit to return all stories."),
        iterationScope: z
          .enum(["current"])
          .optional()
          .describe(
            "Filter stories to the current iteration only. Omit to return all stories.",
          ),
        labelIds: z
          .array(z.string())
          .optional()
          .describe(
            "Return stories carrying any of these label IDs (see list_labels).",
          ),
        icebox: z
          .literal(true)
          .optional()
          .describe(
            "Return only stories in the Icebox. Cannot be combined with iterationScope.",
          ),
        limit: z
          .number()
          .int()
          .positive()
          .optional()
          .describe(
            "Maximum number of stories to return from the top of the priority-ordered list.",
          ),
      }),
    },
    async ({
      projectId,
      status,
      iterationScope,
      limit,
      archived,
      labelIds,
      icebox,
    }) => {
      const projectRepository = new D1ProjectRepository(db);
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
      );

      if (!access.ok) {
        return access.response;
      }

      if (icebox && iterationScope !== undefined) {
        return toolFailure("icebox and iterationScope cannot be combined");
      }

      const iterations = await new D1IterationRepository(db).list(projectId);
      if (iterations.isErr()) {
        return toolFailure(
          `Failed to fetch current iteration: ${iterations.error}`,
        );
      }
      const currentIterationId = findCurrentIterationId(
        iterations.value,
        todayIso(),
      );

      const repository = new D1StoryRepository(db);
      const result = await listStories(repository, {
        projectId,
        ...(archived ? { archived } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(labelIds && labelIds.length > 0 ? { labelIds } : {}),
        ...(icebox ? { isIcebox: true } : {}),
      });

      if (result.isErr()) {
        return toolFailure(`Failed to fetch stories: ${result.error}`);
      }

      let stories = result.value;

      if (iterationScope === "current") {
        stories = currentIterationId
          ? stories.filter((story) => story.iterationId === currentIterationId)
          : [];
      }

      if (limit !== undefined) {
        stories = stories.slice(0, limit);
      }

      const iterationNumberById = new Map(
        iterations.value.map((iteration) => [
          iteration.id,
          iteration.iterationNumber,
        ]),
      );
      return toolJson({
        stories: stories.map((story) => ({
          ...withStoryUrl(origin, story),
          section: resolveStorySection(story, currentIterationId),
          iterationNumber:
            iterationNumberById.get(story.iterationId ?? "") ?? null,
        })),
      });
    },
  );

  server.registerTool(
    "get_story",
    {
      title: "Get Story",
      annotations: readOnlyToolAnnotations,
      description:
        "Get a single story from a tatsumaki project by story ID or human-visible story number. Returns the whole story, including labels, owners, blockers and `url`, its page in the web app.",
      inputSchema: z
        .object({
          projectId: z.string().min(1).describe("The project ID"),
          ...mcpStoryReferenceSchemaFields,
        })
        .superRefine(refineMcpStoryReference),
    },
    async ({ projectId, storyId, storyNumber }) => {
      const projectRepository = new D1ProjectRepository(db);
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
      );

      if (!access.ok) {
        return access.response;
      }
      const repository = new D1StoryRepository(db);
      const resolved = await resolveMcpStoryId(
        repository,
        projectId,
        storyId,
        storyNumber,
      );
      if (!resolved.ok) {
        return {
          content: [{ type: "text" as const, text: resolved.message }],
          isError: true,
        };
      }

      const result = await getStory(repository, {
        projectId,
        storyId: resolved.storyId,
      });

      if (result.isErr()) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Failed to fetch story: ${result.error}`,
            },
          ],
          isError: true,
        };
      }

      if (!result.value) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Story not found: ${resolved.storyId}`,
            },
          ],
          isError: true,
        };
      }

      return toolJson({ story: withStoryUrl(origin, result.value) });
    },
  );

  server.registerTool(
    "reorder_stories",
    {
      title: "Reorder Stories",
      annotations: writeToolAnnotations,
      description:
        "Change story priority in a tatsumaki project. Either supply story IDs in the desired order (orderedIds), or move one story by number (storyNumber with placement) among the stories outside the Icebox.",
      inputSchema: z.object({
        projectId: z.string().min(1).describe("The project ID"),
        orderedIds: z
          .array(z.string().min(1))
          .min(1)
          .optional()
          .describe(
            "Story IDs in the desired order. Must be unique and belong to the same project.",
          ),
        storyNumber: z
          .number()
          .int()
          .positive()
          .optional()
          .describe("The story to move. Use together with placement."),
        placement: mcpStoryPlacementSchema.optional(),
      }),
    },
    async ({ projectId, orderedIds, storyNumber, placement }) => {
      const projectRepository = new D1ProjectRepository(db);
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
        env,
        "Viewers cannot change stories",
      );

      if (!access.ok) {
        return access.response;
      }

      if (orderedIds !== undefined && storyNumber !== undefined) {
        return toolFailure("orderedIds and storyNumber cannot be combined");
      }

      const repository = new D1StoryRepository(db);
      if (storyNumber !== undefined) {
        const parsed = parseStoryPlacement(placement);
        if (parsed.isErr()) {
          return toolFailure("storyNumber and placement must be valid");
        }
        const moved = await moveStoryToPosition(repository, {
          projectId,
          storyNumber,
          placement: parsed.value,
        });
        if (moved.isErr()) {
          return toolFailure(toMoveStoryErrorResponse(moved.error).message);
        }
        return toolJson({ stories: withStoryUrls(origin, moved.value) });
      }

      if (orderedIds === undefined) {
        return toolFailure("orderedIds must be a string array");
      }
      const result = await reorderStories(repository, projectId, orderedIds);

      if (result.isErr()) {
        return toolFailure(toReorderStoriesErrorResponse(result.error).message);
      }

      return toolJson({ stories: withStoryUrls(origin, result.value) });
    },
  );

  server.registerTool(
    "create_story",
    {
      title: "Create Story",
      annotations: writeToolAnnotations,
      description:
        "Create a story in a tatsumaki project. Returns the created story with its `url`.",
      inputSchema: z.object({
        projectId: z.string().min(1).describe("The project ID"),
        title: z.string().optional().describe("The story title. Required."),
        type: z
          .string()
          .optional()
          .describe(
            `The story type. Required. One of: ${STORY_TYPES.join(", ")}.`,
          ),
        description: z.string().describe("The story description."),
        labelIds: z
          .array(z.string())
          .optional()
          .describe("Label IDs to attach to the story (see list_labels)."),
        reviewUrls: z
          .array(mcpStoryReviewUrlSchema)
          .optional()
          .describe(
            `Where the work is reviewed, such as GitHub pull requests. At most ${STORY_REVIEW_URL_LIMITS.perStory}.`,
          ),
        isIcebox: z
          .boolean()
          .optional()
          .describe("Whether the story should start in Icebox."),
        storyPoint: z
          .number()
          .nullable()
          .optional()
          .describe("The story point estimate, on the project's point scale."),
        releaseDate: z
          .string()
          .nullable()
          .optional()
          .describe("Planned date of a release marker (YYYY-MM-DD)."),
        placement: mcpStoryPlacementSchema.optional(),
      }),
    },
    async ({
      projectId,
      title,
      type,
      description,
      labelIds,
      reviewUrls,
      isIcebox,
      storyPoint,
      releaseDate,
      placement,
    }) => {
      const projectRepository = new D1ProjectRepository(db);
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
        env,
        "Viewers cannot change stories",
      );

      if (!access.ok) {
        return access.response;
      }

      if (!isValidReleaseDateField(releaseDate)) {
        return toolFailure(RELEASE_DATE_INVALID_MESSAGE);
      }
      const parsedPlacement =
        placement === undefined ? null : parseStoryPlacement(placement);
      if (parsedPlacement?.isErr()) {
        return toolFailure("Invalid placement");
      }

      const projectResult = await projectRepository.findById(projectId);
      if (projectResult.isErr() || !projectResult.value) {
        return {
          content: [{ type: "text" as const, text: "Project not found." }],
          isError: true,
        };
      }
      const allowedStoryPoints = getPointScale(
        projectResult.value.pointScaleType,
        projectResult.value.customPointScale,
      );

      const repository = new D1StoryRepository(db);
      const activityRepository = new D1StoryActivityRepository(db, actor);
      const notificationRepository = new D1NotificationRepository(db);
      const result = await createStoryAtPlacement(
        repository,
        activityRepository,
        {
          projectId,
          title: title ?? "",
          type: type ?? "",
          description,
          status: "Unstarted",
          isIcebox: isIcebox ?? false,
          storyPoint: storyPoint ?? null,
          allowedStoryPoints,
          labelIds: labelIds ?? [],
          reviewUrls: reviewUrls ?? [],
          ...(releaseDate !== undefined ? { releaseDate } : {}),
          placement: parsedPlacement?.isOk() ? parsedPlacement.value : null,
          actorUserId: currentUser.id,
          actorName: currentUser.email ?? currentUser.id,
        },
        { notificationRepository },
      );

      if (result.isErr()) {
        return toolFailure(
          toCreateStoryAtPlacementErrorResponse(
            result.error,
            parsedPlacement !== null,
          ).message,
        );
      }

      return toolJson({ story: withStoryUrl(origin, result.value) });
    },
  );

  server.registerTool(
    "update_story",
    {
      title: "Update Story",
      annotations: writeToolAnnotations,
      description:
        "Update a story's fields in a tatsumaki project. Supports partial updates — only specified fields are changed. Does not update status — use update_story_status for status changes. Identify the story by storyId or storyNumber. Returns the updated story.",
      inputSchema: z
        .object({
          projectId: z.string().min(1).describe("The project ID"),
          ...mcpStoryReferenceSchemaFields,
          title: z.string().optional().describe("The story title"),
          description: z.string().optional().describe("The story description"),
          type: z
            .enum(STORY_TYPES)
            .optional()
            .describe(`The story type. One of: ${STORY_TYPES.join(", ")}.`),
          storyPoint: z
            .number()
            .nullable()
            .optional()
            .describe("The story point estimate. Set to null to clear."),
          labels: legacyLabelNames,
          labelIds: z
            .array(z.string())
            .optional()
            .describe(
              "Replaces the whole label set with these label IDs (see list_labels).",
            ),
          addLabelIds: z
            .array(z.string())
            .optional()
            .describe("Label IDs to add to the story (see list_labels)."),
          removeLabelIds: z
            .array(z.string())
            .optional()
            .describe("Label IDs to remove from the story."),
          addReviewUrls: z
            .array(mcpStoryReviewUrlSchema)
            .optional()
            .describe(
              `Review URLs to add, such as GitHub pull requests. A story keeps at most ${STORY_REVIEW_URL_LIMITS.perStory}; one already saved is not repeated.`,
            ),
          removeReviewUrls: z
            .array(z.string())
            .optional()
            .describe("Review URLs to remove."),
          isIcebox: z
            .boolean()
            .optional()
            .describe(
              'Whether the story should be in Icebox. A story leaving the Icebox keeps its priority; add placement {"position":"top"} to put it first.',
            ),
          ownerIds: z
            .array(z.string())
            .optional()
            .describe(
              "User IDs of the owners; replaces all owners, [] clears.",
            ),
          releaseDate: z
            .string()
            .nullable()
            .optional()
            .describe(
              "Planned date of a release marker (YYYY-MM-DD). Set to null to clear.",
            ),
          placement: mcpStoryPlacementSchema.optional(),
        })
        .superRefine(refineMcpStoryReference),
    },
    async ({
      projectId,
      storyId,
      storyNumber,
      title,
      description,
      type,
      storyPoint,
      labelIds,
      addLabelIds,
      removeLabelIds,
      addReviewUrls,
      removeReviewUrls,
      isIcebox,
      ownerIds,
      releaseDate,
      placement,
    }) => {
      const projectRepository = new D1ProjectRepository(db);
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
        env,
        "Viewers cannot change stories",
      );

      if (!access.ok) {
        return access.response;
      }

      const projectResult = await projectRepository.findById(projectId);
      if (projectResult.isErr() || !projectResult.value) {
        return {
          content: [{ type: "text" as const, text: "Project not found." }],
          isError: true,
        };
      }
      const allowedStoryPoints = getPointScale(
        projectResult.value.pointScaleType,
        projectResult.value.customPointScale,
      );

      const repository = new D1StoryRepository(db);
      const resolved = await resolveMcpStoryId(
        repository,
        projectId,
        storyId,
        storyNumber,
      );
      if (!resolved.ok) {
        return {
          content: [{ type: "text" as const, text: resolved.message }],
          isError: true,
        };
      }

      if (!isValidReleaseDateField(releaseDate)) {
        return toolFailure(RELEASE_DATE_INVALID_MESSAGE);
      }
      const parsedPlacement =
        placement === undefined ? null : parseStoryPlacement(placement);
      if (parsedPlacement?.isErr()) {
        return toolFailure("Invalid placement");
      }

      const activityRepository = new D1StoryActivityRepository(db, actor);
      const notificationRepository = new D1NotificationRepository(db);
      const result = await updateStoryAtPlacement(
        repository,
        activityRepository,
        {
          projectId,
          id: resolved.storyId,
          ...(title !== undefined ? { title } : {}),
          ...(description !== undefined ? { description } : {}),
          ...(type !== undefined ? { type } : {}),
          ...(storyPoint !== undefined ? { storyPoint } : {}),
          allowedStoryPoints,
          ...(labelIds !== undefined ? { labelIds } : {}),
          ...(addLabelIds !== undefined ? { addLabelIds } : {}),
          ...(removeLabelIds !== undefined ? { removeLabelIds } : {}),
          ...(addReviewUrls !== undefined ? { addReviewUrls } : {}),
          ...(removeReviewUrls !== undefined ? { removeReviewUrls } : {}),
          ...(isIcebox !== undefined ? { isIcebox } : {}),
          ...(ownerIds !== undefined ? { ownerIds } : {}),
          ...(releaseDate !== undefined ? { releaseDate } : {}),
          placement: parsedPlacement?.isOk() ? parsedPlacement.value : null,
          actor: {
            id: currentUser.id,
            name: currentUser.email ?? currentUser.id,
          },
        },
        {
          ensureCurrentIteration: d1EnsureCurrentIteration(db),
          notificationRepository,
          projectRepository,
        },
      );

      if (result.isErr()) {
        return toolFailure(
          toUpdateStoryAtPlacementErrorResponse(result.error).message,
        );
      }

      return toolJson({ story: withStoryUrl(origin, result.value) });
    },
  );

  server.registerTool(
    "update_story_status",
    {
      title: "Update Story Status",
      annotations: writeToolAnnotations,
      description:
        "Update a story status in a tatsumaki project. Identify the story by storyId or storyNumber. When the project's acceptancePolicy is humans_only (see get_project), stop at Delivered and report that the story is waiting for a person to accept it in the web app; setting Accepted is refused with ACCEPTANCE_REQUIRES_HUMAN, so do not retry or accept it another way. Returns the updated story.",
      inputSchema: z
        .object({
          projectId: z.string().min(1).describe("The project ID"),
          ...mcpStoryReferenceSchemaFields,
          status: z
            .enum(STORY_STATUSES)
            .describe(
              `The target story status. One of: ${STORY_STATUSES.join(", ")}.`,
            ),
        })
        .superRefine(refineMcpStoryReference),
    },
    async ({ projectId, storyId, storyNumber, status }) => {
      const projectRepository = new D1ProjectRepository(db);
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
        env,
        "Viewers cannot change stories",
      );

      if (!access.ok) {
        return access.response;
      }

      const repository = new D1StoryRepository(db);
      const resolved = await resolveMcpStoryId(
        repository,
        projectId,
        storyId,
        storyNumber,
      );
      if (!resolved.ok) {
        return {
          content: [{ type: "text" as const, text: resolved.message }],
          isError: true,
        };
      }

      const activityRepository = new D1StoryActivityRepository(db, actor);
      const notificationRepository = new D1NotificationRepository(db);
      const result = await updateStory(
        repository,
        activityRepository,
        {
          projectId,
          id: resolved.storyId,
          status,
          actor: {
            id: currentUser.id,
            name: currentUser.email ?? currentUser.id,
          },
        },
        {
          ensureCurrentIteration: d1EnsureCurrentIteration(db),
          notificationRepository,
        },
      );

      if (result.isErr()) {
        const response = toUpdateStoryErrorResponse(result.error);
        return {
          content: [
            {
              type: "text" as const,
              text: response.code
                ? `${response.code}: ${response.message}`
                : response.message,
            },
          ],
          isError: true,
        };
      }

      return toolJson({ story: withStoryUrl(origin, result.value) });
    },
  );

  server.registerTool(
    "list_story_comments",
    {
      title: "List Story Comments",
      annotations: readOnlyToolAnnotations,
      description:
        "Read the comments on a story in a tatsumaki project, including replies people wrote in the web app. Identify the story by storyId or storyNumber. While hasMore is true, call again with cursor set to nextCursor and the same order.",
      inputSchema: z
        .object({
          projectId: z.string().min(1).describe("The project ID"),
          ...mcpStoryReferenceSchemaFields,
          order: z
            .enum(["oldest", "newest"])
            .optional()
            .describe("Which comments come first. Defaults to oldest."),
          limit: z
            .number()
            .int()
            .positive()
            .optional()
            .describe(
              `Comments per page (default ${DEFAULT_STORY_COMMENT_LIMIT}, at most ${MAX_STORY_COMMENT_LIMIT}).`,
            ),
          cursor: z
            .string()
            .optional()
            .describe("nextCursor of the previous page."),
        })
        .superRefine(refineMcpStoryReference),
    },
    async ({ projectId, storyId, storyNumber, order, limit, cursor }) => {
      const access = await requireProjectAccess(
        new D1ProjectRepository(db),
        projectId,
        currentUser.id,
      );
      if (!access.ok) {
        return access.response;
      }

      const decoded = cursor ? decodeTimelineCursor(cursor) : undefined;
      if (decoded && !decoded.ok) {
        return toolFailure("Invalid cursor");
      }

      const storyRepository = new D1StoryRepository(db);
      const resolved = await resolveMcpStoryId(
        storyRepository,
        projectId,
        storyId,
        storyNumber,
      );
      if (!resolved.ok) {
        return toolFailure(resolved.message);
      }
      const story = await getStory(storyRepository, {
        projectId,
        storyId: resolved.storyId,
      });
      if (story.isErr() || !story.value) {
        return toolFailure(`Story not found: ${resolved.storyId}`);
      }

      const result = await listStoryComments(
        new D1StoryTimelineReadRepository(db),
        {
          projectId,
          storyId: resolved.storyId,
          order: order ?? "oldest",
          limit,
          cursor: decoded,
        },
      );
      if (result.isErr()) {
        return toolFailure("Failed to load comments");
      }
      const { comments, hasMore, nextBefore } = result.value;
      return toolJson({
        comments,
        hasMore,
        nextCursor: nextBefore
          ? encodeTimelineCursor(nextBefore.createdAt, nextBefore.id)
          : null,
      });
    },
  );

  server.registerTool(
    "create_story_comment",
    {
      title: "Create Story Comment",
      annotations: writeToolAnnotations,
      description:
        "Add a comment to a story in a tatsumaki project. Identify the story by storyId or storyNumber. Returns the created comment id and body.",
      inputSchema: z
        .object({
          projectId: z.string().min(1).describe("The project ID"),
          ...mcpStoryReferenceSchemaFields,
          body: z.string().min(1).describe("The comment body"),
        })
        .superRefine(refineMcpStoryReference),
    },
    async ({ projectId, storyId, storyNumber, body }) => {
      const projectRepository = new D1ProjectRepository(db);
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
        env,
        "Viewers cannot change stories",
      );

      if (!access.ok) {
        return access.response;
      }

      const storyRepository = new D1StoryRepository(db);
      const resolved = await resolveMcpStoryId(
        storyRepository,
        projectId,
        storyId,
        storyNumber,
      );
      if (!resolved.ok) {
        return {
          content: [{ type: "text" as const, text: resolved.message }],
          isError: true,
        };
      }

      const storyResult = await getStory(storyRepository, {
        projectId,
        storyId: resolved.storyId,
      });
      if (storyResult.isErr() || !storyResult.value) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Story not found: ${resolved.storyId}`,
            },
          ],
          isError: true,
        };
      }

      const repository = new D1StoryCommentRepository(db, actor);
      const result = await createStoryComment(repository, {
        projectId,
        storyId: resolved.storyId,
        userId: currentUser.id,
        actorName: currentUser.email ?? currentUser.id,
        body,
        notify: {
          storyTitle: storyResult.value.title,
          ownerIds: storyResult.value.ownerIds,
        },
      });

      if (result.isErr()) {
        const message =
          result.error === STORY_COMMENT_ARCHIVED_ERROR
            ? "Archived stories are read-only"
            : result.error === STORY_COMMENT_NOT_FOUND_ERROR
              ? `Story not found: ${resolved.storyId}`
              : `Failed to create comment: ${result.error}`;
        return {
          content: [{ type: "text" as const, text: message }],
          isError: true,
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              comment: {
                id: result.value.id,
                body: result.value.body,
              },
            }),
          },
        ],
      };
    },
  );

  registerCurrentUserTool(server, { db, currentUser });
  registerStoryRelationTools(server, { db, env, currentUser, origin });
  registerDecisionTools(server, {
    db,
    env,
    currentUser,
    actor,
    announce: decisionAnnouncer(env, origin, defer),
  });
  registerLabelTools(server, { db, env, currentUser });
  registerEpicTools(server, { db, env, currentUser });
  registerStoryMapTools(server, { db, env, currentUser, origin, actor });
  registerArtifactTools(server, { db, env, currentUser, origin });
  registerArtifactFileTools(server, { db, env, currentUser, origin });

  return server;
}

export async function handleMcpRequest(
  request: Request,
  env: Env["Bindings"],
  currentUser: CurrentUser,
  agentName: string | null = null,
  /** The request's `waitUntil`, for work that outlives the response. */
  defer: (work: Promise<unknown>) => void = (work) => void work,
): Promise<Response> {
  const server = createMcpServer({
    db: env.DB,
    env,
    currentUser,
    origin: new URL(request.url).origin,
    actor: { channel: "mcp", agentName, apiKeyName: null },
    defer,
  });
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  await server.connect(transport);

  const body = await request
    .clone()
    .json()
    .catch(() => undefined);
  return transport.handleRequest(request, { parsedBody: body });
}

export const mcpRoute = new Hono<Env>();

mcpRoute.all("/mcp", async (c) => {
  return handleMcpRequest(
    c.req.raw,
    c.env,
    c.get("currentUser"),
    null,
    (work) => c.executionCtx.waitUntil(work),
  );
});
