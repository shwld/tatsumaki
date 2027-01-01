import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import {
  normalizeStoryReviewUrls,
  STORY_REVIEW_URL_LIMITS,
} from "../src/domain/entities/story-review-url";
import { D1StoryRepository } from "../src/infrastructure/db/repositories/d1-story-repository";
import type { McpBindings } from "./helpers/mcp-tool";
import { createMcpToolCaller } from "./helpers/mcp-tool";
import { issueAccessToken } from "./helpers/cli-auth";
import { resetDatabase } from "./helpers/db";
import { projectUsage } from "./helpers/project-usage";
import { createAuthHeaders } from "./helpers/sign-in";

const API = "https://localhost/programmatic-api/v1";
const pull = (number: number) => ({
  type: "github",
  url: `https://github.com/acme/app/pull/${number}`,
});
const pulls = (count: number) =>
  Array.from({ length: count }, (_, index) => pull(index + 1));

describe("story review URL values", () => {
  it("keeps one entry per URL, in the order given", () => {
    const result = normalizeStoryReviewUrls([
      pull(2),
      pull(1),
      { type: "github", url: "  https://GitHub.com/acme/app/pull/2  " },
    ]);
    expect(result._unsafeUnwrap()).toEqual([pull(2), pull(1)]);
  });

  it.each([
    "http://github.com/acme/app/pull/1",
    "https://example.com/acme/app/pull/1",
    "https://github.com.example.com/pull/1",
    "https://user@github.com/acme/app/pull/1",
    "javascript:alert(1)",
    "not a url",
    `https://github.com/${"a".repeat(STORY_REVIEW_URL_LIMITS.urlLength)}`,
  ])("refuses %s", (url) => {
    expect(normalizeStoryReviewUrls([{ type: "github", url }]).isErr()).toBe(
      true,
    );
  });

  it("refuses an unknown type", () => {
    expect(
      normalizeStoryReviewUrls([
        { ...pull(1), type: "gitlab" },
      ])._unsafeUnwrapErr(),
    ).toBe("INVALID_STORY_REVIEW_URL_TYPE_ERROR");
  });
});

