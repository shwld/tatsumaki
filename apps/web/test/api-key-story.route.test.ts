import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { resetDatabase } from "./helpers/db";
import { createDb } from "../src/infrastructure/db/client";
import { usersTable } from "../src/infrastructure/db/schema";
import { eq } from "drizzle-orm";

describe("api-key story route", () => {
  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
  });

  const fetchWithAuth = async (
    url: string,
    init: RequestInit = {},
    overrides?: Parameters<typeof createAuthHeaders>[0],
  ) => {
    const headers = new Headers(init.headers);
    const authHeaders = await createAuthHeaders(overrides);
    for (const [key, value] of Object.entries(authHeaders)) {
      headers.set(key, value);
    }
    return SELF.fetch(url, { ...init, headers });
  };

  const createProject = async () => {
    const response = await fetchWithAuth("https://localhost/api/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "API Key Story Test", expiresInDays: 90 }),
    });
    expect(response.status).toBe(201);
    const payload = (await response.json()) as { project: { id: string } };
    return payload.project.id;
  };

  const createStory = async (projectId: string) => {
    const response = await fetchWithAuth(
      `https://localhost/api/projects/${projectId}/stories`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "API key test story",
          type: "feature",
          description: "test",
        }),
      },
    );
    expect(response.status).toBe(201);
    const payload = (await response.json()) as {
      story: { id: string; storyNumber: number };
    };
    return payload.story;
  };

  const issueApiKey = async (
    projectId: string,
    scopes: string[] = ["story:write"],
  ) => {
    const response = await fetchWithAuth(
      `https://localhost/api/projects/${projectId}/api-keys`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Test Key", scopes, expiresInDays: 90 }),
      },
    );
    expect(response.status).toBe(201);
    const payload = (await response.json()) as {
      apiKey: { id: string };
      rawKey: string;
    };
    return payload;
  };

  it("valid story:write key can PATCH a story", async () => {
    const projectId = await createProject();
    const story = await createStory(projectId);
    const { rawKey } = await issueApiKey(projectId, ["story:write"]);

    const response = await SELF.fetch(
      `https://localhost/api-key/v1/projects/${projectId}/stories/${story.storyNumber}`,
      {
        method: "PATCH",
        headers: {
          "X-Api-Key": rawKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Updated via API key" }),
      },
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { story: { title: string } };
    expect(body.story.title).toBe("Updated via API key");
  });

  it("story:write key can add a blocker but a key without it cannot", async () => {
    const projectId = await createProject();
    const blocking = await createStory(projectId);
    const blocked = await createStory(projectId);
    const writer = await issueApiKey(projectId, ["story:write"]);
    const reader = await issueApiKey(projectId, ["artifact:read"]);
    const blockersUrl = `https://localhost/api-key/v1/projects/${projectId}/stories/${blocked.storyNumber}/blockers`;
    const body = JSON.stringify({
      relation: "blockedBy",
      targetStoryId: String(blocking.storyNumber),
    });

    const denied = await SELF.fetch(blockersUrl, {
      method: "POST",
      headers: {
        "X-Api-Key": reader.rawKey,
        "content-type": "application/json",
      },
      body,
    });
    expect(denied.status).toBe(403);

    const added = await SELF.fetch(blockersUrl, {
      method: "POST",
      headers: {
        "X-Api-Key": writer.rawKey,
        "content-type": "application/json",
      },
      body,
    });
    expect(added.status).toBe(200);
    expect(await added.json()).toEqual(
      expect.objectContaining({
        changed: true,
        story: expect.objectContaining({ isBlocked: true }),
      }),
    );
  });

  it("unknown key returns 401", async () => {
    const projectId = await createProject();
    const story = await createStory(projectId);

    const response = await SELF.fetch(
      `https://localhost/api-key/v1/projects/${projectId}/stories/${story.storyNumber}`,
      {
        method: "PATCH",
        headers: {
          "X-Api-Key": "sk_fakefakefakefake",
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Should fail" }),
      },
    );

    expect(response.status).toBe(401);
  });

  it("revoked key returns 401", async () => {
    const projectId = await createProject();
    const story = await createStory(projectId);
    const { apiKey, rawKey } = await issueApiKey(projectId, ["story:write"]);

    // Revoke the key
    await fetchWithAuth(
      `https://localhost/api/projects/${projectId}/api-keys/${apiKey.id}`,
      { method: "DELETE" },
    );

    const response = await SELF.fetch(
      `https://localhost/api-key/v1/projects/${projectId}/stories/${story.storyNumber}`,
      {
        method: "PATCH",
        headers: {
          "X-Api-Key": rawKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Should fail after revoke" }),
      },
    );

    expect(response.status).toBe(401);
  });

  it("story:read key cannot PATCH (403 - scope mismatch)", async () => {
    const projectId = await createProject();
    const story = await createStory(projectId);
    const { rawKey } = await issueApiKey(projectId, ["story:read"]);

    const response = await SELF.fetch(
      `https://localhost/api-key/v1/projects/${projectId}/stories/${story.storyNumber}`,
      {
        method: "PATCH",
        headers: {
          "X-Api-Key": rawKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Should fail" }),
      },
    );

    expect(response.status).toBe(403);
  });

  it("key issued for project A cannot edit stories in project B (403)", async () => {
    const projectAId = await createProject();
    const projectBId = await createProject();
    const storyB = await createStory(projectBId);
    const { rawKey } = await issueApiKey(projectAId, ["story:write"]);

    const response = await SELF.fetch(
      `https://localhost/api-key/v1/projects/${projectBId}/stories/${storyB.storyNumber}`,
      {
        method: "PATCH",
        headers: {
          "X-Api-Key": rawKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Should fail - wrong project" }),
      },
    );

    expect(response.status).toBe(403);
  });

  it("rejects a key whose owner is blocked with ACCOUNT_BLOCKED", async () => {
    const projectId = await createProject();
    const story = await createStory(projectId);
    const { rawKey } = await issueApiKey(projectId, ["story:write"]);
    await createDb(env.DB)
      .update(usersTable)
      .set({ accessStatus: "blocked" })
      .where(eq(usersTable.id, "github|test-user"));

    const response = await SELF.fetch(
      `https://localhost/api-key/v1/projects/${projectId}/stories/${story.storyNumber}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json", "X-Api-Key": rawKey },
        body: JSON.stringify({ title: "nope" }),
      },
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "ACCOUNT_BLOCKED" });
  });

  it("missing X-Api-Key returns 401", async () => {
    const projectId = await createProject();
    const story = await createStory(projectId);

    const response = await SELF.fetch(
      `https://localhost/api-key/v1/projects/${projectId}/stories/${story.storyNumber}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "Should fail" }),
      },
    );

    expect(response.status).toBe(401);
  });
});
