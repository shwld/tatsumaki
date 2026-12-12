import { d1EnsureCurrentIteration } from "../lib/ensure-current-iteration";
import { Hono } from "hono";
import {
  McpServer,
  WebStandardStreamableHTTPServerTransport,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import { createStory } from "../../application/usecases/create-story";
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
import { D1StoryActivityRepository } from "../../infrastructure/db/repositories/d1-story-activity-repository";
import { D1NotificationRepository } from "../../infrastructure/db/repositories/d1-notification-repository";
import { D1IterationRepository } from "../../infrastructure/db/repositories/d1-iteration-repository";
import { D1ProjectRepository } from "../../infrastructure/db/repositories/d1-project-repository";
import { D1StoryCommentRepository } from "../../infrastructure/db/repositories/d1-story-comment-repository";
import { D1StoryRepository } from "../../infrastructure/db/repositories/d1-story-repository";
import type { Env } from "../../index";
import { todayIso } from "../../shared/date/today-iso";
import { parseStoryNumberReference } from "../lib/story-number-reference";
import type { CurrentUser } from "../middleware/access-auth";
import { STORY_COMMENT_NOT_FOUND_ERROR } from "../../domain/repositories/story-comment-repository";
import {
  toCreateStoryErrorResponse,
  toReorderStoriesErrorResponse,
  toUpdateStoryErrorResponse,
} from "./stories/error-responses";
import { LABEL_NAMES_WRITE_REMOVED_MESSAGE } from "./stories/request-parsers";
import { registerEpicTools } from "./mcp/epic-tools";
import { requireProjectAccess } from "./mcp/project-access";
import {
  readOnlyToolAnnotations,
  writeToolAnnotations,
} from "./mcp/tool-annotations";

type McpRequestContext = {
  db: D1Database;
  env: Env["Bindings"];
  currentUser: CurrentUser;
};

/** Declared only so a client still sending label names gets an error instead of a silently dropped field. */
const legacyLabelNames = z
  .unknown()
  .optional()
  .refine((value) => value === undefined, {
    message: LABEL_NAMES_WRITE_REMOVED_MESSAGE,
  });

const mcpStoryReferenceSchemaFields = {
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

function refineMcpStoryReference(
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

async function resolveMcpStoryId(
  repository: D1StoryRepository,
  projectId: string,
  storyId: string | undefined,
  storyNumber: number | string | undefined,
): Promise<{ ok: true; storyId: string } | { ok: false; message: string }> {
  const hasId = storyId !== undefined;
  const hasNum = storyNumber !== undefined;
  if (hasId && hasNum) {
    return {
      ok: false,
      message: "Specify exactly one of storyId or storyNumber.",
    };
  }
  if (!hasId && !hasNum) {
    return {
      ok: false,
      message: "Specify storyId or storyNumber.",
    };
  }
  if (hasId) {
    return { ok: true, storyId: storyId! };
  }
  const num = parseMcpStoryNumber(storyNumber as number | string);
  if (num === null) {
    return {
      ok: false,
      message:
        'Invalid storyNumber. Use a positive integer or a string such as "42" or "#42".',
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

function createMcpServer({
  db,
  env,
  currentUser,
}: McpRequestContext): McpServer {
  const server = new McpServer({
    name: "tatsumaki",
    version: "0.0.1",
  });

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
        );
        if (!access.ok) return access.response;
        if (access.member.role === "viewer")
          return {
            content: [
              {
                type: "text" as const,
                text: "Viewers cannot archive stories.",
              },
            ],
            isError: true,
          };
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
          new D1StoryArchiveRepository(db),
          {
            projectId,
            storyId: resolved.storyId,
            archived,
            actorId: currentUser.id,
            actorName: currentUser.email ?? currentUser.id,
          },
        );
        if (result.isErr())
          return {
            content: [
              {
                type: "text" as const,
                text: `Failed to change archive state: ${result.error}`,
              },
            ],
            isError: true,
          };
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({ story: result.value }),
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
        "Get a project's information from tatsumaki by its ID. Returns project name, settings (pointScaleType, sprintDurationDays, etc.), and the caller's role. Also verifies that the caller has access to this project.",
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

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              project: {
                id: result.value.id,
                name: result.value.name,
                sprintDurationDays: result.value.sprintDurationDays,
                pointScaleType: result.value.pointScaleType,
                customPointScale: result.value.customPointScale,
                estimateBugs: result.value.estimateBugs,
                estimateChores: result.value.estimateChores,
                iterationStartDay: result.value.iterationStartDay,
                currentUserRole: access.member.role,
              },
            }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "list_stories",
    {
      title: "List Stories",
      annotations: readOnlyToolAnnotations,
      description:
        "Fetch stories from a tatsumaki project. Returns stories in priority order. Supports filtering to the current iteration and limiting to the top N stories.",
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

      const repository = new D1StoryRepository(db);
      const result = await listStories(repository, {
        projectId,
        ...(archived ? { archived } : {}),
        ...(status !== undefined ? { status } : {}),
        ...(labelIds && labelIds.length > 0 ? { labelIds } : {}),
      });

      if (result.isErr()) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Failed to fetch stories: ${result.error}`,
            },
          ],
          isError: true,
        };
      }

      let stories = result.value;

      if (iterationScope === "current") {
        const iterationRepository = new D1IterationRepository(db);
        const iterationResult = await iterationRepository.list(projectId);

        if (iterationResult.isErr()) {
          return {
            content: [
              {
                type: "text" as const,
                text: `Failed to fetch current iteration: ${iterationResult.error}`,
              },
            ],
            isError: true,
          };
        }

        const today = todayIso();
        const currentIteration =
          iterationResult.value.find((iteration) => {
            return iteration.startDate <= today && iteration.endDate > today;
          }) ?? null;

        stories = currentIteration
          ? stories.filter((story) => story.iterationId === currentIteration.id)
          : [];
      }

      if (limit !== undefined) {
        stories = stories.slice(0, limit);
      }

      const serializedStories = stories.map((story) => ({
        id: story.id,
        storyNumber: story.storyNumber,
        title: story.title,
        description: story.description,
        status: story.status,
        isIcebox: story.isIcebox,
        archivedAt: story.archivedAt,
        storyPoint: story.storyPoint,
        type: story.type,
        labels: story.labels,
        iterationId: story.iterationId,
      }));

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ stories: serializedStories }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "get_story",
    {
      title: "Get Story",
      annotations: readOnlyToolAnnotations,
      description:
        "Get a single story from a tatsumaki project by story ID or human-visible story number. Returns id, storyNumber, title, description, status, storyPoint, type, and labels.",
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

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              story: {
                id: result.value.id,
                storyNumber: result.value.storyNumber,
                title: result.value.title,
                description: result.value.description,
                status: result.value.status,
                isIcebox: result.value.isIcebox,
                archivedAt: result.value.archivedAt,
                storyPoint: result.value.storyPoint,
                type: result.value.type,
                labels: result.value.labels,
              },
            }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "reorder_stories",
    {
      title: "Reorder Stories",
      annotations: writeToolAnnotations,
      description:
        "Reorder stories in a tatsumaki project by supplying story IDs in the desired order.",
      inputSchema: z.object({
        projectId: z.string().min(1).describe("The project ID"),
        orderedIds: z
          .array(z.string().min(1))
          .min(1)
          .describe(
            "Story IDs in the desired order. Must be unique and belong to the same project.",
          ),
      }),
    },
    async ({ projectId, orderedIds }) => {
      const projectRepository = new D1ProjectRepository(db);
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
        env,
      );

      if (!access.ok) {
        return access.response;
      }

      const repository = new D1StoryRepository(db);
      const result = await reorderStories(repository, projectId, orderedIds);

      if (result.isErr()) {
        const response = toReorderStoriesErrorResponse(result.error);
        return {
          content: [
            {
              type: "text" as const,
              text: response.message,
            },
          ],
          isError: true,
        };
      }

      const serializedStories = result.value.map((story) => ({
        id: story.id,
        storyNumber: story.storyNumber,
        title: story.title,
        description: story.description,
        status: story.status,
        isIcebox: story.isIcebox,
        storyPoint: story.storyPoint,
        type: story.type,
        labels: story.labels,
        iterationId: story.iterationId,
      }));

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ stories: serializedStories }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "create_story",
    {
      title: "Create Story",
      annotations: writeToolAnnotations,
      description:
        "Create a story in a tatsumaki project. Returns the created story id, storyNumber, title, status, storyPoint, and type.",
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
        isIcebox: z
          .boolean()
          .optional()
          .describe("Whether the story should start in Icebox."),
      }),
    },
    async ({ projectId, title, type, description, labelIds, isIcebox }) => {
      const projectRepository = new D1ProjectRepository(db);
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
        env,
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
      const activityRepository = new D1StoryActivityRepository(db);
      const notificationRepository = new D1NotificationRepository(db);
      const result = await createStory(
        repository,
        activityRepository,
        {
          projectId,
          title: title ?? "",
          type: type ?? "",
          description,
          status: "Unstarted",
          isIcebox: isIcebox ?? false,
          storyPoint: null,
          allowedStoryPoints,
          labelIds: labelIds ?? [],
          actorUserId: currentUser.id,
          actorName: currentUser.email ?? currentUser.id,
        },
        { notificationRepository },
      );

      if (result.isErr()) {
        const response = toCreateStoryErrorResponse(result.error);
        return {
          content: [
            {
              type: "text" as const,
              text: response.message,
            },
          ],
          isError: true,
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              story: {
                id: result.value.id,
                storyNumber: result.value.storyNumber,
                title: result.value.title,
                status: result.value.status,
                isIcebox: result.value.isIcebox,
                storyPoint: result.value.storyPoint,
                type: result.value.type,
              },
            }),
          },
        ],
      };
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
          isIcebox: z
            .boolean()
            .optional()
            .describe("Whether the story should be in Icebox."),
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
      isIcebox,
    }) => {
      const projectRepository = new D1ProjectRepository(db);
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
        env,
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

      const activityRepository = new D1StoryActivityRepository(db);
      const notificationRepository = new D1NotificationRepository(db);
      const result = await updateStory(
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
          ...(isIcebox !== undefined ? { isIcebox } : {}),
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
        const response = toUpdateStoryErrorResponse(result.error);
        return {
          content: [
            {
              type: "text" as const,
              text: response.message,
            },
          ],
          isError: true,
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              story: {
                id: result.value.id,
                storyNumber: result.value.storyNumber,
                title: result.value.title,
                description: result.value.description,
                status: result.value.status,
                isIcebox: result.value.isIcebox,
                storyPoint: result.value.storyPoint,
                type: result.value.type,
                labels: result.value.labels,
              },
            }),
          },
        ],
      };
    },
  );

  server.registerTool(
    "update_story_status",
    {
      title: "Update Story Status",
      annotations: writeToolAnnotations,
      description:
        "Update a story status in a tatsumaki project. Identify the story by storyId or storyNumber. Returns the updated story id, storyNumber, title, status, storyPoint, and type.",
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

      const activityRepository = new D1StoryActivityRepository(db);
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
              text: response.message,
            },
          ],
          isError: true,
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({
              story: {
                id: result.value.id,
                storyNumber: result.value.storyNumber,
                title: result.value.title,
                status: result.value.status,
                isIcebox: result.value.isIcebox,
                storyPoint: result.value.storyPoint,
                type: result.value.type,
              },
            }),
          },
        ],
      };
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

      const repository = new D1StoryCommentRepository(db);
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
          result.error === STORY_COMMENT_NOT_FOUND_ERROR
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

  registerEpicTools(server, { db, env, currentUser });

  return server;
}

export async function handleMcpRequest(
  request: Request,
  env: Env["Bindings"],
  currentUser: CurrentUser,
): Promise<Response> {
  const server = createMcpServer({ db: env.DB, env, currentUser });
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
  return handleMcpRequest(c.req.raw, c.env, c.get("currentUser"));
});
