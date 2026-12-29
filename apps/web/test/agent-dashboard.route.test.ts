import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { resetDatabase } from "./helpers/db";

type Dashboard = {
  projects: Array<{
    id: string;
    name: string;
    role: string;
    counts: Record<string, number>;
  }>;
  stories: Array<{
    projectId: string;
    title: string;
    status: string;
    statusRevision: number;
    isAssignedToMe: boolean;
    lastActivity: {
      agentName: string | null;
      actorChannel: string | null;
      member: { avatarUrl: string } | null;
    } | null;
  }>;
};

describe("GET /api/agent-dashboard", () => {
  const web = async (
    path: string,
    method = "GET",
    body?: unknown,
    identity?: { sub: string; email: string },
  ) => {
    const response = await SELF.fetch(`https://localhost/api${path}`, {
      method,
      headers: {
        ...(await createAuthHeaders(identity)),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    expect(response.ok, `${method} ${path}`).toBe(true);
    return response.status === 204 ? null : response.json();
  };

  const createProject = async (name: string) =>
    ((await web("/projects", "POST", { name })) as { project: { id: string } })
      .project.id;

  const createStory = async (projectId: string, title: string) =>
    (
      (await web(`/projects/${projectId}/stories`, "POST", {
        title,
        type: "chore",
      })) as { story: { id: string; storyNumber: number } }
    ).story;

  const setStatus = (id: string, status: string, changedAt: string) =>
    env.DB.prepare(
      "UPDATE stories SET status = ?, status_changed_at = ? WHERE id = ?",
    )
      .bind(status, changedAt, id)
      .run();

  const dashboard = async (identity?: { sub: string; email: string }) =>
    (await web("/agent-dashboard", "GET", undefined, identity)) as Dashboard;

  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
  });

  it("lists the stories under way or waiting, latest status change first", async () => {
    const project = await createProject("Alpha");
    const statuses = [
      "Started",
      "Finished",
      "Delivered",
      "Rejected",
      "Unstarted",
      "Accepted",
    ];
    for (const [index, status] of statuses.entries()) {
      const story = await createStory(project, status);
      await setStatus(story.id, status, `2026-01-0${index + 1} 00:00:00`);
    }
    const archived = await createStory(project, "Archived");
    await setStatus(archived.id, "Started", "2026-02-01 00:00:00");
    await env.DB.prepare("UPDATE stories SET archived_at = ? WHERE id = ?")
      .bind("2026-02-02T00:00:00.000Z", archived.id)
      .run();

    const result = await dashboard();

    expect(result.stories.map((story) => story.title)).toEqual([
      "Rejected",
      "Delivered",
      "Finished",
      "Started",
    ]);
    expect(result.projects).toMatchObject([
      {
        id: project,
        name: "Alpha",
        role: "owner",
        counts: { Started: 1, Finished: 1, Delivered: 1, Rejected: 1 },
      },
    ]);
  });

  it("names whoever made the newest history entry", async () => {
    const project = await createProject("Alpha");
    const story = await createStory(project, "Story");
    await setStatus(story.id, "Started", "2026-01-01 00:00:00");
    await web(
      `/projects/${project}/stories/${story.storyNumber}/comments`,
      "POST",
      { body: "newest" },
    );
    await env.DB.prepare(
      "UPDATE story_timeline_entries SET agent_name = 'codex', created_at = '2999-01-01T00:00:00.000Z' WHERE entry_type = 'comment'",
    ).run();

    const [listed] = (await dashboard()).stories;

    expect(listed?.lastActivity).toMatchObject({
      agentName: "codex",
      actorChannel: "web",
      member: { avatarUrl: expect.stringContaining("/avatar") },
    });
    expect(listed?.isAssignedToMe).toBe(false);
  });

  it("refuses a decision on a story that changed after it was shown", async () => {
    const project = await createProject("Alpha");
    const story = await createStory(project, "Story");
    await setStatus(story.id, "Delivered", "2026-01-01 00:00:00");
    const revision = async () =>
      (
        await env.DB.prepare(
          "SELECT status_revision AS value FROM stories WHERE id = ?",
        )
          .bind(story.id)
          .first<{ value: number }>()
      )?.value;
    let seen = await revision();
    const decide = async (status: string) =>
      (
        await SELF.fetch(
          `https://localhost/api/projects/${project}/stories/${story.storyNumber}`,
          {
            method: "PATCH",
            headers: {
              ...(await createAuthHeaders()),
              "content-type": "application/json",
            },
            body: JSON.stringify({
              status,
              expected: {
                status: "Delivered",
                statusRevision: seen,
              },
            }),
          },
        )
      ).status;
    const stored = () =>
      env.DB.prepare(
        "SELECT status, (SELECT COUNT(*) FROM story_timeline_entries WHERE story_id = stories.id) AS entries FROM stories WHERE id = ?",
      )
        .bind(story.id)
        .first();

    // Sent back to work, accepted by someone else, then delivered again, all
    // within one second so the timestamp alone cannot tell them apart.
    for (const status of ["Started", "Accepted", "Delivered"]) {
      await setStatus(story.id, status, "2026-01-01 00:00:00");
      const before = await stored();
      for (const decision of ["Accepted", "Rejected"]) {
        expect(await decide(decision), `${status} ${decision}`).toBe(409);
      }
      expect(await stored()).toEqual(before);
    }

    seen = await revision();
    expect((await dashboard()).stories[0]?.statusRevision).toBe(seen);
    expect(await decide("Accepted")).toBe(200);
    expect(await stored()).toMatchObject({ status: "Accepted" });
    expect(await revision()).toBe((seen ?? 0) + 1);
  });

  it("leaves out projects the person is not a member of", async () => {
    const mine = await createProject("Mine");
    const story = await createStory(mine, "Mine");
    await setStatus(story.id, "Started", "2026-01-01 00:00:00");

    const outsider = await dashboard({
      sub: "outsider",
      email: "outsider@example.com",
    });

    expect(outsider).toEqual({ decisions: [], projects: [], stories: [] });
  });
});
