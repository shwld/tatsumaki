import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { ulid } from "ulid";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { issueAccessToken } from "./helpers/cli-auth";
import { resetDatabase } from "./helpers/db";

const AGENT_UA = "tm/0.0.17 Agent/claude-code";
const PLAIN_UA = "tm/0.0.17";

type Entry = {
  actorUserId: string | null;
  actorName: string;
  agentName: string | null;
  action?: string;
  body?: string;
};

describe("AI agent attribution", () => {
  let projectId: string;
  let accessToken: string;

  const cli = async (
    userAgent: string,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const headers = new Headers({
      authorization: `Bearer ${accessToken}`,
      "user-agent": userAgent,
    });
    if (body !== undefined) headers.set("content-type", "application/json");
    const response = await SELF.fetch(
      `https://localhost/programmatic-api/v1/projects/${projectId}${path}`,
      {
        method,
        headers,
        body: body === undefined ? null : JSON.stringify(body),
      },
    );
    expect(response.ok).toBe(true);
    return response.json();
  };

  const web = async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    for (const [key, value] of Object.entries(await createAuthHeaders())) {
      headers.set(key, value);
    }
    const response = await SELF.fetch(`https://localhost/api${path}`, {
      ...init,
      headers,
    });
    expect(response.ok).toBe(true);
    return response.json();
  };

  const createStory = async (userAgent: string, title: string) =>
    (
      (await cli(userAgent, "POST", "/stories", {
        title,
        type: "feature",
      })) as { story: { storyNumber: number } }
    ).story;

  const timeline = async (storyNumber: number) =>
    (
      (await web(`/projects/${projectId}/stories/${storyNumber}/timeline`)) as {
        timeline: Entry[];
      }
    ).timeline;

  const history = async () =>
    (
      (await web(`/projects/${projectId}/history`)) as {
        history: Entry[];
      }
    ).history;

  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
    projectId = (
      (await web("/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Agents" }),
      })) as { project: { id: string } }
    ).project.id;
    accessToken = await issueAccessToken();
  });

  it("records the agent only on entries written through it, keeping the actor", async () => {
    const story = await createStory(PLAIN_UA, "Plain");
    const path = `/stories/${story.storyNumber}`;
    await cli(AGENT_UA, "PATCH", path, { title: "By agent" });
    await cli(AGENT_UA, "POST", `${path}/comments`, { body: "from agent" });
    await cli(PLAIN_UA, "POST", `${path}/comments`, { body: "from person" });
    await cli(AGENT_UA, "POST", `${path}/archive`);
    await cli(PLAIN_UA, "POST", `${path}/unarchive`);

    const entries = await timeline(story.storyNumber);
    const agentOf = (match: (entry: Entry) => boolean) =>
      entries.find(match)?.agentName;
    expect(agentOf((e) => e.action === "created")).toBeNull();
    expect(agentOf((e) => e.action === "field_changed")).toBe("claude-code");
    expect(agentOf((e) => e.body === "from agent")).toBe("claude-code");
    expect(agentOf((e) => e.body === "from person")).toBeNull();
    expect(agentOf((e) => e.action === "archived")).toBe("claude-code");
    expect(agentOf((e) => e.action === "unarchived")).toBeNull();
    expect(new Set(entries.map((e) => e.actorUserId)).size).toBe(1);
    expect(new Set(entries.map((e) => e.actorName)).size).toBe(1);

    const projectHistory = await history();
    expect(projectHistory.find((e) => e.action === "archived")?.agentName).toBe(
      "claude-code",
    );
    expect(
      projectHistory.find((e) => e.action === "created")?.agentName,
    ).toBeNull();
  });

  it("records the agent for a story made from a story map card", async () => {
    const { storyMap } = (await cli(AGENT_UA, "POST", "/story-maps", {
      title: "Map",
    })) as { storyMap: { id: string } };
    const command = async (body: unknown) =>
      (
        (await cli(AGENT_UA, "POST", `/story-maps/${storyMap.id}/commands`, {
          opId: ulid(),
          command: body,
        })) as { result: { id: string; storyNumber: number } }
      ).result;
    const activity = await command({
      type: "addActivity",
      title: "A",
      afterActivityId: null,
    });
    const task = await command({
      type: "addTask",
      activityId: activity.id,
      title: "T",
      afterTaskId: null,
    });
    const card = await command({
      type: "addCard",
      taskId: task.id,
      sliceId: null,
      afterCardId: null,
      ideaTitle: "Idea",
    });
    const made = await command({
      type: "createStoryFromCard",
      cardId: card.id,
      title: "Made",
      description: "",
      storyType: "feature",
      isIcebox: false,
    });

    const [entry] = await timeline(made.storyNumber);
    expect(entry?.agentName).toBe("claude-code");
  });

  it.each([
    "claude-code",
    "tm/0.0.17 Agent/bad name",
    "tm/0.0.17 Agent/<script>",
    `tm/0.0.17 Agent/${"a".repeat(65)}`,
    "other/1.0 Agent/claude-code",
    "tm/0.0.17 Agent/codex extra",
  ])("ignores an identifier outside the tm format: %s", async (userAgent) => {
    const story = await createStory(userAgent, "Ignored");

    expect((await timeline(story.storyNumber))[0]?.agentName).toBeNull();
  });

  it("does not record an agent for Web operations sending the header", async () => {
    const { story } = (await web(`/projects/${projectId}/stories`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": AGENT_UA,
      },
      body: JSON.stringify({ title: "Web", type: "feature" }),
    })) as { story: { storyNumber: number } };

    expect((await timeline(story.storyNumber))[0]?.agentName).toBeNull();
  });
});
