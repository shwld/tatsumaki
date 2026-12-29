import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { changeStoryBlockerByReference } from "../../../application/usecases/change-story-blocker";
import { unassignStoryIterationByNumber } from "../../../application/usecases/unassign-story-iteration";
import { D1IterationRepository } from "../../../infrastructure/db/repositories/d1-iteration-repository";
import { D1ProjectRepository } from "../../../infrastructure/db/repositories/d1-project-repository";
import { D1StoryRepository } from "../../../infrastructure/db/repositories/d1-story-repository";
import type { ProjectWriteGuardBindings } from "../../../infrastructure/entitlements/project-write-guard";
import type { CurrentUser } from "../../middleware/access-auth";
import { withStoryUrl } from "../../lib/story-url";
import {
  toChangeStoryBlockerErrorResponse,
  toUnassignStoryIterationErrorResponse,
} from "../stories/error-responses";
import { requireProjectAccess } from "./project-access";
import {
  mcpStoryReferenceSchemaFields,
  refineMcpStoryReference,
  resolveMcpStoryId,
} from "./story-reference";
import { writeToolAnnotations } from "./tool-annotations";
import { toolFailure, toolJson } from "./tool-result";

const blockerInputSchema = z
  .object({
    projectId: z.string().min(1).describe("The project ID"),
    ...mcpStoryReferenceSchemaFields,
    relation: z
      .enum(["blockedBy", "blocks"])
      .describe(
        "blockedBy: the target story blocks this story. blocks: this story blocks the target story.",
      ),
    targetStoryId: z
      .string()
      .min(1)
      .optional()
      .describe(
        "The other story's ID. Provide exactly one of targetStoryId or targetStoryNumber.",
      ),
    targetStoryNumber: z
      .union([z.number().int().positive(), z.string().min(1)])
      .optional()
      .describe(
        "The other story's number. Provide exactly one of targetStoryId or targetStoryNumber.",
      ),
  })
  .superRefine(refineMcpStoryReference);

export function registerStoryRelationTools(
  server: McpServer,
  {
    db,
    env,
    currentUser,
    origin,
  }: {
    db: D1Database;
    env: ProjectWriteGuardBindings;
    currentUser: CurrentUser;
    /** Origin of the web app, for the URLs that open a story. */
    origin: string;
  },
) {
  const projectRepository = new D1ProjectRepository(db);
  const storyRepository = new D1StoryRepository(db);

  for (const action of ["add", "remove"] as const) {
    server.registerTool(
      action === "add" ? "block_story" : "unblock_story",
      {
        title: action === "add" ? "Block Story" : "Unblock Story",
        annotations: writeToolAnnotations,
        description:
          action === "add"
            ? "Register that one story blocks another. `changed` is false when it was already registered."
            : "Remove a blocker between two stories. `changed` is false when it was not registered.",
        inputSchema: blockerInputSchema,
      },
      async (args) => {
        const access = await requireProjectAccess(
          projectRepository,
          args.projectId,
          currentUser.id,
          env,
          "Viewers cannot change stories",
        );
        if (!access.ok) return access.response;
        const story = await resolveMcpStoryId(
          storyRepository,
          args.projectId,
          args.storyId,
          args.storyNumber,
        );
        if (!story.ok) return toolFailure(story.message);
        const target = await resolveMcpStoryId(
          storyRepository,
          args.projectId,
          args.targetStoryId,
          args.targetStoryNumber,
          {
            id: "targetStoryId",
            number: "targetStoryNumber",
          },
        );
        if (!target.ok) return toolFailure(target.message);
        const result = await changeStoryBlockerByReference(storyRepository, {
          projectId: args.projectId,
          action,
          relation: args.relation,
          story: { storyId: story.storyId },
          target: { storyId: target.storyId },
        });
        if (result.isErr()) {
          return toolFailure(
            toChangeStoryBlockerErrorResponse(result.error).message,
          );
        }
        return toolJson({
          ...result.value,
          story: withStoryUrl(origin, result.value.story),
          relatedStory: withStoryUrl(origin, result.value.relatedStory),
        });
      },
    );
  }

  server.registerTool(
    "unassign_story_iteration",
    {
      title: "Remove Story From Iteration",
      annotations: writeToolAnnotations,
      description:
        "Remove an Unstarted story from its iteration so it returns to the Backlog. Status, position and points are unchanged. `changed` is false when it had no iteration. Viewers cannot use this.",
      inputSchema: z
        .object({
          projectId: z.string().min(1).describe("The project ID"),
          ...mcpStoryReferenceSchemaFields,
        })
        .superRefine(refineMcpStoryReference),
    },
    async ({ projectId, storyId, storyNumber }) => {
      const access = await requireProjectAccess(
        projectRepository,
        projectId,
        currentUser.id,
        env,
      );
      if (!access.ok) return access.response;
      if (access.member.role === "viewer") {
        return toolFailure("Viewers cannot change story iterations");
      }
      const resolved = await resolveMcpStoryId(
        storyRepository,
        projectId,
        storyId,
        storyNumber,
      );
      if (!resolved.ok) return toolFailure(resolved.message);
      const story = await storyRepository.findById(projectId, resolved.storyId);
      if (story.isErr()) {
        return toolFailure("Failed to unassign story iteration");
      }
      if (!story.value) return toolFailure("Story not found");
      const result = await unassignStoryIterationByNumber(
        storyRepository,
        new D1IterationRepository(db),
        { projectId, storyNumber: story.value.storyNumber },
      );
      if (result.isErr()) {
        return toolFailure(
          toUnassignStoryIterationErrorResponse(result.error).message,
        );
      }
      return toolJson({
        ...result.value,
        story: withStoryUrl(origin, result.value.story),
      });
    },
  );
}
