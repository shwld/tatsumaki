import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { updateStory } from "../src/application/usecases/update-story";
import { D1StoryActivityRepository } from "../src/infrastructure/db/repositories/d1-story-activity-repository";
import { D1StoryRepository } from "../src/infrastructure/db/repositories/d1-story-repository";
import { d1EnsureCurrentIteration } from "../src/presentation/lib/ensure-current-iteration";
import { createAuthHeaders } from "./helpers/sign-in";
import { issueAccessToken } from "./helpers/cli-auth";
import { resetDatabase } from "./helpers/db";
import { createMcpToolCaller } from "./helpers/mcp-tool";

const MESSAGE =
  "このプロジェクトでは accept は人が行います（Web 画面か、エージェントを介さない tm）";

describe("accept limited to people", () => {
  let projectId: string;
  let userId: string;
  let token: string;
  let apiKey: string;
  let storyId: string;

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
    return {
      status: response.status,
      body: (await response.json()) as Record<string, any>,
    };
  };

  const patch = async (url: string, headers: HeadersInit, status: string) => {
    const response = await SELF.fetch(url, {
      method: "PATCH",
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    return {
      status: response.status,
      body: (await response.json()) as { error?: string; code?: string },
    };
  };
  const byTmAs = (userAgent: string | null, status: string, bearer = token) =>
    patch(
      `https://localhost/programmatic-api/v1/projects/${projectId}/stories/1`,
      {
        authorization: `Bearer ${bearer}`,
        ...(userAgent === null ? {} : { "user-agent": userAgent }),
      },
      status,
    );
  // `tm` as an agent runs it.
  const byTm = (status: string) => byTmAs("tm/1.2.3 Agent/claude-code", status);
  const byApiKey = (status: string) =>
    patch(
      `https://localhost/api-key/v1/projects/${projectId}/stories/1`,
      { "X-Api-Key": apiKey },
      status,
    );
  const byMcp = (status: string) =>
    createMcpToolCaller(() => projectId, userId)("update_story_status", {
      storyNumber: 1,
      status,
    });

  const setStatus = (status: string) =>
    env.DB.prepare("UPDATE stories SET status = ? WHERE id = ?")
      .bind(status, storyId)
      .run();
  const stored = () =>
    env.DB.prepare(
      "SELECT status, (SELECT COUNT(*) FROM story_timeline_entries WHERE story_id = stories.id) AS entries FROM stories WHERE id = ?",
    )
      .bind(storyId)
      .first<{ status: string; entries: number }>();
  const setPolicy = (acceptancePolicy: string) =>
    web(`/projects/${projectId}/settings`, "PATCH", { acceptancePolicy });

  beforeEach(async () => {
    await resetDatabase(env.DB);
    projectId = (await web("/projects", "POST", { name: "Alpha" })).body.project
      .id;
    storyId = (
      await web(`/projects/${projectId}/stories`, "POST", {
        title: "Story",
        type: "chore",
      })
    ).body.story.id;
    token = await issueAccessToken();
    apiKey = (
      await web(`/projects/${projectId}/api-keys`, "POST", {
        name: "Key",
        scopes: ["story:write"],
        expiresInDays: 90,
      })
    ).body.rawKey;
    userId = (await env.DB.prepare(
      "SELECT user_id FROM project_members WHERE project_id = ?",
    )
      .bind(projectId)
      .first<{ user_id: string }>())!.user_id;
  });

  it("lets every route accept by default", async () => {
    for (const accept of [byTm, byApiKey]) {
      await setStatus("Delivered");
      expect((await accept("Accepted")).status).toBe(200);
    }
    await setStatus("Delivered");
    expect((await byMcp("Accepted")).isError).toBe(false);
  });

  it("refuses accept outside the web app and leaves the story as it was", async () => {
    expect((await setPolicy("humans_only")).status).toBe(200);

    // Finished is two steps away from Accepted: neither step may be taken.
    for (const from of ["Delivered", "Finished", "Started"]) {
      await setStatus(from);
      const before = await stored();
      for (const accept of [byTm, byApiKey]) {
        expect(await accept("Accepted"), from).toEqual({
          status: 403,
          body: { error: MESSAGE, code: "ACCEPTANCE_REQUIRES_HUMAN" },
        });
      }
      const mcp = await byMcp("Accepted");
      expect(mcp.isError).toBe(true);
      expect(mcp.text).toBe(`ACCEPTANCE_REQUIRES_HUMAN: ${MESSAGE}`);
      expect(await stored()).toEqual(before);
    }
  });

  // From Finished the change has two steps; neither may be written. The second
  // read of the policy belongs to the first step, just before its write.
  it.each([
    ["Delivered", 1],
    ["Finished", 1],
    ["Finished", 2],
  ])("refuses an accept from %s when the setting is turned on after read %i", async (from, turnsOnAfter) => {
    await setStatus(from);
    let reads = 0;
    const before = await stored();
    class SettingTurnsOnAfterTheCheck extends D1StoryRepository {
      override async findAcceptancePolicy(id: string) {
        const seen = await super.findAcceptancePolicy(id);
        reads += 1;
        if (reads === turnsOnAfter) await setPolicy("humans_only");
        return seen;
      }
    }

    const result = await updateStory(
      new SettingTurnsOnAfterTheCheck(env.DB),
      new D1StoryActivityRepository(env.DB, {
        channel: "mcp",
        agentName: null,
        apiKeyName: null,
      }),
      {
        projectId,
        id: storyId,
        status: "Accepted",
        title: "Renamed",
        ownerIds: [userId],
        actor: { id: userId, name: "agent" },
      },
      { ensureCurrentIteration: d1EnsureCurrentIteration(env.DB) },
    );

    expect(result._unsafeUnwrapErr()).toBe("ACCEPTANCE_REQUIRES_HUMAN");
    expect(await stored()).toEqual(before);
    expect(
      await env.DB.prepare(
        "SELECT title, (SELECT COUNT(*) FROM story_owners WHERE story_id = stories.id) AS owners FROM stories WHERE id = ?",
      )
        .bind(storyId)
        .first(),
    ).toEqual({ title: "Story", owners: 0 });
  });

  it("lets a person accept with tm, one step or several", async () => {
    await setPolicy("humans_only");

    for (const from of ["Delivered", "Finished", "Started"]) {
      await setStatus(from);
      expect((await byTmAs("tm/1.2.3", "Accepted")).status, from).toBe(200);
      expect((await stored())?.status).toBe("Accepted");
    }
  });

  it.each([
    ["no User-Agent", null],
    ["another client", "curl/8.0.0"],
    ["a tm-like prefix", "tm/1.2.3 something"],
    ["an agent name tm would not send", "tm/1.2.3 Agent/bad name"],
  ])("refuses accept with %s", async (_, userAgent) => {
    await setPolicy("humans_only");
    await setStatus("Finished");
    const before = await stored();

    expect((await byTmAs(userAgent, "Accepted")).status).toBe(403);
    expect(await stored()).toEqual(before);
  });

  it("refuses an API key used through tm, with or without an agent", async () => {
    const cliKey = (
      await web(`/projects/${projectId}/api-keys`, "POST", {
        name: "CLI",
        scopes: ["cli", "story:write"],
        expiresInDays: 90,
      })
    ).body.rawKey as string;
    await setStatus("Delivered");
    // The key itself works; only the accept is refused.
    await setPolicy("humans_only");
    expect((await byTmAs("tm/1.2.3", "Rejected", cliKey)).status).toBe(200);
    await setStatus("Delivered");
    const before = await stored();

    for (const userAgent of ["tm/1.2.3", "tm/1.2.3 Agent/codex"]) {
      expect(await byTmAs(userAgent, "Accepted", cliKey)).toMatchObject({
        status: 403,
        body: { code: "ACCEPTANCE_REQUIRES_HUMAN" },
      });
    }
    expect(await stored()).toEqual(before);
  });

  it("keeps reject and the other statuses open to agents", async () => {
    await setPolicy("humans_only");
    await setStatus("Started");

    expect((await byTm("Finished")).status).toBe(200);
    expect((await byApiKey("Delivered")).status).toBe(200);
    expect((await byMcp("Rejected")).isError).toBe(false);
  });

  it("lets a person accept from the web app, one story or many", async () => {
    await setPolicy("humans_only");
    await setStatus("Finished");

    const single = await web(`/projects/${projectId}/stories/1`, "PATCH", {
      status: "Accepted",
    });
    expect(single.status).toBe(200);
    expect(single.body.story.status).toBe("Accepted");

    await setStatus("Delivered");
    const bulk = await web(
      `/projects/${projectId}/stories/bulk-status`,
      "PATCH",
      { storyIds: [storyId], status: "Accepted" },
    );
    expect(bulk.status).toBe(200);
    expect((await stored())?.status).toBe("Accepted");
  });

  it("tells agents the policy", async () => {
    await setPolicy("humans_only");

    const tm = await SELF.fetch(
      `https://localhost/programmatic-api/v1/projects/${projectId}`,
      { headers: { authorization: `Bearer ${token}` } },
    );
    expect(await tm.json()).toMatchObject({
      project: { acceptancePolicy: "humans_only" },
    });
    const mcp = await createMcpToolCaller(
      () => projectId,
      userId,
    )("get_project");
    expect(mcp.json().project.acceptancePolicy).toBe("humans_only");
  });

  it("lets only an owner change it, and only to a known value", async () => {
    expect((await setPolicy("nobody")).status).toBe(400);

    const member = { sub: "member", email: "member@example.com" };
    await web("/projects", "GET", undefined, member);
    await env.DB.prepare(
      "INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, 'member')",
    )
      .bind(projectId, member.sub)
      .run();
    const refused = await web(
      `/projects/${projectId}/settings`,
      "PATCH",
      { acceptancePolicy: "humans_only" },
      member,
    );

    expect(refused.status).toBe(403);
    expect(
      (await web(`/projects/${projectId}`)).body.project.acceptancePolicy,
    ).toBe("anyone");
  });
});
