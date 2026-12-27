import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { ulid } from "ulid";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { issueAccessToken } from "./helpers/cli-auth";
import { resetDatabase } from "./helpers/db";
import { createMcpToolCaller } from "./helpers/mcp-tool";

const OWNER = "github|test-user";

type StoryBody = {
  id: string;
  storyNumber: number;
  url?: string;
};

describe("story url", () => {
  let projectId: string;
  let headers: Record<string, string>;
  const callTool = createMcpToolCaller(() => projectId, OWNER);

  const urlOf = (storyNumber: number) =>
    `https://localhost/projects/${projectId}/stories/${storyNumber}`;

  const expectUrls = (...stories: StoryBody[]) => {
    expect(stories.length).toBeGreaterThan(0);
    for (const story of stories) {
      expect(story.url).toBe(urlOf(story.storyNumber));
    }
  };

  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
    headers = {
      authorization: `Bearer ${await issueAccessToken()}`,
      "content-type": "application/json",
    };
    const created = await SELF.fetch("https://localhost/api/projects", {
      method: "POST",
      headers: {
        ...(await createAuthHeaders()),
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "URL project" }),
    });
    projectId = ((await created.json()) as { project: { id: string } }).project
      .id;
  });

  it("is on every story the MCP tools return", async () => {
    const tool = async (name: string, args: Record<string, unknown> = {}) =>
      (await callTool(name, args)).json();
    const create = async (title: string): Promise<StoryBody> =>
      (
        await tool("create_story", {
          title,
          type: "feature",
          description: "",
          storyPoint: 1,
        })
      ).story;
    const first = await create("First");
    const second = await create("Second");
    expectUrls(first, second);

    const { storyNumber } = first;
    for (const [name, args] of [
      ["get_story", {}],
      ["update_story", { title: "Renamed" }],
      ["archive_story", {}],
      ["unarchive_story", {}],
      ["update_story_status", { status: "Started" }],
    ] as const) {
      expectUrls((await tool(name, { storyNumber, ...args })).story);
    }
    expectUrls(...(await tool("list_stories")).stories);
    expectUrls(
      ...(await tool("reorder_stories", { orderedIds: [first.id, second.id] }))
        .stories,
    );
    expectUrls(
      ...(
        await tool("reorder_stories", {
          storyNumber,
          placement: { position: "end" },
        })
      ).stories,
    );
    for (const name of ["block_story", "unblock_story"]) {
      const blocked = await tool(name, {
        storyNumber,
        relation: "blocks",
        targetStoryNumber: second.storyNumber,
      });
      expectUrls(blocked.story, blocked.relatedStory);
    }
    expectUrls(
      (
        await tool("unassign_story_iteration", {
          storyNumber: second.storyNumber,
        })
      ).story,
    );

    const { storyMap } = await tool("create_story_map", { title: "Map" });
    const mapId = storyMap.id;
    const add = async (name: string, args: Record<string, unknown>) =>
      (await tool(name, { mapId, ...args })).result.id;
    const activityId = await add("add_story_map_activity", { title: "A" });
    const taskId = await add("add_story_map_task", { activityId, title: "T" });
    const cardId = await add("add_story_map_card", {
      taskId,
      sliceId: null,
      ideaTitle: "Idea",
    });
    const fromCard = await tool("create_story_from_story_map_card", {
      mapId,
      cardId,
      title: "From card",
    });
    expectUrls(fromCard.result);
  });

  it("is on every story the programmatic API returns", async () => {
    const api = async (path: string, method = "GET", body?: unknown) => {
      const response = await SELF.fetch(
        `https://localhost/programmatic-api/v1/projects/${projectId}${path}`,
        {
          method,
          headers,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        },
      );
      expect(
        response.ok,
        `${method} ${path} ${await response.clone().text()}`,
      ).toBe(true);
      return (await response.json()) as Record<string, any>;
    };
    const create = async (title: string): Promise<StoryBody> =>
      (
        await api("/stories", "POST", {
          title,
          type: "feature",
          description: "",
          storyPoint: 1,
        })
      ).story;
    const first = await create("First");
    const second = await create("Second");
    expectUrls(first, second);

    const story = `/stories/${first.storyNumber}`;
    expectUrls((await api(story)).story);
    expectUrls((await api(story, "PATCH", { title: "Renamed" })).story);
    expectUrls((await api(`${story}/archive`, "POST")).story);
    expectUrls((await api(`${story}/unarchive`, "POST")).story);
    expectUrls((await api(story, "PATCH", { status: "Started" })).story);
    expectUrls(...(await api("/stories")).stories);
    expectUrls(
      ...(
        await api("/stories/reorder", "POST", {
          orderedIds: [first.id, second.id],
        })
      ).stories,
    );
    expectUrls(
      ...(
        await api("/stories/reorder", "POST", {
          storyNumber: first.storyNumber,
          placement: { position: "end" },
        })
      ).stories,
    );
    for (const method of ["POST", "DELETE"]) {
      const blocked = await api(`${story}/blockers`, method, {
        relation: "blocks",
        targetStoryId: second.id,
      });
      expectUrls(blocked.story, blocked.relatedStory);
    }
    expectUrls(
      (await api(`/stories/${second.storyNumber}/iteration`, "DELETE")).story,
    );

    const { storyMap } = await api("/story-maps", "POST", { title: "Map" });
    const command = async (body: Record<string, unknown>) =>
      (
        await api(`/story-maps/${storyMap.id}/commands`, "POST", {
          opId: ulid(),
          command: body,
        })
      ).result;
    const { id: activityId } = await command({
      type: "addActivity",
      title: "A",
      afterActivityId: null,
    });
    const { id: taskId } = await command({
      type: "addTask",
      activityId,
      title: "T",
      afterTaskId: null,
    });
    const { id: cardId } = await command({
      type: "addCard",
      taskId,
      sliceId: null,
      ideaTitle: "Idea",
      afterCardId: null,
    });
    expectUrls(
      await command({
        type: "createStoryFromCard",
        cardId,
        title: "From card",
        description: "",
        storyType: "feature",
        isIcebox: false,
      }),
    );
  });
});
