import type { ActorOrigin } from "../../../domain/entities/story-timeline";
import type { McpServer } from "@modelcontextprotocol/server";
import { ulid } from "ulid";
import { z } from "zod";
import {
  createStoryMap,
  getStoryMap,
  listStoryMaps,
  type ManageStoryMapError,
  type StoryMapDependencies,
} from "../../../application/usecases/manage-story-maps";
import type {
  StoryMapCommand,
  StoryMapCommandRejection,
} from "../../../application/usecases/story-map-commands";
import { D1ProjectRepository } from "../../../infrastructure/db/repositories/d1-project-repository";
import { D1StoryMapRepository } from "../../../infrastructure/db/repositories/d1-story-map-repository";
import type { Env } from "../../../index";
import {
  STORY_MAP_GOAL_MAX,
  STORY_MAP_TITLE_MAX,
} from "../../../shared/story-map-limits";
import type { CurrentUser } from "../../middleware/access-auth";
import { withCreatedStoryUrl } from "../../lib/story-url";
import { toStoryMapErrorResponse } from "../story-maps/error-responses";
import { forwardStoryMapCommand } from "../story-maps/forward-command";
import { requireProjectAccess } from "./project-access";
import { registerStoryMapElementTools } from "./story-map-element-tools";
import {
  readOnlyToolAnnotations,
  writeToolAnnotations,
} from "./tool-annotations";
import { toolFailure, toolJson, type ToolResult } from "./tool-result";

export const projectIdField = z.string().min(1).describe("The project ID");
export const mapIdField = z
  .string()
  .min(1)
  .describe("The story map ID (see list_story_maps)");
const titleField = z
  .string()
  .describe(`The title (1-${STORY_MAP_TITLE_MAX} characters)`);
const achievementGoalField = z
  .string()
  .describe(`What the map aims for (up to ${STORY_MAP_GOAL_MAX} characters)`);

const commandFailureMessages: Record<
  StoryMapCommandRejection | "rate_limited",
  string
> = {
  invalid: "Invalid story map input",
  forbidden: "You cannot change this story map",
  not_found: "Story map not found",
  target_gone: "The element no longer exists. Read the map again.",
  archived: "The story map is archived. Restore it with restore_story_map.",
  story_unavailable: "The story cannot be linked to this card",
  limit: "The story map is full",
  suspended: "This project is suspended and read-only.",
  entitlement_unavailable:
    "The project usage state is unavailable. Try again later.",
  rate_limited: "Too many changes. Try again shortly.",
  internal: "Failed to change the story map",
};

export type SendStoryMapCommand = (
  projectId: string,
  mapId: string,
  command: StoryMapCommand,
) => Promise<ToolResult>;

function storyMapFailure(error: ManageStoryMapError): ToolResult {
  const { body } = toStoryMapErrorResponse(error);
  return toolFailure(
    "code" in body ? `${body.code}: ${body.error}` : body.error,
  );
}

