import { SELF, env } from "cloudflare:test";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { createDb } from "../src/infrastructure/db/client";
import { projectApiKeysTable } from "../src/infrastructure/db/schema/project-api-keys";
import { projectMembersTable } from "../src/infrastructure/db/schema/project-members";
import { usersTable } from "../src/infrastructure/db/schema/users";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { resetDatabase } from "./helpers/db";

const ALL_SCOPES = [
  "cli",
  "story:read",
  "story:write",
  "artifact:read",
  "artifact:write",
];
const API = "https://localhost/programmatic-api/v1";

type IssuedKey = {
  apiKey: {
    id: string;
    ownerUserId: string;
    createdAt: string;
    expiresAt: string;
  };
  rawKey: string;
};

describe("programmatic API with a project API key", () => {
  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
  });

  const webFetch = async (path: string, method = "GET", body?: unknown) =>
    SELF.fetch(`https://localhost/api${path}`, {
      method,
      headers: {
        ...(await createAuthHeaders()),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const createProject = async () => {
    const response = await webFetch("/projects", "POST", { name: "Keys" });
    expect(response.status).toBe(201);
    const payload = (await response.json()) as { project: { id: string } };
    return payload.project.id;
  };

  const createStory = async (projectId: string) => {
    const response = await webFetch(`/projects/${projectId}/stories`, "POST", {
      title: "Story",
      type: "feature",
      description: "test",
    });
    expect(response.status).toBe(201);
    const payload = (await response.json()) as {
      story: { storyNumber: number };
    };
    return payload.story.storyNumber;
  };

  const issueKey = async (projectId: string, scopes = ALL_SCOPES) => {
    const response = await webFetch(`/projects/${projectId}/api-keys`, "POST", {
      name: "Cloud agent",
      scopes,
      expiresInDays: 90,
    });
    expect(response.status).toBe(201);
    return (await response.json()) as IssuedKey;
  };

  const keyFetch = (
    rawKey: string,
    path: string,
    method = "GET",
    body?: unknown,
  ) =>
    SELF.fetch(`${API}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${rawKey}`,
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const setup = async (scopes?: string[]) => {
    const projectId = await createProject();
    const storyNumber = await createStory(projectId);
    const key = await issueKey(projectId, scopes);
    const stories = `/projects/${projectId}/stories`;
    return {
      projectId,
      key,
      stories,
      story: `${stories}/${storyNumber}`,
    };
  };

  const expectStatus = async (
    response: Promise<Response>,
    status: number,
    error?: string,
  ) => {
    const actual = await response;
    expect(actual.status).toBe(status);
    if (error) expect(await actual.json()).toMatchObject({ error });
  };

  it("lists, reads and updates stories and records the key name", async () => {
    const { projectId, key, stories, story } = await setup();

    await expectStatus(keyFetch(key.rawKey, stories), 200);
    await expectStatus(keyFetch(key.rawKey, story), 200);
    await expectStatus(
      keyFetch(key.rawKey, story, "PATCH", { title: "Renamed" }),
      200,
    );
    await expectStatus(keyFetch(key.rawKey, "/whoami"), 200);
    await expectStatus(keyFetch(key.rawKey, "/version"), 200);

    const history = await webFetch(`/projects/${projectId}/history`);
    expect(history.status).toBe(200);
    expect(await history.text()).toContain("API Key: Cloud agent");

    const rows = await createDb(env.DB)
      .select()
      .from(projectApiKeysTable)
      .where(eq(projectApiKeysTable.id, key.apiKey.id));
    expect(rows[0]?.lastUsedAt).not.toBeNull();
  });

  it("refuses another project, even one the issuer belongs to", async () => {
    const { key } = await setup();
    const other = await createProject();

    await expectStatus(keyFetch(key.rawKey, `/projects/${other}/stories`), 403);
    await expectStatus(
      keyFetch(key.rawKey, `/projects/${other}/stories`, "POST", {}),
      403,
    );
    await expectStatus(keyFetch(key.rawKey, `/projects/${other}`), 403);
    await expectStatus(
      keyFetch(key.rawKey, `/projects/${other}/artifacts`),
      404,
    );
  });

  it("requires story:read to read and story:write to write", async () => {
    const writer = await setup(["cli", "story:write"]);
    await expectStatus(
      keyFetch(writer.key.rawKey, writer.stories),
      403,
      "Forbidden: insufficient scope",
    );

    const reader = await issueKey(writer.projectId, ["cli", "story:read"]);
    await expectStatus(keyFetch(reader.rawKey, writer.story), 200);
    await expectStatus(
      keyFetch(reader.rawKey, writer.story, "PATCH", { title: "No" }),
      403,
      "Forbidden: insufficient scope",
    );
  });

  it("requires artifact scopes for artifacts and their uploads", async () => {
    const { projectId, key } = await setup([
      "cli",
      "story:read",
      "story:write",
    ]);
    const artifacts = `/projects/${projectId}/artifacts`;
    const uploads = `/projects/${projectId}/artifact-uploads`;
    const writes = [
      ["POST", uploads],
      ["PUT", `${uploads}/session/files/index.html`],
      ["POST", `${uploads}/session/finalize`],
    ] as const;

    await expectStatus(keyFetch(key.rawKey, artifacts), 403);
    for (const [method, path] of writes) {
      await expectStatus(
        keyFetch(key.rawKey, path, method, {}),
        403,
        "Forbidden: insufficient scope",
      );
    }

    const reader = await issueKey(projectId, ["cli", "artifact:read"]);
    await expectStatus(keyFetch(reader.rawKey, artifacts), 200);
    await expectStatus(
      keyFetch(reader.rawKey, uploads, "POST", {}),
      403,
      "Forbidden: insufficient scope",
    );

    // An empty body is rejected by the handler, so the key got past the scope.
    const writer = await issueKey(projectId, ["cli", "artifact:write"]);
    await expectStatus(keyFetch(writer.rawKey, uploads, "POST", {}), 400);

    const other = await createProject();
    await expectStatus(
      keyFetch(writer.rawKey, `/projects/${other}/artifact-uploads`, "POST"),
      404,
    );
  });

  it("does not widen keys without the cli scope", async () => {
    const { projectId, key, stories, story } = await setup([
      "story:read",
      "story:write",
    ]);

    await expectStatus(keyFetch(key.rawKey, stories), 401);
    await expectStatus(keyFetch(key.rawKey, "/whoami"), 401);
    const legacyRoute = await SELF.fetch(
      `https://localhost/api-key/v1/projects/${projectId}/stories/${story.split("/").pop()}`,
      {
        method: "PATCH",
        headers: {
          "X-Api-Key": key.rawKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({ title: "Still works" }),
      },
    );
    expect(legacyRoute.status).toBe(200);
  });

  it("refuses an expired key on both key routes", async () => {
    const { projectId, key, stories } = await setup();
    await createDb(env.DB)
      .update(projectApiKeysTable)
      .set({ expiresAt: new Date(Date.now() - 1000).toISOString() })
      .where(eq(projectApiKeysTable.id, key.apiKey.id));

    await expectStatus(keyFetch(key.rawKey, stories), 401);
    const legacyRoute = await SELF.fetch(
      `https://localhost/api-key/v1/projects/${projectId}/artifacts`,
      { headers: { "X-Api-Key": key.rawKey } },
    );
    expect(legacyRoute.status).toBe(401);
  });

  it("refuses a revoked key", async () => {
    const { projectId, key, stories } = await setup();
    const revoked = await webFetch(
      `/projects/${projectId}/api-keys/${key.apiKey.id}`,
      "DELETE",
    );
    expect(revoked.status).toBe(200);

    await expectStatus(keyFetch(key.rawKey, stories), 401);
  });

  it("refuses a key whose issuer is blocked", async () => {
    const { key, stories } = await setup();
    await createDb(env.DB)
      .update(usersTable)
      .set({ accessStatus: "blocked" })
      .where(eq(usersTable.id, key.apiKey.ownerUserId));

    await expectStatus(keyFetch(key.rawKey, stories), 403);
  });

  it("follows the issuer's current membership", async () => {
    const { projectId, key, stories, story } = await setup();
    const membership = and(
      eq(projectMembersTable.projectId, projectId),
      eq(projectMembersTable.userId, key.apiKey.ownerUserId),
    );
    await createDb(env.DB)
      .update(projectMembersTable)
      .set({ role: "viewer" })
      .where(membership);
    await expectStatus(keyFetch(key.rawKey, stories), 200);
    await expectStatus(
      keyFetch(key.rawKey, story, "PATCH", { title: "No" }),
      403,
    );

    await createDb(env.DB).delete(projectMembersTable).where(membership);
    await expectStatus(keyFetch(key.rawKey, stories), 403);
    await expectStatus(keyFetch(key.rawKey, "/whoami"), 403);
  });

  it("is not accepted by MCP, and unknown bearers stay invalid", async () => {
    const { key, stories } = await setup();
    const mcp = await SELF.fetch("https://localhost/programmatic-api/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key.rawKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(mcp.status).toBe(401);

    for (const bearer of [`sk_${"0".repeat(64)}`, "not-a-token"]) {
      const response = await keyFetch(bearer, stories);
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain(
        "invalid_token",
      );
    }
  });

  it("issues only keys that expire", async () => {
    const projectId = await createProject();
    for (const expiresInDays of [undefined, null, 0, 31, "90"]) {
      const response = await webFetch(
        `/projects/${projectId}/api-keys`,
        "POST",
        { name: "No expiry", scopes: ["cli"], expiresInDays },
      );
      expect(response.status).toBe(400);
    }

    const { apiKey } = await issueKey(projectId);
    const days =
      (Date.parse(apiKey.expiresAt) - Date.parse(apiKey.createdAt)) /
      86_400_000;
    expect(Math.round(days)).toBe(90);
  });
});
