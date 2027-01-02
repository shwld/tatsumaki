import type { McpServer } from "@modelcontextprotocol/server";
import type { Result } from "neverthrow";
import { z } from "zod";
import {
  changeStoryDecision,
  DEFAULT_DECISION_LIMIT,
  type DecisionError,
  getStoryDecision,
  listStoryDecisions,
  MAX_DECISION_LIMIT,
  requestStoryDecision,
} from "../../../application/usecases/manage-story-decisions";
import type { DecisionAnnouncement } from "../../../application/usecases/push-decision-announcement";
import {
  DECISION_LIMITS,
  DECISION_STATUSES,
  type StoryDecision,
} from "../../../domain/entities/story-decision";
import type { ActorOrigin } from "../../../domain/entities/story-timeline";
import { D1ProjectRepository } from "../../../infrastructure/db/repositories/d1-project-repository";
import { D1StoryDecisionRepository } from "../../../infrastructure/db/repositories/d1-story-decision-repository";
import { D1StoryRepository } from "../../../infrastructure/db/repositories/d1-story-repository";
import type { ProjectWriteGuardBindings } from "../../../infrastructure/entitlements/project-write-guard";
import type { CurrentUser } from "../../middleware/access-auth";
import { requireProjectAccess } from "./project-access";
import {
  mcpStoryReferenceSchemaFields,
  refineMcpStoryReference,
  resolveMcpStoryId,
} from "./story-reference";
import {
  readOnlyToolAnnotations,
  writeToolAnnotations,
} from "./tool-annotations";
import { toolFailure, toolJson, type ToolResult } from "./tool-result";

export const DECISION_INSTRUCTIONS = `Decisions ask a person to choose something about a story; they answer in the web app.
- Start of work: call list_decisions with status "answered" first (while hasMore is true, call again with after). The list covers the whole project. Handle only the decisions on stories within the work you were entrusted with (all of them if that is the whole project), and leave the others unacknowledged: acknowledging one hides it from the agent waiting for it. Skip this when you were only asked to read. For each one that is yours, read it with get_decision, call acknowledge_decision with the answer.revision you read, record a summary of the answer with create_story_comment, and go back to that story.
- Requesting: whenever work on a story waits for a person's answer, permission or action (such as setting a key or checking on a real device), register it with request_decision, also when you ask them in a chat or on a card. Do not register what you can look up, small, reversible choices (make them yourself and note them on the story), or a conversation where the answer comes at once and work does not stop. Never request one while the same story has an open decision; put several things to confirm into one decision. Do not request one for acceptance: a Delivered story already shows that it waits. Put the question in one sentence, the background in context, and the choices in components.
- What to write: everyone in the project can read decisions and story comments, and the question is also sent as a notification. Write only what they may read: never secrets, credentials or private answers; record a short result such as "the key is set" instead. An answer recorded in the project does not by itself permit what your own approval rules would not.
- Answered in chat: if the person answers in the chat or on a card first, stop the scheduled checks and call get_decision before you close it. If it is open, call cancel_decision and record the answer with create_story_comment; if the cancel result shows a different answer that arrived in between, ask the person which holds before you continue. If it is already answered, do not cancel it: when the two answers agree, call acknowledge_decision and continue; when they differ, ask the person which holds. If it is already acknowledged, another run has received it, so do not do the work twice.
- After requesting: stop that story, show that it is waiting with a comment or its status, and move on to other work.
- Checking for the answer: if you can resume yourself later, check with get_decision 5, 10, 30 and 60 minutes, then 2, 6 and 12 hours after requesting. Schedule the next check and end your turn instead of staying running to wait. When it is answered, call acknowledge_decision, record a comment, continue the story and cancel the remaining checks. If it was cancelled, stop there. If there is still no answer at 12 hours, stop checking; list_decisions picks up a later answer the next time you start working. If you cannot resume yourself, collect the answer the next time you start working.
- Withdrawing: when an answer is no longer needed, call cancel_decision instead of leaving it open.`;

const projectIdField = z.string().min(1).describe("The project ID");
const numberField = z
  .number()
  .int()
  .positive()
  .describe("The decision number within the project");
const idField = z
  .string()
  .describe('1-64 letters, digits, "_" or "-"; unique among its siblings');

const componentSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("choice"),
    id: idField,
    label: z.string(),
    multiple: z.boolean().optional(),
    required: z.boolean().optional(),
    allowOther: z.boolean().optional().describe("Also offer a free-text entry"),
    options: z
      .array(
        z.object({
          id: idField,
          label: z.string(),
          description: z.string().optional(),
          recommended: z.boolean().optional(),
        }),
      )
      .describe(`1-${DECISION_LIMITS.options} options`),
  }),
  z.object({
    type: z.literal("text"),
    id: idField,
    label: z.string(),
    required: z.boolean().optional(),
    multiline: z.boolean().optional(),
    maxLength: z.number().int().optional(),
  }),
]);

const failure = (error: DecisionError) => toolFailure(error.message);
const respond = (result: Result<StoryDecision, DecisionError>): ToolResult =>
  result.isErr() ? failure(result.error) : toolJson({ decision: result.value });

