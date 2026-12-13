import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { StoryPlacement } from "../../../application/usecases/move-story-to-position";
import type { StoryMapCommand } from "../../../application/usecases/story-map-commands";
import {
  STORY_MAP_NOTE_MAX,
  STORY_MAP_STORY_DESCRIPTION_MAX,
  STORY_MAP_TITLE_MAX,
} from "../../../shared/story-map-limits";
import {
  mapIdField,
  projectIdField,
  type SendStoryMapCommand,
} from "./story-map-tools";
import { mcpStoryPlacementSchema } from "./story-placement";
import { writeToolAnnotations } from "./tool-annotations";

const elementId = (element: string) =>
  z.string().min(1).describe(`The ${element} ID (see get_story_map)`);
const afterId = (element: string) =>
  z
    .string()
    .min(1)
    .nullable()
    .optional()
    .describe(
      `The ${element} to place this after. Omit or null to place it at the start.`,
    );
const title = z
  .string()
  .describe(`The title (1-${STORY_MAP_TITLE_MAX} characters)`);
const note = z
  .string()
  .describe(`The card note (up to ${STORY_MAP_NOTE_MAX} characters)`);
const storyId = z.string().min(1).describe("The story ID (not the number)");

const activityId = elementId("activity");
const taskId = elementId("task");
const sliceId = elementId("slice");
const cardId = elementId("card");

