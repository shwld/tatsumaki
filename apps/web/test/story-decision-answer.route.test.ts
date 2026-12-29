import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { issueAccessToken } from "./helpers/cli-auth";
import { resetDatabase } from "./helpers/db";
import { createMcpToolCaller } from "./helpers/mcp-tool";

const FORM = [
  {
    type: "choice",
    id: "color",
    label: "Color",
    multiple: true,
    required: true,
    options: [
      { id: "blue", label: "Blue" },
      { id: "red", label: "Red" },
    ],
    allowOther: true,
  },
  { type: "text", id: "note", label: "Note", required: false },
];

const ANSWER = {
  values: {
    color: { selected: ["blue"], other: "mint @someone" },
    note: "[go](https://example.com)",
  },
};

describe("answering decisions on the Web", () => {
  let projectId: string;
  let userId: string;

  const web = async (path: string, method = "GET", body?: unknown) => {
    const response = await SELF.fetch(`https://localhost/api${path}`, {
      method,
      headers: {
        ...(await createAuthHeaders()),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return {
      status: response.status,
      body: (response.status === 204 ? null : await response.json()) as any,
    };
  };

  const answer = (body: unknown = ANSWER, number = 1) =>
    web(`/projects/${projectId}/decisions/${number}/answer`, "POST", body);

  const call = () => createMcpToolCaller(() => projectId, userId);

  const comments = async () =>
    (
      await env.DB.prepare(
        "SELECT actor_user_id, actor_channel, body FROM story_timeline_entries WHERE entry_type = 'comment' ORDER BY rowid",
      ).all<{ actor_user_id: string; actor_channel: string; body: string }>()
    ).results;

  const answeredActivities = async () =>
    (
      await env.DB.prepare(
        "SELECT id FROM story_timeline_entries WHERE action = 'decision_answered'",
      ).all()
    ).results.length;

  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
    projectId = (await web("/projects", "POST", { name: "Decisions" })).body
      .project.id;
    await web(`/projects/${projectId}/stories`, "POST", {
      title: "Story",
      type: "feature",
    });
    userId = (await env.DB.prepare(
      "SELECT user_id FROM project_members WHERE project_id = ?",
    )
      .bind(projectId)
      .first<{ user_id: string }>())!.user_id;
    await call()("request_decision", {
      storyNumber: 1,
      question: "Which color?",
      components: FORM,
    });
  });

  it("saves an answer the agent can receive, and records it", async () => {
    expect((await web("/agent-dashboard")).body.decisions).toMatchObject([
      { number: 1, projectId, storyTitle: "Story", status: "open" },
    ]);
    expect((await web(`/projects/${projectId}/stories`)).status).toBe(200);

    const saved = await answer();
    expect(saved.status).toBe(200);
    expect(saved.body.decision).toMatchObject({
      status: "answered",
      answer: { values: ANSWER.values, answeredBy: { userId } },
    });
    expect((await call()("get_decision", { number: 1 })).json()).toMatchObject({
      decision: { status: "answered", answer: { values: ANSWER.values } },
    });
    expect(await answeredActivities()).toBe(1);
    const [comment] = await comments();
    expect(comment).toMatchObject({
      actor_user_id: userId,
      actor_channel: "web",
    });
    expect(comment?.body).toContain("- Color: Blue、その他「mint \\@someone」");
    expect(comment?.body).toContain("- Note: \\[go\\](https://example.com)");
  });

  it("overwrites an answer until the agent has received it", async () => {
    await answer();
    const again = await answer({
      values: { color: { selected: ["red"], other: null } },
    });
    expect(again.status).toBe(200);
    expect(again.body.decision.answer.values.color.selected).toEqual(["red"]);
    expect(await comments()).toHaveLength(2);
    expect(await answeredActivities()).toBe(2);

    await call()("acknowledge_decision", { number: 1, revision: 2 });
    expect((await answer()).status).toBe(409);
    expect((await web("/agent-dashboard")).body.decisions).toEqual([]);
    expect(await comments()).toHaveLength(2);
    expect(await answeredActivities()).toBe(2);
  });

  it("does not mark a replaced answer as received unless it was read", async () => {
    const token = await issueAccessToken();
    const ack = async (body?: unknown) =>
      (
        await SELF.fetch(
          `https://localhost/programmatic-api/v1/projects/${projectId}/decisions/1/ack`,
          {
            method: "POST",
            headers: {
              authorization: `Bearer ${token}`,
              "content-type": "application/json",
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          },
        )
      ).status;
    const status = async () =>
      (await call()("get_decision", { number: 1 })).json().decision.status;

    expect((await answer()).body.decision.answer.revision).toBe(1);
    // The agent has read revision 1, and then the person replaces it.
    expect((await answer()).body.decision.answer.revision).toBe(2);
    expect(await ack()).toBe(409);
    expect(await ack({ revision: 1 })).toBe(409);
    expect(await ack({ revision: "2" })).toBe(400);
    expect(
      (await call()("acknowledge_decision", { number: 1, revision: 1 }))
        .isError,
    ).toBe(true);
    expect(await status()).toBe("answered");

    expect(await ack({ revision: 2 })).toBe(200);
    expect(await status()).toBe("acknowledged");
  });

  it("refuses a withdrawn decision and bad input", async () => {
    expect((await answer({ values: {} })).status).toBe(400);
    expect((await answer({ values: { other: "x" } })).status).toBe(400);
    expect((await answer(ANSWER, 9)).status).toBe(404);
    await call()("cancel_decision", { number: 1 });
    expect((await answer()).status).toBe(409);
    expect(await comments()).toEqual([]);
  });

  it("does not let a viewer answer", async () => {
    await env.DB.prepare(
      "UPDATE project_members SET role = 'viewer' WHERE project_id = ?",
    )
      .bind(projectId)
      .run();
    expect((await answer()).status).toBe(403);
    const listed = await web(`/projects/${projectId}/stories/1/decisions`);
    expect(listed.body).toMatchObject({
      canAnswer: false,
      decisions: [{ number: 1 }],
    });
  });

  it("marks the story while a decision waits for an answer", async () => {
    const marks = async () => [
      (await web(`/projects/${projectId}/stories/1`)).body.story
        .isAwaitingDecision,
      (await web(`/projects/${projectId}/stories`)).body.stories[0]
        .isAwaitingDecision,
    ];
    expect(await marks()).toEqual([true, true]);
    await answer();
    expect(await marks()).toEqual([undefined, undefined]);
  });

  it("offers no way to answer to agents", async () => {
    const token = await issueAccessToken();
    const response = await SELF.fetch(
      `https://localhost/programmatic-api/v1/projects/${projectId}/decisions/1/answer`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(ANSWER),
      },
    );
    expect(response.status).toBe(404);
  });
});