export function registerStoryMapTools(
  server: McpServer,
  {
    db,
    env,
    currentUser,
    origin,
    actor,
  }: {
    db: D1Database;
    env: Env["Bindings"];
    currentUser: CurrentUser;
    origin: string;
    actor: ActorOrigin;
  },
) {
  const projectRepository = new D1ProjectRepository(db);
  const deps: StoryMapDependencies = {
    storyMapRepository: new D1StoryMapRepository(db),
    projectRepository,
  };

  const sendCommand: SendStoryMapCommand = async (
    projectId,
    mapId,
    command,
  ) => {
    const access = await requireProjectAccess(
      projectRepository,
      projectId,
      currentUser.id,
      env,
    );
    if (!access.ok) return access.response;
    // Keeps unknown IDs from creating a Durable Object.
    const found = await getStoryMap(deps, {
      projectId,
      mapId,
      userId: currentUser.id,
    });
    if (found.isErr()) return storyMapFailure(found.error);
    const response = await forwardStoryMapCommand(
      env.STORY_MAP_DO,
      {
        projectId,
        mapId,
        userId: currentUser.id,
        role: access.member.role,
        origin: actor,
      },
      JSON.stringify({ opId: ulid(), command }),
    );
    if (!response.ok) {
      const { code } = (await response.json()) as {
        code: keyof typeof commandFailureMessages;
      };
      return toolFailure(`${code}: ${commandFailureMessages[code]}`);
    }
    const { seq, result } = (await response.json()) as {
      seq: number;
      result: unknown;
    };
    return toolJson({
      seq,
      result: withCreatedStoryUrl(origin, projectId, result),
    });
  };

  server.registerTool(
    "list_story_maps",
    {
      title: "List Story Maps",
      annotations: readOnlyToolAnnotations,
      description: "List the story maps of a project.",
      inputSchema: z.object({
        projectId: projectIdField,
        includeArchived: z
          .boolean()
          .optional()
          .describe("Also list archived maps"),
      }),
    },
    async ({ projectId, includeArchived }) => {
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
      );
      if (!access.ok) return access.response;
      const result = await listStoryMaps(deps, {
        projectId,
        userId: currentUser.id,
        includeArchived: includeArchived ?? false,
      });
      if (result.isErr()) return storyMapFailure(result.error);
      return toolJson({ storyMaps: result.value });
    },
  );

  server.registerTool(
    "get_story_map",
    {
      title: "Get Story Map",
      annotations: readOnlyToolAnnotations,
      description:
        "Get the whole structure of a story map: the map, its activities, tasks, slices and cards with their IDs and positions.",
      inputSchema: z.object({ projectId: projectIdField, mapId: mapIdField }),
    },
    async ({ projectId, mapId }) => {
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
      );
      if (!access.ok) return access.response;
      const result = await getStoryMap(deps, {
        projectId,
        mapId,
        userId: currentUser.id,
      });
      if (result.isErr()) return storyMapFailure(result.error);
      return toolJson({ structure: result.value });
    },
  );

  server.registerTool(
    "create_story_map",
    {
      title: "Create Story Map",
      annotations: writeToolAnnotations,
      description: "Create a story map. Viewers cannot create story maps.",
      inputSchema: z.object({
        projectId: projectIdField,
        title: titleField,
        achievementGoal: achievementGoalField.optional(),
      }),
    },
    async ({ projectId, title, achievementGoal }) => {
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
        env,
      );
      if (!access.ok) return access.response;
      const result = await createStoryMap(deps, {
        projectId,
        userId: currentUser.id,
        title,
        achievementGoal,
      });
      if (result.isErr()) return storyMapFailure(result.error);
      return toolJson({ storyMap: result.value });
    },
  );

  server.registerTool(
    "update_story_map",
    {
      title: "Update Story Map",
      annotations: writeToolAnnotations,
      description:
        "Change the title or the achievement goal of a story map. Only the given fields change.",
      inputSchema: z
        .object({
          projectId: projectIdField,
          mapId: mapIdField,
          title: titleField.optional(),
          achievementGoal: achievementGoalField.optional(),
        })
        .refine(
          ({ title, achievementGoal }) =>
            title !== undefined || achievementGoal !== undefined,
          { message: "Pass title or achievementGoal." },
        ),
    },
    ({ projectId, mapId, title, achievementGoal }) =>
      sendCommand(projectId, mapId, {
        type: "updateMap",
        ...(title !== undefined ? { title } : {}),
        ...(achievementGoal !== undefined ? { achievementGoal } : {}),
      }),
  );

  for (const archived of [true, false]) {
    server.registerTool(
      archived ? "archive_story_map" : "restore_story_map",
      {
        title: archived ? "Archive Story Map" : "Restore Story Map",
        annotations: writeToolAnnotations,
        description: archived
          ? "Archive a story map. Archived maps reject edits until restored."
          : "Restore an archived story map.",
        inputSchema: z.object({ projectId: projectIdField, mapId: mapIdField }),
      },
      ({ projectId, mapId }) =>
        sendCommand(projectId, mapId, { type: "updateMap", archived }),
    );
  }

  registerStoryMapElementTools(server, sendCommand);
}
