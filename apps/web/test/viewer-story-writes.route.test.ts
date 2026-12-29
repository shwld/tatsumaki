import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { D1ProjectRepository } from "../src/infrastructure/db/repositories/d1-project-repository";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { issueAccessToken } from "./helpers/cli-auth";
import { resetDatabase } from "./helpers/db";
import { createMcpToolCaller } from "./helpers/mcp-tool";

const OWNER = { sub: "github|test-user", email: "tester@example.com" };
const VIEWER = { sub: "github|viewer", email: "viewer@example.com" };
const STRANGER = { sub: "github|stranger", email: "stranger@example.com" };

type Identity = typeof OWNER;
type Story = { id: string; storyNumber: number };
type Write = [method: string, path: string, body?: unknown];

describe("viewers cannot change stories", () => {
  let projectId: string;
  let first: Story;
  let second: Story;
  const callTool = createMcpToolCaller(() => projectId, VIEWER.sub);

  const api = () => `https://localhost/api/projects/${projectId}`;
  const cli = () =>
    `https://localhost/programmatic-api/v1/projects/${projectId}`;

  const webRequest = async (
    identity: Identity,
    [method, path, body]: Write,
  ) => {
    const isForm = body instanceof FormData;
    return SELF.fetch(`${api()}${path}`, {
      method,
      headers: {
        ...(await createAuthHeaders(identity)),
        ...(isForm ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined
        ? {}
        : { body: isForm ? body : JSON.stringify(body) }),
    });
  };

  const setRole = async (role: "viewer" | "member") => {
    await env.DB.prepare(
      "UPDATE project_members SET role = ? WHERE project_id = ? AND user_id = ?",
    )
      .bind(role, projectId, VIEWER.sub)
      .run();
  };

  const createStory = async (title: string): Promise<Story> => {
    const response = await webRequest(OWNER, [
      "POST",
      "/stories",
      { title, type: "chore" },
    ]);
    expect(response.status).toBe(201);
    return ((await response.json()) as { story: Story }).story;
  };

  /** Everything a refused write could have changed. */
  const snapshot = async () => {
    const tables = [
      "stories",
      "story_timeline_entries",
      "story_blockers",
      "story_attachments",
      "iterations",
    ];
    return Promise.all(
      tables.map(
        async (table) =>
          (await env.DB.prepare(`SELECT * FROM ${table} ORDER BY 1`).all())
            .results,
      ),
    );
  };

  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
    const created = await SELF.fetch("https://localhost/api/projects", {
      method: "POST",
      headers: {
        ...(await createAuthHeaders(OWNER)),
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Viewer project" }),
    });
    projectId = ((await created.json()) as { project: { id: string } }).project
      .id;
    for (const identity of [VIEWER, STRANGER]) {
      await SELF.fetch("https://localhost/api/auth/me", {
        headers: await createAuthHeaders(identity),
      });
    }
    await new D1ProjectRepository(env.DB).upsertMember({
      projectId,
      userId: VIEWER.sub,
      role: "viewer",
    });
    first = await createStory("First");
    second = await createStory("Second");
  });

  const webWrites = (): Write[] => {
    const story = `/stories/${first.storyNumber}`;
    const session = "/planning-poker/sessions/unknown";
    const form = new FormData();
    form.append("file", new File(["x"], "a.txt", { type: "text/plain" }));
    return [
      ["POST", "/stories", { title: "New", type: "chore" }],
      ["PATCH", story, { status: "Accepted" }],
      ["PATCH", story, { title: "Renamed" }],
      [
        "PATCH",
        "/stories/bulk-status",
        { storyIds: [first.id], status: "Accepted" },
      ],
      [
        "PATCH",
        "/stories/bulk-labels",
        { storyIds: [first.id], labelIds: ["label"] },
      ],
      ["DELETE", story],
      ["PUT", "/stories/reorder", { orderedIds: [second.id, first.id] }],
      [
        "POST",
        `${story}/blockers`,
        { relation: "blocks", targetStoryId: second.id },
      ],
      [
        "DELETE",
        `${story}/blockers`,
        { relation: "blocks", targetStoryId: second.id },
      ],
      ["POST", `${story}/attachments`, form],
      ["DELETE", `${story}/attachments/unknown`],
      ["POST", `${story}/comments`, { body: "Hello" }],
      ["PATCH", `${story}/comments/unknown`, { body: "Hello" }],
      ["DELETE", `${story}/comments/unknown`],
      ["POST", "/iterations/unknown/stories", { storyId: first.id }],
      ["DELETE", `/iterations/unknown/stories/${first.id}`],
      ["PATCH", "/iterations/1/override", { sprintUtilizationPercent: 50 }],
      ["DELETE", "/iterations/1/override"],
      ["POST", "/planning-poker/sessions", { storyId: first.id }],
      ["POST", `${session}/votes`, { point: 1 }],
      ["POST", `${session}/reveal`],
      ["POST", `${session}/apply`, { point: 1 }],
      ["POST", `${session}/close`],
      ["POST", `${session}/reset`],
    ];
  };

  it("refuses every Web API write by a viewer and changes nothing", async () => {
    const before = await snapshot();
    for (const write of webWrites()) {
      const response = await webRequest(VIEWER, write);
      expect(response.status, `${write[0]} ${write[1]}`).toBe(403);
      expect(((await response.json()) as { error: string }).error).toMatch(
        /^Viewers cannot /,
      );
    }
    expect(await snapshot()).toEqual(before);
  });

  it("keeps reads for a viewer", async () => {
    for (const path of [
      "/stories",
      `/stories/${first.storyNumber}`,
      `/stories/${first.storyNumber}/timeline`,
      "/iterations",
      "/planning-poker/sessions/active",
    ]) {
      const response = await webRequest(VIEWER, ["GET", path]);
      expect(response.status, path).toBe(200);
    }
  });

  it("answers a non-member without mentioning roles", async () => {
    const response = await webRequest(STRANGER, [
      "PATCH",
      `/stories/${first.storyNumber}`,
      { status: "Accepted" },
    ]);
    expect(response.status).toBe(403);
    expect(((await response.json()) as { error: string }).error).toContain(
      "You do not have access to this project.",
    );
  });

  it("lets a member make the same changes", async () => {
    await setRole("member");
    const story = `/stories/${first.storyNumber}`;
    const writes: Write[] = [
      ["POST", "/stories", { title: "New", type: "chore" }],
      ["PATCH", story, { title: "Renamed" }],
      [
        "PATCH",
        "/stories/bulk-status",
        { storyIds: [first.id], status: "Started" },
      ],
      ["PUT", "/stories/reorder", { orderedIds: [second.id, first.id] }],
      [
        "POST",
        `${story}/blockers`,
        { relation: "blocks", targetStoryId: second.id },
      ],
      ["POST", `${story}/comments`, { body: "Hello" }],
      ["POST", "/planning-poker/sessions", { storyId: second.id }],
      ["DELETE", story],
    ];
    for (const write of writes) {
      const response = await webRequest(VIEWER, write);
      expect(
        response.ok,
        `${write[0]} ${write[1]} ${response.status} ${await response.text()}`,
      ).toBe(true);
    }
  });

  it("refuses tm writes by a viewer and lets a member make them", async () => {
    const headers = {
      authorization: `Bearer ${await issueAccessToken(VIEWER)}`,
      "content-type": "application/json",
    };
    const send = ([method, path, body]: Write) =>
      SELF.fetch(`${cli()}${path}`, {
        method,
        headers,
        body: JSON.stringify(body),
      });
    const story = `/stories/${first.storyNumber}`;
    const writes: Write[] = [
      ["POST", "/stories", { title: "New", type: "chore" }],
      ["PATCH", story, { status: "Started" }],
      ["POST", "/stories/reorder", { orderedIds: [second.id, first.id] }],
      ["POST", `${story}/comments`, { body: "Hello" }],
      [
        "POST",
        `${story}/blockers`,
        { relation: "blocks", targetStoryId: second.id },
      ],
      [
        "DELETE",
        `${story}/blockers`,
        { relation: "blocks", targetStoryId: second.id },
      ],
    ];

    const before = await snapshot();
    for (const write of writes) {
      const response = await send(write);
      expect(response.status, `${write[0]} ${write[1]}`).toBe(403);
    }
    expect(await snapshot()).toEqual(before);

    await setRole("member");
    for (const write of writes) {
      const response = await send(write);
      expect(response.ok, `${write[0]} ${write[1]}`).toBe(true);
    }
  });

  it("refuses MCP writes by a viewer and lets a member make them", async () => {
    const storyNumber = () => first.storyNumber;
    const writes: [string, () => Record<string, unknown>][] = [
      [
        "create_story",
        () => ({ title: "New", type: "chore", description: "" }),
      ],
      [
        "update_story",
        () => ({ storyNumber: storyNumber(), title: "Renamed" }),
      ],
      [
        "update_story_status",
        () => ({ storyNumber: storyNumber(), status: "Started" }),
      ],
      ["reorder_stories", () => ({ orderedIds: [second.id, first.id] })],
      [
        "create_story_comment",
        () => ({ storyNumber: storyNumber(), body: "Hello" }),
      ],
      [
        "block_story",
        () => ({
          storyNumber: storyNumber(),
          relation: "blocks",
          targetStoryNumber: second.storyNumber,
        }),
      ],
      [
        "unblock_story",
        () => ({
          storyNumber: storyNumber(),
          relation: "blocks",
          targetStoryNumber: second.storyNumber,
        }),
      ],
      ["archive_story", () => ({ storyNumber: second.storyNumber })],
      ["unarchive_story", () => ({ storyNumber: second.storyNumber })],
    ];

    const before = await snapshot();
    for (const [name, args] of writes) {
      const result = await callTool(name, args());
      expect(result.isError, name).toBe(true);
      expect(result.text, name).toMatch(/^Viewers cannot /);
    }
    expect(await snapshot()).toEqual(before);

    await setRole("member");
    for (const [name, args] of writes) {
      (await callTool(name, args())).json();
    }
  });
});
