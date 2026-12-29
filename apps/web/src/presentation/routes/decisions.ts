import { type Context, Hono } from "hono";
import { answerStoryDecision } from "../../application/usecases/answer-story-decision";
import { D1StoryDecisionRepository } from "../../infrastructure/db/repositories/d1-story-decision-repository";
import { D1StoryRepository } from "../../infrastructure/db/repositories/d1-story-repository";
import type { Env } from "../../index";
import { actorOriginOf } from "../middleware/actor-origin";
import { requireProjectMembership } from "./project-membership";
import { parseStoryNumberReference } from "../lib/story-number-reference";

// Answering is for people on the Web only (ADR-0022), so these routes are not
// mounted for MCP, the programmatic API or API keys.
export const decisionsRoute = new Hono<Env>();

const repositoryOf = (c: Context<Env>) =>
  new D1StoryDecisionRepository(c.env.DB, actorOriginOf(c));

decisionsRoute.get(
  "/projects/:projectId/stories/:storyNumber/decisions",
  async (c) => {
    const projectId = c.req.param("projectId");
    const membership = await requireProjectMembership(c, projectId);
    if (!membership.ok) return membership.response;
    const storyNumber = parseStoryNumberReference(c.req.param("storyNumber"));
    if (storyNumber === null) return c.json({ error: "Story not found" }, 404);
    const story = await new D1StoryRepository(c.env.DB).findByStoryNumber(
      projectId,
      storyNumber,
    );
    if (story.isErr()) return c.json({ error: "Failed to resolve story" }, 500);
    if (!story.value) return c.json({ error: "Story not found" }, 404);

    const decisions = await repositoryOf(c).listPending({
      userId: c.get("currentUser").id,
      projectId,
      storyId: story.value.id,
    });
    if (decisions.isErr()) {
      return c.json({ error: "Failed to load the decisions" }, 500);
    }
    return c.json({
      decisions: decisions.value,
      canAnswer: membership.member.role !== "viewer",
    });
  },
);

const ERROR_STATUS = {
  invalid: 400,
  story_not_found: 404,
  story_archived: 409,
  decision_not_found: 404,
  conflict: 409,
  internal: 500,
} as const;

decisionsRoute.post(
  "/projects/:projectId/decisions/:number/answer",
  async (c) => {
    const projectId = c.req.param("projectId");
    const membership = await requireProjectMembership(c, projectId);
    if (!membership.ok) return membership.response;
    if (membership.member.role === "viewer") {
      return c.json({ error: "Viewers cannot answer decisions" }, 403);
    }
    const raw = c.req.param("number");
    if (!/^[1-9]\d{0,9}$/.test(raw)) {
      return c.json({ error: "Decision not found" }, 404);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    const user = c.get("currentUser");
    const result = await answerStoryDecision(
      {
        decisions: repositoryOf(c),
        stories: new D1StoryRepository(c.env.DB),
      },
      {
        projectId,
        number: Number(raw),
        answer: body,
        actor: { userId: user.id, name: user.email ?? user.id },
      },
    );
    if (result.isErr()) {
      return c.json(
        { error: result.error.message },
        ERROR_STATUS[result.error.code],
      );
    }
    return c.json({ decision: result.value });
  },
);
