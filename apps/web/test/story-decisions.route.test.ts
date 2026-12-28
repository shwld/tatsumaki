import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { issueAccessToken } from "./helpers/cli-auth";
import { resetDatabase } from "./helpers/db";
import { createMcpToolCaller } from "./helpers/mcp-tool";

const API = "https://localhost/programmatic-api/v1";

const FORM = [
  {
    type: "choice",
    id: "color",
    label: "Color",
    options: [{ id: "blue", label: "Blue" }],
  },
];

describe("story decisions for agents", () => {
  let projectId: string;
  let userId: string;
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
    return response.status === 204 ? null : response.json();
  };

  const createProject = async () =>
    (
      (await web("/projects", "POST", { name: "Decisions" })) as {
        project: { id: string };
      }
    ).project.id;

  const createStory = (project: string) =>
    web(`/projects/${project}/stories`, "POST", {
      title: "Story",
      type: "feature",
    });

  const api = async (path: string, body?: unknown, bearer = token) => {
    const response = await SELF.fetch(`${API}/projects${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        authorization: `Bearer ${bearer}`,
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return {
      status: response.status,
      body: (await response.json()) as {
        decision: { number: number; status: string };
        decisions: Array<{ number: number; status: string }>;
        hasMore: boolean;
        error?: string;
      },
    };
  };

  const request = (bearer = token) =>
    api(
      `/${projectId}/stories/1/decisions`,
      { question: "Which color?", components: FORM },
      bearer,
    );

  // Answering on the Web is a later story, so the answer is written directly.
  const answer = (number: number) =>
    env.DB.prepare(
      "UPDATE story_decisions SET status = 'answered', answer_json = ?, answered_by_user_id = ?, answered_at = ? WHERE project_id = ? AND number = ?",
    )
      .bind(
        JSON.stringify({
          values: { color: { selected: ["blue"], other: null } },
        }),
        userId,
        new Date().toISOString(),
        projectId,
        number,
      )
      .run();

  const actions = async () =>
    (
      await env.DB.prepare(
        "SELECT action FROM story_timeline_entries WHERE project_id = ? AND field_name = 'decision' ORDER BY rowid",
      )
        .bind(projectId)
        .all<{ action: string }>()
    ).results.map((row) => row.action);

  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
    projectId = await createProject();
    await createStory(projectId);
    token = await issueAccessToken();
    userId = (await env.DB.prepare(
      "SELECT user_id FROM project_members WHERE project_id = ?",
    )
      .bind(projectId)
      .first<{ user_id: string }>())!.user_id;
  });

  it("records a request in the history and notifies the members", async () => {
    const created = await request();
    expect(created.status).toBe(201);
    expect(created.body.decision).toMatchObject({
      number: 1,
      storyNumber: 1,
      status: "open",
      question: "Which color?",
      answer: null,
    });
    expect((await request()).body.decision.number).toBe(2);
    expect(await actions()).toEqual([
      "decision_requested",
      "decision_requested",
    ]);
    const notified = await env.DB.prepare(
      "SELECT recipient_user_id, kind, message FROM notifications WHERE kind = 'decision_requested'",
    ).all();
    expect(notified.results).toHaveLength(2);
    expect(notified.results[0]).toMatchObject({
      recipient_user_id: userId,
      message: "Which color?",
    });
  });

  it("receives an answer once and lists it until then", async () => {
    await request();
    await request();
    await answer(1);

    const listed = await api(`/${projectId}/decisions?status=answered`);
    expect(listed.body.decisions).toMatchObject([
      { number: 1, answer: { values: { color: { selected: ["blue"] } } } },
    ]);
    for (let i = 0; i < 2; i++) {
      const acked = await api(`/${projectId}/decisions/1/ack`, {});
      expect(acked.body.decision.status).toBe("acknowledged");
    }
    expect(
      (await api(`/${projectId}/decisions?status=answered`)).body.decisions,
    ).toEqual([]);
    expect(await actions()).toEqual([
      "decision_requested",
      "decision_requested",
      "decision_acknowledged",
    ]);
    // Neither an unanswered nor a received decision can change this way.
    expect((await api(`/${projectId}/decisions/2/ack`, {})).status).toBe(409);
    expect((await api(`/${projectId}/decisions/1/cancel`, {})).status).toBe(
      409,
    );
  });

  it("pages and cancels", async () => {
    await request();
    await request();
    const first = await api(`/${projectId}/decisions?limit=1`);
    expect(first.body).toMatchObject({ hasMore: true });
    const rest = await api(`/${projectId}/decisions?after=1`);
    expect(rest.body.decisions).toMatchObject([{ number: 2 }]);

    const cancelled = await api(`/${projectId}/decisions/2/cancel`, {});
    expect(cancelled.body.decision.status).toBe("cancelled");
  });

  it("cancels pending decisions when the story is archived", async () => {
    await request();
    await request();
    await request();
    await answer(2);
    await api(`/${projectId}/decisions/3/cancel`, {});

    await web(`/projects/${projectId}/stories/1/archive`, "POST");

    const all = await api(`/${projectId}/decisions`);
    expect(all.body.decisions.map((d) => d.status)).toEqual([
      "cancelled",
      "cancelled",
      "cancelled",
    ]);
    expect(
      (await actions()).filter((a) => a === "decision_cancelled"),
    ).toHaveLength(3);
    expect((await request()).status).toBe(409);
  });

  it("never gives a number to a second decision", async () => {
    await request();
    await web(`/projects/${projectId}/stories/1`, "DELETE");
    const { story } = (await createStory(projectId)) as {
      story: { storyNumber: number };
    };

    const path = `/${projectId}/stories/${story.storyNumber}/decisions`;
    const next = await api(path, {
      question: "Which size?",
      components: FORM,
    });
    expect(next.body.decision.number).toBe(2);
    expect((await api(`/${projectId}/decisions/1`)).status).toBe(404);
  });

  it("refuses invalid input", async () => {
    const invalid = await api(`/${projectId}/stories/1/decisions`, {
      question: "q",
      components: [{ type: "html", id: "a", label: "A" }],
    });
    expect(invalid.status).toBe(400);
    expect((await api(`/${projectId}/decisions?status=unknown`)).status).toBe(
      400,
    );
    expect((await api(`/${projectId}/decisions/abc`)).status).toBe(404);
    expect((await api(`/${projectId}/decisions/9/ack`, {})).status).toBe(404);
    expect(await actions()).toEqual([]);
  });

  it("keeps decisions inside their project", async () => {
    await request();
    const other = await createProject();
    expect((await api(`/${other}/decisions/1`)).status).toBe(404);
    expect((await api(`/${other}/decisions/1/cancel`, {})).status).toBe(404);
    const outsider = await issueAccessToken({
      sub: "outsider",
      email: "outsider@example.com",
    });
    const read = await api(`/${projectId}/decisions`, undefined, outsider);
    expect([403, 404]).toContain(read.status);
    expect([403, 404]).toContain((await request(outsider)).status);
  });

  it("lets a viewer read but not change", async () => {
    await request();
    await env.DB.prepare(
      "UPDATE project_members SET role = 'viewer' WHERE project_id = ?",
    )
      .bind(projectId)
      .run();
    expect((await api(`/${projectId}/decisions/1`)).status).toBe(200);
    expect((await request()).status).toBe(403);
    expect((await api(`/${projectId}/decisions/1/cancel`, {})).status).toBe(
      403,
    );
    const call = createMcpToolCaller(() => projectId, userId);
    expect((await call("list_decisions")).isError).toBe(false);
    expect((await call("cancel_decision", { number: 1 })).isError).toBe(true);
  });

  it("applies the story scopes to API keys", async () => {
    await request();
    const key = async (scope: string) =>
      (
        (await web(`/projects/${projectId}/api-keys`, "POST", {
          name: scope,
          scopes: ["cli", scope],
          expiresInDays: 30,
        })) as { rawKey: string }
      ).rawKey;
    const reader = await key("story:read");
    expect(
      (await api(`/${projectId}/decisions`, undefined, reader)).status,
    ).toBe(200);
    expect((await request(reader)).status).toBe(403);
    expect((await request(await key("story:write"))).status).toBe(201);
  });

  it("works through MCP", async () => {
    const call = createMcpToolCaller(() => projectId, userId);
    const created = (
      await call("request_decision", {
        storyNumber: 1,
        question: "Which color?",
        context: "**Banner**",
        components: FORM,
      })
    ).json();
    expect(created.decision).toMatchObject({
      number: 1,
      context: "**Banner**",
    });
    await answer(1);
    expect(
      (await call("list_decisions", { status: "answered" })).json().decisions,
    ).toHaveLength(1);
    expect((await call("get_decision", { number: 1 })).json()).toMatchObject({
      decision: { status: "answered" },
    });
    expect(
      (await call("acknowledge_decision", { number: 1 })).json(),
    ).toMatchObject({ decision: { status: "acknowledged" } });
    expect((await call("cancel_decision", { number: 1 })).isError).toBe(true);
  });
});