describe("story review URLs", () => {
  let projectId: string;
  let token: string;

  const api = async (path: string, method = "GET", body?: unknown) => {
    const response = await SELF.fetch(`${API}/projects/${projectId}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return {
      status: response.status,
      body: (await response.json()) as {
        error?: string;
        story: {
          id: string;
          title: string;
          reviewUrls: { type: string; url: string }[];
        };
        stories: { reviewUrls: unknown[] }[];
      },
    };
  };
  const create = (body: Record<string, unknown> = {}) =>
    api("/stories", "POST", {
      title: "Story",
      type: "chore",
      description: "",
      ...body,
    });
  const update = (body: Record<string, unknown>) =>
    api("/stories/1", "PATCH", body);
  const web = async (path: string, method = "GET", body?: unknown) => {
    const response = await SELF.fetch(`https://localhost/api${path}`, {
      method,
      headers: {
        ...(await createAuthHeaders()),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return (await response.json()) as never;
  };
  const savedUrls = async () =>
    (await api("/stories/1")).body.story.reviewUrls.map((entry) => entry.url);
  const storyCount = async () =>
    (await env.DB.prepare("SELECT count(*) AS n FROM stories").first<{
      n: number;
    }>())!.n;

  beforeEach(async () => {
    await resetDatabase(env.DB);
    projectId = (
      (await web("/projects", "POST", { name: "Reviews" })) as {
        project: { id: string };
      }
    ).project.id;
    token = await issueAccessToken();
  });

  it("saves them on create and returns them wherever the story is read", async () => {
    const created = await create({ reviewUrls: [pull(2), pull(1)] });
    expect(created.status).toBe(201);
    expect(created.body.story.reviewUrls).toEqual([pull(2), pull(1)]);
    expect((await api("/stories")).body.stories[0]!.reviewUrls).toEqual([
      pull(2),
      pull(1),
    ]);
    expect(await web(`/projects/${projectId}/stories/1`)).toMatchObject({
      story: { reviewUrls: [pull(2), pull(1)] },
    });
    await update({ status: "Started" });
    expect(await web("/agent-dashboard")).toMatchObject({
      stories: [{ reviewUrls: [pull(2), pull(1)] }],
    });
  });

  it("creates nothing when a URL is refused", async () => {
    const refused = await create({
      reviewUrls: [pull(1), { type: "github", url: "https://example.com/1" }],
    });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain("https://github.com/");
    const tooMany = await create({
      reviewUrls: pulls(STORY_REVIEW_URL_LIMITS.perStory + 1),
    });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.error).toContain("at most 10");
    expect(await storyCount()).toBe(0);
  });

  it("adds and removes them together with other changes", async () => {
    await create({ reviewUrls: [pull(1)] });
    const updated = await update({
      title: "Renamed",
      addReviewUrls: [pull(2), pull(2)],
      removeReviewUrls: [pull(1).url, pull(9).url],
    });
    expect(updated.body.story).toMatchObject({
      title: "Renamed",
      reviewUrls: [pull(2)],
    });

    expect((await update({ addReviewUrls: [pull(2)] })).status).toBe(200);
    expect((await update({ removeReviewUrls: [pull(9).url] })).status).toBe(
      200,
    );
    expect(await savedUrls()).toEqual([pull(2).url]);

    const history = await env.DB.prepare(
      "SELECT old_value, new_value FROM story_timeline_entries WHERE field_name = 'reviewUrls'",
    ).all();
    expect(history.results).toEqual([
      {
        old_value: JSON.stringify([pull(1).url]),
        new_value: JSON.stringify([pull(2).url]),
      },
    ]);
  });

  it("changes nothing when the limit or a URL is refused", async () => {
    await create({
      reviewUrls: pulls(STORY_REVIEW_URL_LIMITS.perStory),
    });
    const full = await update({
      title: "Renamed",
      addReviewUrls: [pull(99)],
    });
    expect(full.status).toBe(400);
    const invalid = await update({
      title: "Renamed",
      addReviewUrls: [{ type: "other", url: pull(1).url }],
    });
    expect(invalid.status).toBe(400);
    expect((await api("/stories/1")).body.story.title).toBe("Story");
    expect(await savedUrls()).toHaveLength(STORY_REVIEW_URL_LIMITS.perStory);

    // The limit counts what is left after the removal.
    const swapped = await update({
      addReviewUrls: [pull(99)],
      removeReviewUrls: [pull(1).url],
    });
    expect(swapped.status).toBe(200);
  });

  it("refuses replacing the whole list on update", async () => {
    await create();
    const refused = await update({ reviewUrls: [pull(1)] });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain("addReviewUrls");
  });

  it("keeps both URLs added at the same time", async () => {
    await create();
    const results = await Promise.all([
      update({ addReviewUrls: [pull(1)] }),
      update({ addReviewUrls: [pull(2)] }),
    ]);
    expect(results.map((result) => result.status)).toEqual([200, 200]);
    expect((await savedUrls()).sort()).toEqual([pull(1).url, pull(2).url]);

    // Each history entry names only what that request added.
    const added = (
      await env.DB.prepare(
        "SELECT old_value, new_value FROM story_timeline_entries WHERE field_name = 'reviewUrls'",
      ).all<{ old_value: string; new_value: string }>()
    ).results.map((entry) => {
      const before = JSON.parse(entry.old_value) as string[];
      return (JSON.parse(entry.new_value) as string[]).filter(
        (url) => !before.includes(url),
      );
    });
    expect(added.map((urls) => urls.length)).toEqual([1, 1]);
    expect(added.flat().sort()).toEqual([pull(1).url, pull(2).url]);
  });

  it("does not write URLs when the status moved on since it was seen", async () => {
    await create();
    const id = (await api("/stories/1")).body.story.id;
    const repository = new D1StoryRepository(env.DB);
    const batch = env.DB.batch.bind(env.DB);
    // The status leaves and comes back between the checks and the write.
    const racing = new D1StoryRepository({
      ...env.DB,
      prepare: env.DB.prepare.bind(env.DB),
      batch: async (statements: D1PreparedStatement[]) => {
        await env.DB.prepare(
          "UPDATE stories SET status = 'Rejected' WHERE id = ?",
        )
          .bind(id)
          .run();
        await env.DB.prepare(
          "UPDATE stories SET status = 'Unstarted' WHERE id = ?",
        )
          .bind(id)
          .run();
        return batch(statements);
      },
    } as unknown as D1Database);
    const seen = await env.DB.prepare(
      "SELECT status_revision AS revision FROM stories WHERE id = ?",
    )
      .bind(id)
      .first<{ revision: number }>();

    const result = await racing.update({
      projectId,
      id,
      expectedStatus: "Unstarted",
      expectedStatusRevision: seen!.revision,
      addReviewUrls: [{ type: "github", url: pull(1).url }],
    });

    expect(result.isErr()).toBe(true);
    const story = await repository.findById(projectId, id);
    expect(story._unsafeUnwrap()!.reviewUrls).toEqual([]);
  });

  it("does not let concurrent adds pass the limit", async () => {
    await create({ reviewUrls: pulls(STORY_REVIEW_URL_LIMITS.perStory - 1) });
    const results = await Promise.all([
      update({ addReviewUrls: [pull(98)] }),
      update({ addReviewUrls: [pull(99)] }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 400]);
    expect(await savedUrls()).toHaveLength(STORY_REVIEW_URL_LIMITS.perStory);
  });

  it("takes them through the MCP tools, for members of that project only", async () => {
    const userId = (await env.DB.prepare(
      "SELECT user_id FROM project_members WHERE project_id = ?",
    )
      .bind(projectId)
      .first<{ user_id: string }>())!.user_id;
    const call = createMcpToolCaller(() => projectId, userId);

    const created = (
      await call("create_story", {
        title: "Story",
        type: "chore",
        description: "",
        reviewUrls: [pull(1)],
      })
    ).json();
    expect(created.story.reviewUrls).toEqual([pull(1)]);
    const updated = (
      await call("update_story", {
        storyNumber: 1,
        addReviewUrls: [pull(2)],
        removeReviewUrls: [pull(1).url],
      })
    ).json();
    expect(updated.story.reviewUrls).toEqual([pull(2)]);
    expect(
      (await call("get_story", { storyNumber: 1 })).json().story.reviewUrls,
    ).toEqual([pull(2)]);

    const outsider = await call(
      "update_story",
      { storyNumber: 1, addReviewUrls: [pull(3)] },
      { as: "github|outsider" },
    );
    expect(outsider.isError).toBe(true);

    const suspended = await call(
      "update_story",
      { storyNumber: 1, addReviewUrls: [pull(3)] },
      {
        bindings: {
          ...env,
          ENTITLEMENT_MODE: "control-plane",
          PROJECT_WRITE_ENFORCEMENT: "true",
          CONTROL_PLANE: {
            getProjectUsage: async () =>
              projectUsage("read_only", { projectId }),
          },
        } as unknown as McpBindings,
      },
    );
    expect(suspended.text).toContain("PROJECT_SUSPENDED");
    expect(await savedUrls()).toEqual([pull(2).url]);
  });

  it("goes away with its story", async () => {
    await create({ reviewUrls: [pull(1)] });
    const deleted = await SELF.fetch(
      `https://localhost/api/projects/${projectId}/stories/1`,
      { method: "DELETE", headers: await createAuthHeaders() },
    );
    expect(deleted.ok).toBe(true);
    expect(await storyCount()).toBe(0);
    expect(
      await env.DB.prepare(
        "SELECT count(*) AS n FROM story_review_urls",
      ).first(),
    ).toEqual({ n: 0 });
  });
});
