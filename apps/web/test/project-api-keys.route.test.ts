import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createAuthHeaders } from "./helpers/sign-in";
import { resetDatabase } from "./helpers/db";

describe("project api keys management routes", () => {
  beforeEach(async () => {
    await resetDatabase(env.DB);
  });

  const fetchWithAuth = async (
    url: string,
    init: RequestInit = {},
    overrides?: Parameters<typeof createAuthHeaders>[0],
  ) => {
    const headers = new Headers(init.headers);
    // メールは利用者ごとに一意なので、sub を指定したら sub から作る。
    const authHeaders = await createAuthHeaders(
      overrides?.sub
        ? { email: `${overrides.sub}@example.com`, ...overrides }
        : overrides,
    );
    for (const [key, value] of Object.entries(authHeaders)) {
      headers.set(key, value);
    }
    return SELF.fetch(url, { ...init, headers });
  };

  const createProject = async (
    overrides?: Parameters<typeof createAuthHeaders>[0],
  ) => {
    const response = await fetchWithAuth(
      "https://localhost/api/projects",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "API Key Test Project",
          expiresInDays: 90,
        }),
      },
      overrides,
    );
    expect(response.status).toBe(201);
    const payload = (await response.json()) as { project: { id: string } };
    return payload.project.id;
  };

  it("rate limits API key issuance when the limiter denies", async () => {
    const projectId = await createProject();
    const mutable = env as unknown as { API_KEY_RATE_LIMITER?: RateLimit };
    mutable.API_KEY_RATE_LIMITER = {
      limit: async () => ({ success: false }),
    };
    try {
      const response = await fetchWithAuth(
        `https://localhost/api/projects/${projectId}/api-keys`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: "CI Key", expiresInDays: 90 }),
        },
      );
      expect(response.status).toBe(429);
      expect(await response.json()).toMatchObject({ code: "RATE_LIMITED" });
    } finally {
      delete mutable.API_KEY_RATE_LIMITER;
    }
  });

  it("owner can issue an API key", async () => {
    const projectId = await createProject();

    const response = await fetchWithAuth(
      `https://localhost/api/projects/${projectId}/api-keys`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "CI Key",
          scopes: ["story:write"],
          expiresInDays: 90,
        }),
      },
    );

    expect(response.status).toBe(201);
    const body = (await response.json()) as {
      apiKey: {
        id: string;
        name: string;
        keyPrefix: string;
        scopes: string[];
        revokedAt: string | null;
      };
      rawKey: string;
    };
    expect(body.apiKey.name).toBe("CI Key");
    expect(body.apiKey.scopes).toEqual(["story:write"]);
    expect(body.apiKey.revokedAt).toBeNull();
    expect(body.rawKey).toMatch(/^sk_[0-9a-f]{64}$/);
  });

  it("non-member user cannot issue an API key", async () => {
    const ownerSub = "owner-user-id";
    const otherSub = "other-user-id";

    const projectId = await createProject({ sub: ownerSub });

    // Other user (not a member) tries to issue API key
    const response = await fetchWithAuth(
      `https://localhost/api/projects/${projectId}/api-keys`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Other Key",
          scopes: ["story:write"],
          expiresInDays: 90,
        }),
      },
      { sub: otherSub },
    );

    expect(response.status).toBe(403);
  });

  it("member (non-owner) cannot issue an API key", async () => {
    const ownerSub = "owner-user-id";
    const memberSub = "member-user-id";

    const projectId = await createProject({ sub: ownerSub });

    // Owner invites member by userId
    const inviteResponse = await fetchWithAuth(
      `https://localhost/api/projects/${projectId}/invitations`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId: memberSub, role: "member" }),
      },
      { sub: ownerSub },
    );
    expect(inviteResponse.status).toBe(201);
    const invitePayload = (await inviteResponse.json()) as {
      invitation: { id: string };
    };

    // Member accepts invitation
    await fetchWithAuth(
      `https://localhost/api/projects/${projectId}/invitations/${invitePayload.invitation.id}/accept`,
      { method: "POST" },
      { sub: memberSub },
    );

    // Member tries to issue API key
    const response = await fetchWithAuth(
      `https://localhost/api/projects/${projectId}/api-keys`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Member Key",
          scopes: ["story:write"],
          expiresInDays: 90,
        }),
      },
      { sub: memberSub },
    );

    expect(response.status).toBe(403);
  });

  it("owner can list API keys", async () => {
    const projectId = await createProject();

    // Issue a key first
    await fetchWithAuth(
      `https://localhost/api/projects/${projectId}/api-keys`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "Listed Key",
          scopes: ["story:write"],
          expiresInDays: 90,
        }),
      },
    );

    const response = await fetchWithAuth(
      `https://localhost/api/projects/${projectId}/api-keys`,
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      apiKeys: Array<{ id: string; name: string }>;
    };
    expect(Array.isArray(body.apiKeys)).toBe(true);
    expect(body.apiKeys.length).toBeGreaterThan(0);
    expect(body.apiKeys[0]).not.toHaveProperty("rawKey");
    expect(body.apiKeys.some((k) => k.name === "Listed Key")).toBe(true);
  });

  it("owner can revoke an API key and it leaves the list", async () => {
    const projectId = await createProject();
    const issue = async (name: string) => {
      const response = await fetchWithAuth(
        `https://localhost/api/projects/${projectId}/api-keys`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name,
            scopes: ["story:write"],
            expiresInDays: 90,
          }),
        },
      );
      const body = (await response.json()) as { apiKey: { id: string } };
      return body.apiKey.id;
    };
    const revokedId = await issue("To Revoke");
    const activeId = await issue("Still Active");

    const revokeResponse = await fetchWithAuth(
      `https://localhost/api/projects/${projectId}/api-keys/${revokedId}`,
      { method: "DELETE" },
    );
    expect(revokeResponse.status).toBe(200);

    const listResponse = await fetchWithAuth(
      `https://localhost/api/projects/${projectId}/api-keys`,
    );
    const body = (await listResponse.json()) as {
      apiKeys: Array<{ id: string }>;
    };
    expect(body.apiKeys.map((k) => k.id)).toEqual([activeId]);
  });
});
