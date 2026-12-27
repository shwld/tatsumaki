import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { issueAccessToken, issueTokens } from "./helpers/cli-auth";
import { resetDatabase } from "./helpers/db";

type Page = {
  comments: Array<{ body: string; agentName: string | null }>;
  hasMore: boolean;
  nextCursor: string | null;
};

const API = "https://localhost/programmatic-api/v1";

describe("reading story comments as an agent", () => {
  let projectId: string;
  let token: string;

  const web = async (path: string, method = "GET", body?: unknown) => {
    const response = await SELF.fetch(`https://localhost/api${path}`, {
      method,
      headers: {
        ...(await createAuthHeaders()),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    expect(response.ok).toBe(true);
    return response.json();
  };

  const createProject = async () =>
    (
      (await web("/projects", "POST", { name: "Comments" })) as {
        project: { id: string };
      }
    ).project.id;

  const createStory = async (project: string) =>
    (
      (await web(`/projects/${project}/stories`, "POST", {
        title: "Story",
        type: "feature",
      })) as { story: { storyNumber: number; id: string } }
    ).story;

  const comment = (body: string) =>
    web(`/projects/${projectId}/stories/1/comments`, "POST", { body });

  const read = (path: string, bearer = token) =>
    SELF.fetch(`${API}${path}`, {
      headers: { authorization: `Bearer ${bearer}` },
    });

  const page = async (query: string) => {
    const response = await read(
      `/projects/${projectId}/stories/1/comments${query}`,
    );
    expect(response.status).toBe(200);
    return (await response.json()) as Page;
  };

  const bodies = (result: Page) => result.comments.map((c) => c.body);

  const mcp = async (args: Record<string, unknown>) => {
    const { accessToken } = await issueTokens(
      undefined,
      "https://localhost/programmatic-api/mcp",
    );
    const response = await SELF.fetch(
      "https://localhost/programmatic-api/mcp",
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name: "list_story_comments", arguments: args },
        }),
      },
    );
    const text = await response.text();
    const data = text.slice(text.indexOf("{"));
    return (
      JSON.parse(data) as {
        result: { isError?: boolean; content: Array<{ text: string }> };
      }
    ).result;
  };

  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
    projectId = await createProject();
    await createStory(projectId);
    for (const body of ["first", "second", "third"]) await comment(body);
    token = await issueAccessToken();
  });

  it("reads comments written on the Web, without activities", async () => {
    const result = await page("");
    expect(bodies(result)).toEqual(["first", "second", "third"]);
    expect(result).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it.each([
    ["oldest", ["first", "second"], ["third"]],
    ["newest", ["third", "second"], ["first"]],
  ])("pages through to the end, %s first", async (order, head, tail) => {
    const first = await page(`?order=${order}&limit=2`);
    expect(bodies(first)).toEqual(head);
    expect(first.hasMore).toBe(true);

    const rest = await page(
      `?order=${order}&limit=2&cursor=${first.nextCursor}`,
    );
    expect(bodies(rest)).toEqual(tail);
    expect(rest.hasMore).toBe(false);
  });

  it("reads comments of an archived story", async () => {
    await web(`/projects/${projectId}/stories/1/archive`, "POST");
    expect(bodies(await page(""))).toHaveLength(3);
  });

  it.each([
    "?order=random",
    "?limit=0",
    "?cursor=broken",
  ])("rejects %s", async (query) => {
    const response = await read(
      `/projects/${projectId}/stories/1/comments${query}`,
    );
    expect(response.status).toBe(400);
  });

  it("allows an API key with story:read only, limited to its project", async () => {
    const other = await createProject();
    await createStory(other);
    const { rawKey } = (await web(`/projects/${projectId}/api-keys`, "POST", {
      name: "Reader",
      scopes: ["cli", "story:read"],
      expiresInDays: 30,
    })) as { rawKey: string };

    const own = await read(`/projects/${projectId}/stories/1/comments`, rawKey);
    expect(own.status).toBe(200);
    const foreign = await read(`/projects/${other}/stories/1/comments`, rawKey);
    expect(foreign.status).toBe(403);
  });

  it("hides stories of a project the user is not a member of", async () => {
    const outsider = await issueAccessToken({
      sub: "outsider",
      email: "outsider@example.com",
    });
    const response = await read(
      `/projects/${projectId}/stories/1/comments`,
      outsider,
    );
    expect([403, 404]).toContain(response.status);
  });

  it("reads the same pages through MCP", async () => {
    const result = await mcp({
      projectId,
      storyNumber: 1,
      order: "newest",
      limit: 2,
    });
    expect(result.isError).toBeUndefined();
    const first = JSON.parse(result.content[0]!.text) as Page;
    expect(bodies(first)).toEqual(["third", "second"]);

    const rest = await mcp({
      projectId,
      storyNumber: 1,
      order: "newest",
      cursor: first.nextCursor,
    });
    expect(bodies(JSON.parse(rest.content[0]!.text) as Page)).toEqual([
      "first",
    ]);
  });

  it("does not read another project's story by ID through MCP", async () => {
    const other = await createProject();
    const { id } = await createStory(other);

    const result = await mcp({ projectId, storyId: id });
    expect(result.isError).toBe(true);
  });
});