export function registerDecisionTools(
  server: McpServer,
  {
    db,
    env,
    currentUser,
    actor,
    announce,
  }: {
    db: D1Database;
    env: ProjectWriteGuardBindings;
    currentUser: CurrentUser;
    actor: ActorOrigin;
    announce: (announcement: DecisionAnnouncement) => void;
  },
) {
  const projects = new D1ProjectRepository(db);
  const decisions = new D1StoryDecisionRepository(db, actor);
  const stories = new D1StoryRepository(db);
  const decisionActor = {
    userId: currentUser.id,
    name: currentUser.email ?? currentUser.id,
  };

  /** Writes need the story-write role and a writable project. */
  async function withWriter(
    projectId: string,
    run: () => Promise<ToolResult>,
  ): Promise<ToolResult> {
    const access = await requireProjectAccess(
      projects,
      projectId,
      currentUser.id,
      env,
    );
    if (!access.ok) return access.response;
    if (access.member.role === "viewer") {
      return toolFailure("Viewers cannot change decisions");
    }
    return run();
  }

  server.registerTool(
    "request_decision",
    {
      title: "Request Decision",
      annotations: writeToolAnnotations,
      description: `Ask a person for an answer, a permission or an action that work on a story waits for, as a form they answer in the web app. Use it whenever the work waits on them, also when you ask them in a chat or on a card; do not use it for what you can look up, for small choices that can be undone, when the answer comes at once and work does not stop, or for acceptance. Check list_decisions status "open" first and do not ask if the story already has an open decision. After asking, stop that story, and check for the answer as the server instructions say, or collect it on a later run with list_decisions status "answered". Up to ${DECISION_LIMITS.components} components. All text is plain except context (Markdown).`,
      inputSchema: z
        .object({
          projectId: projectIdField,
          ...mcpStoryReferenceSchemaFields,
          question: z.string().min(1).describe("The question in one sentence"),
          context: z
            .string()
            .optional()
            .describe("What the person needs to know to answer (Markdown)"),
          components: z.array(componentSchema).describe("The form"),
        })
        .superRefine(refineMcpStoryReference),
    },
    async ({ projectId, storyId, storyNumber, ...request }) =>
      withWriter(projectId, async () => {
        const resolved = await resolveMcpStoryId(
          stories,
          projectId,
          storyId,
          storyNumber,
        );
        if (!resolved.ok) return toolFailure(resolved.message);
        return respond(
          await requestStoryDecision(
            { decisions, stories, projects, announce },
            {
              projectId,
              storyId: resolved.storyId,
              question: request.question,
              context: request.context,
              components: request.components,
              actor: decisionActor,
            },
          ),
        );
      }),
  );

  server.registerTool(
    "list_decisions",
    {
      title: "List Decisions",
      annotations: readOnlyToolAnnotations,
      description:
        'List the decisions asked in a project, oldest first. status "answered" gives the answers no agent has received yet; check it first every time you start working, and take only the decisions of the work you were entrusted with. While hasMore is true, call again with after set to the last number.',
      inputSchema: z.object({
        projectId: projectIdField,
        status: z.enum(DECISION_STATUSES).optional(),
        after: numberField.optional(),
        limit: z
          .number()
          .int()
          .positive()
          .optional()
          .describe(
            `Default ${DEFAULT_DECISION_LIMIT}, at most ${MAX_DECISION_LIMIT}`,
          ),
      }),
    },
    async ({ projectId, status, after, limit }) => {
      const access = await requireProjectAccess(
        projects,
        projectId,
        currentUser.id,
      );
      if (!access.ok) return access.response;
      const result = await listStoryDecisions(decisions, {
        projectId,
        status,
        after,
        limit,
      });
      return result.isErr() ? failure(result.error) : toolJson(result.value);
    },
  );

  server.registerTool(
    "get_decision",
    {
      title: "Get Decision",
      annotations: readOnlyToolAnnotations,
      description: "Get one decision with its form and answer.",
      inputSchema: z.object({
        projectId: projectIdField,
        number: numberField,
      }),
    },
    async ({ projectId, number }) => {
      const access = await requireProjectAccess(
        projects,
        projectId,
        currentUser.id,
      );
      if (!access.ok) return access.response;
      return respond(await getStoryDecision(decisions, { projectId, number }));
    },
  );

  for (const [name, title, change, description] of [
    [
      "acknowledge_decision",
      "Acknowledge Decision",
      "acknowledge",
      "Mark an answered decision as received, after you have read the answer. Pass the answer.revision you read; without it a replaced answer is refused. Then record a summary of the answer with create_story_comment.",
    ],
    [
      "cancel_decision",
      "Cancel Decision",
      "cancel",
      "Withdraw a decision that no longer needs an answer. Do not leave such a decision open, including one the person already answered in a chat.",
    ],
  ] as const) {
    server.registerTool(
      name,
      {
        title,
        annotations: writeToolAnnotations,
        description,
        inputSchema: z.object({
          projectId: projectIdField,
          number: numberField,
          ...(change === "acknowledge"
            ? { revision: numberField.optional() }
            : {}),
        }),
      },
      async ({ projectId, number, revision }) =>
        withWriter(projectId, async () =>
          respond(
            await changeStoryDecision(decisions, {
              projectId,
              number,
              change,
              revision,
              actor: decisionActor,
            }),
          ),
        ),
    );
  }
}
