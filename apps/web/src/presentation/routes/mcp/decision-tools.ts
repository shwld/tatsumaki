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
- Requesting: if a person is talking with you, ask them directly instead. Use request_decision only when the answer changes the work and deciding it yourself could not be undone or would change what the user is after. Look up what can be looked up; make small, reversible choices yourself and note them on the story. Never request one while the same story has an open decision. Put the question in one sentence, the background in context, and the choices in components.
- After requesting: stop that story, show that it is waiting with a comment or its status, and move on to other work.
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
      description: `Ask a person to decide something about a story, as a form they answer in the web app. Use it only when you cannot continue without their judgment and nobody is there to ask directly; do not use it for what you can look up or for choices that can be undone. Check list_decisions status "open" first and do not ask if the story already has an open decision. After asking, stop that story, and collect the answer on a later run with list_decisions status "answered". Up to ${DECISION_LIMITS.components} components. All text is plain except context (Markdown).`,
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
      "Withdraw a decision that no longer needs an answer. Do not leave such a decision open.",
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