export function registerStoryMapElementTools(
  server: McpServer,
  sendCommand: SendStoryMapCommand,
) {
  function register<Shape extends z.ZodRawShape>(
    name: string,
    toolTitle: string,
    description: string,
    shape: Shape,
    toCommand: (args: z.output<z.ZodObject<Shape>>) => StoryMapCommand,
    check?: {
      isValid: (args: Record<string, unknown>) => boolean;
      message: string;
    },
  ) {
    const object = z.object({
      projectId: projectIdField,
      mapId: mapIdField,
      ...shape,
    });
    server.registerTool(
      name,
      {
        title: toolTitle,
        annotations: writeToolAnnotations,
        description,
        inputSchema: check
          ? object.refine(check.isValid, { message: check.message })
          : object,
      },
      (input: unknown) => {
        const args = input as z.output<z.ZodObject<Shape>> & {
          projectId: string;
          mapId: string;
        };
        return sendCommand(args.projectId, args.mapId, toCommand(args));
      },
    );
  }

  register(
    "add_story_map_activity",
    "Add Story Map Activity",
    "Add an activity (a column of the top row). result.id is the new activity.",
    { title, afterActivityId: afterId("activity") },
    (args) => ({
      type: "addActivity",
      title: args.title,
      afterActivityId: args.afterActivityId ?? null,
    }),
  );
  register(
    "rename_story_map_activity",
    "Rename Story Map Activity",
    "Change the title of an activity.",
    { activityId, title },
    (args) => ({
      type: "renameActivity",
      activityId: args.activityId,
      title: args.title,
    }),
  );
  register(
    "move_story_map_activity",
    "Move Story Map Activity",
    "Move an activity to another position.",
    { activityId, afterActivityId: afterId("activity") },
    (args) => ({
      type: "moveActivity",
      activityId: args.activityId,
      afterActivityId: args.afterActivityId ?? null,
    }),
  );
  register(
    "delete_story_map_activity",
    "Delete Story Map Activity",
    "Delete an activity together with its tasks and cards.",
    { activityId },
    (args) => ({ type: "deleteActivity", activityId: args.activityId }),
  );

  register(
    "add_story_map_task",
    "Add Story Map Task",
    "Add a task under an activity. result.id is the new task.",
    { activityId, title, afterTaskId: afterId("task") },
    (args) => ({
      type: "addTask",
      activityId: args.activityId,
      title: args.title,
      afterTaskId: args.afterTaskId ?? null,
    }),
  );
  register(
    "rename_story_map_task",
    "Rename Story Map Task",
    "Change the title of a task.",
    { taskId, title },
    (args) => ({ type: "renameTask", taskId: args.taskId, title: args.title }),
  );
  register(
    "move_story_map_task",
    "Move Story Map Task",
    "Move a task to another position or another activity. activityId is the destination, also when it does not change.",
    { taskId, activityId, afterTaskId: afterId("task") },
    (args) => ({
      type: "moveTask",
      taskId: args.taskId,
      activityId: args.activityId,
      afterTaskId: args.afterTaskId ?? null,
    }),
  );
  register(
    "delete_story_map_task",
    "Delete Story Map Task",
    "Delete a task together with its cards.",
    { taskId },
    (args) => ({ type: "deleteTask", taskId: args.taskId }),
  );

  register(
    "add_story_map_slice",
    "Add Story Map Slice",
    "Add a slice (a release row). result.id is the new slice.",
    { title, afterSliceId: afterId("slice") },
    (args) => ({
      type: "addSlice",
      title: args.title,
      afterSliceId: args.afterSliceId ?? null,
    }),
  );
  register(
    "rename_story_map_slice",
    "Rename Story Map Slice",
    "Change the title of a slice.",
    { sliceId, title },
    (args) => ({
      type: "renameSlice",
      sliceId: args.sliceId,
      title: args.title,
    }),
  );
  register(
    "move_story_map_slice",
    "Move Story Map Slice",
    "Move a slice to another position.",
    { sliceId, afterSliceId: afterId("slice") },
    (args) => ({
      type: "moveSlice",
      sliceId: args.sliceId,
      afterSliceId: args.afterSliceId ?? null,
    }),
  );
  register(
    "delete_story_map_slice",
    "Delete Story Map Slice",
    "Delete a slice. Its cards move to the unplanned row.",
    { sliceId },
    (args) => ({ type: "deleteSlice", sliceId: args.sliceId }),
  );

  register(
    "add_story_map_card",
    "Add Story Map Card",
    "Add a card under a task. A card needs ideaTitle or storyId. result.id is the new card.",
    {
      taskId,
      sliceId: sliceId
        .nullable()
        .optional()
        .describe("The slice. Omit or null for the unplanned row."),
      afterCardId: afterId("card"),
      ideaTitle: title.optional(),
      note: note.optional(),
      storyId: storyId.optional().describe("Story ID (not the number) to link"),
    },
    (args) => ({
      type: "addCard",
      taskId: args.taskId,
      sliceId: args.sliceId ?? null,
      afterCardId: args.afterCardId ?? null,
      ideaTitle: args.ideaTitle,
      note: args.note,
      storyId: args.storyId,
    }),
  );
  register(
    "update_story_map_card",
    "Update Story Map Card",
    "Change the idea title or the note of a card. Only the given fields change.",
    {
      cardId,
      ideaTitle: title
        .nullable()
        .optional()
        .describe("The idea title; null clears it."),
      note: note.optional(),
    },
    (args) => ({
      type: "updateCard",
      cardId: args.cardId,
      ideaTitle: args.ideaTitle,
      note: args.note,
    }),
    {
      isValid: (args) =>
        args.ideaTitle !== undefined || args.note !== undefined,
      message: "Pass ideaTitle or note.",
    },
  );
  register(
    "move_story_map_card",
    "Move Story Map Card",
    "Move a card to another task, slice or position. taskId and sliceId are the destination, also when they do not change.",
    {
      cardId,
      taskId,
      sliceId: sliceId
        .nullable()
        .describe("The destination slice; null for the unplanned row."),
      afterCardId: afterId("card"),
    },
    (args) => ({
      type: "moveCard",
      cardId: args.cardId,
      taskId: args.taskId,
      sliceId: args.sliceId,
      afterCardId: args.afterCardId ?? null,
    }),
  );
  register(
    "set_story_map_card_story",
    "Set Story Map Card Story",
    "Link a card to a story, or unlink it with storyId null.",
    { cardId, storyId: storyId.nullable() },
    (args) => ({
      type: "setCardStory",
      cardId: args.cardId,
      storyId: args.storyId,
    }),
  );
  register(
    "create_story_from_story_map_card",
    "Create Story From Story Map Card",
    "Create a story from a card and link them. Without placement the story goes first among the stories outside the Icebox.",
    {
      cardId,
      title: z.string().describe("The story title"),
      description: z
        .string()
        .optional()
        .describe(
          `The story description (up to ${STORY_MAP_STORY_DESCRIPTION_MAX} characters)`,
        ),
      storyType: z
        .enum(["feature", "bug", "chore"])
        .optional()
        .describe("Default: feature"),
      isIcebox: z.boolean().optional().describe("Create it in the Icebox"),
      placement: mcpStoryPlacementSchema.optional(),
    },
    (args) => ({
      type: "createStoryFromCard",
      cardId: args.cardId,
      title: args.title,
      description: args.description ?? "",
      storyType: args.storyType ?? "feature",
      isIcebox: args.isIcebox ?? false,
      // The Durable Object rejects a relativeToStoryNumber that does not match
      // the position.
      ...(args.placement
        ? { placement: args.placement as StoryPlacement }
        : {}),
    }),
    {
      isValid: (args) => !(args.isIcebox === true && args.placement),
      message: "Do not pass placement with isIcebox.",
    },
  );
  register(
    "delete_story_map_card",
    "Delete Story Map Card",
    "Delete a card. A linked story is kept.",
    { cardId },
    (args) => ({ type: "deleteCard", cardId: args.cardId }),
  );
}
