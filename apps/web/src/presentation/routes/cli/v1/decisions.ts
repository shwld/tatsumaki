import { type Context, Hono } from "hono";
import {
  changeStoryDecision,
  type DecisionError,
  getStoryDecision,
  listStoryDecisions,
  requestStoryDecision,
} from "../../../../application/usecases/manage-story-decisions";
import { D1ProjectRepository } from "../../../../infrastructure/db/repositories/d1-project-repository";
import { D1StoryDecisionRepository } from "../../../../infrastructure/db/repositories/d1-story-decision-repository";
import { D1StoryRepository } from "../../../../infrastructure/db/repositories/d1-story-repository";
import type { Env } from "../../../../index";
import { resolveActorName } from "../../../lib/actor-name";
import { actorOriginOf } from "../../../middleware/actor-origin";
import { decisionAnnouncer } from "../../../web-push";
import { requireProjectMembership } from "../../project-membership";
import { parseJsonBody, resolveStoryIdByNumber } from "./story-handlers";

export const cliV1DecisionsRoute = new Hono<Env>();

const ERROR_STATUS = {
  invalid: 400,
  story_not_found: 404,
  story_archived: 409,
  decision_not_found: 404,
  conflict: 409,
  internal: 500,
} as const;

function failure(c: Context<Env>, error: DecisionError) {
  return c.json({ error: error.message }, ERROR_STATUS[error.code]);
}

const repositoryOf = (c: Context<Env>) =>
  new D1StoryDecisionRepository(c.env.DB, actorOriginOf(c));

/** `null` for anything that is not a positive integer. */
function toNumber(raw: string): number | null {
  return /^[1-9]\d{0,9}$/.test(raw) ? Number(raw) : null;
}

async function requireWriter(c: Context<Env>, projectId: string) {
  const membership = await requireProjectMembership(c, projectId);
  if (!membership.ok) return membership;
  if (membership.member.role === "viewer") {
    return {
      ok: false as const,
      response: c.json({ error: "Viewers cannot change decisions" }, 403),
    };
  }
  return membership;
}

cliV1DecisionsRoute.post(
  "/:projectId/stories/:storyNumber/decisions",
  async (c) => {
    const projectId = c.req.param("projectId");
    const membership = await requireWriter(c, projectId);
    if (!membership.ok) return membership.response;
    const payload = await parseJsonBody(c);
    if (typeof payload !== "object" || payload === null) {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    const stories = new D1StoryRepository(c.env.DB);
    const storyId = await resolveStoryIdByNumber(
      stories,
      projectId,
      c.req.param("storyNumber"),
    );
    if (!storyId) return c.json({ error: "Story not found" }, 404);

    const result = await requestStoryDecision(
      {
        decisions: repositoryOf(c),
        stories,
        projects: new D1ProjectRepository(c.env.DB),
        announce: decisionAnnouncer(c.env, new URL(c.req.url).origin, (work) =>
          c.executionCtx.waitUntil(work),
        ),
      },
      {
        projectId,
        storyId,
        question: payload.question,
        context: payload.context,
        components: payload.components,
        actor: {
          userId: membership.member.userId,
          name: resolveActorName(c),
        },
      },
    );
    if (result.isErr()) return failure(c, result.error);
    return c.json({ decision: result.value }, 201);
  },
);

cliV1DecisionsRoute.get("/:projectId/decisions", async (c) => {
  const projectId = c.req.param("projectId");
  const membership = await requireProjectMembership(c, projectId);
  if (!membership.ok) return membership.response;
  const after = c.req.query("after");
  const limit = c.req.query("limit");
  const result = await listStoryDecisions(repositoryOf(c), {
    projectId,
    status: c.req.query("status"),
    after: after === undefined ? undefined : Number(after),
    limit: limit === undefined ? undefined : Number(limit),
  });
  if (result.isErr()) return failure(c, result.error);
  return c.json(result.value);
});

cliV1DecisionsRoute.get("/:projectId/decisions/:number", async (c) => {
  const projectId = c.req.param("projectId");
  const membership = await requireProjectMembership(c, projectId);
  if (!membership.ok) return membership.response;
  const number = toNumber(c.req.param("number"));
  if (number === null) return c.json({ error: "Decision not found" }, 404);
  const result = await getStoryDecision(repositoryOf(c), { projectId, number });
  if (result.isErr()) return failure(c, result.error);
  return c.json({ decision: result.value });
});

for (const [path, change] of [
  ["ack", "acknowledge"],
  ["cancel", "cancel"],
] as const) {
  cliV1DecisionsRoute.post(
    `/:projectId/decisions/:number/${path}`,
    async (c) => {
      const projectId = c.req.param("projectId") ?? "";
      const membership = await requireWriter(c, projectId);
      if (!membership.ok) return membership.response;
      const number = toNumber(c.req.param("number") ?? "");
      if (number === null) return c.json({ error: "Decision not found" }, 404);
      // The body is optional: older clients send none.
      let revision: unknown;
      const text = await c.req.text();
      if (text.trim()) {
        try {
          revision = (JSON.parse(text) as { revision?: unknown } | null)
            ?.revision;
        } catch {
          return c.json({ error: "Invalid JSON body" }, 400);
        }
      }
      const result = await changeStoryDecision(repositoryOf(c), {
        revision,
        projectId,
        number,
        change,
        actor: {
          userId: membership.member.userId,
          name: resolveActorName(c),
        },
      });
      if (result.isErr()) return failure(c, result.error);
      return c.json({ decision: result.value });
    },
  );
}
