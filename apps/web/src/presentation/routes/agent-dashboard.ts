import { Hono } from "hono";
import { AGENT_DASHBOARD_STATUSES } from "../../domain/repositories/agent-dashboard-repository";
import { D1AgentDashboardRepository } from "../../infrastructure/db/repositories/d1-agent-dashboard-repository";
import type { Env } from "../../index";
import { toMemberProfile } from "../lib/member-profile";

export const agentDashboardRoute = new Hono<Env>();

agentDashboardRoute.get("/agent-dashboard", async (c) => {
  const userId = c.get("currentUser").id;
  const repository = new D1AgentDashboardRepository(c.env.DB);
  const [projects, stories] = await Promise.all([
    repository.listProjects(userId),
    repository.listStories(userId),
  ]);
  if (projects.isErr() || stories.isErr()) {
    return c.json({ error: "Failed to load the dashboard" }, 500);
  }

  return c.json({
    projects: projects.value.map((project) => ({
      ...project,
      counts: Object.fromEntries(
        AGENT_DASHBOARD_STATUSES.map((status) => [
          status,
          stories.value.filter(
            (story) =>
              story.projectId === project.id && story.status === status,
          ).length,
        ]),
      ),
    })),
    stories: await Promise.all(
      stories.value.map(async (story) => {
        if (!story.lastActivity) return story;
        const { member, ...activity } = story.lastActivity;
        return {
          ...story,
          lastActivity: {
            ...activity,
            member: member ? await toMemberProfile(member) : null,
          },
        };
      }),
    ),
  });
});
