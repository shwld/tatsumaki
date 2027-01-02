import { SELF, env } from "cloudflare:test";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { ulid } from "ulid";
import { createDb } from "../src/infrastructure/db/client";
import { iterationsTable } from "../src/infrastructure/db/schema/iterations";
import { projectMembersTable } from "../src/infrastructure/db/schema/project-members";
import { createAuthHeaders } from "./helpers/sign-in";
import {
  decisionRedirect,
  issueAccessToken,
  submitConsent,
} from "./helpers/cli-auth";
import { resetDatabase } from "./helpers/db";
import { createSessionHeaders } from "./helpers/sign-in";
import { projectUsage } from "./helpers/project-usage";
import { handleMcpRequest } from "../src/presentation/routes/mcp";

type ClientRegistrationResponse = {
  client_id?: string;
};

type TokenResponse = {
  access_token?: string;
};

describe("MCP OAuth", () => {
  beforeEach(async () => {
    await resetDatabase(env.DB);
    await clearOAuthKv();
  });

  it("rate-limits anonymous client registration by IP", async () => {
    const seen: string[] = [];
    const mutable = env as unknown as {
      OAUTH_REGISTER_RATE_LIMITER?: RateLimit;
    };
    mutable.OAUTH_REGISTER_RATE_LIMITER = {
      limit: async ({ key }) => {
        seen.push(key);
        return { success: false };
      },
    };
    try {
      const response = await SELF.fetch("https://localhost/oauth/register", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "cf-connecting-ip": "203.0.113.7",
        },
        body: JSON.stringify({
          client_name: "Anon",
          redirect_uris: ["https://claude.example/callback"],
          token_endpoint_auth_method: "none",
        }),
      });
      expect(response.status).toBe(429);
      expect(seen).toEqual(["ip:203.0.113.7"]);
    } finally {
      delete mutable.OAUTH_REGISTER_RATE_LIMITER;
    }
  });

  it("exposes OAuth metadata and challenges unauthenticated MCP requests", async () => {
    const metadataResponse = await SELF.fetch(
      "https://localhost/.well-known/oauth-authorization-server",
    );

    expect(metadataResponse.status).toBe(200);
    await expect(metadataResponse.json()).resolves.toMatchObject({
      issuer: "https://localhost",
      authorization_endpoint: "https://localhost/oauth/authorize",
      token_endpoint: "https://localhost/oauth/token",
      registration_endpoint: "https://localhost/oauth/register",
      scopes_supported: ["mcp"],
      code_challenge_methods_supported: ["S256"],
      client_id_metadata_document_supported: true,
      token_endpoint_auth_methods_supported: expect.arrayContaining(["none"]),
    });

    const protectedResourceResponse = await SELF.fetch(
      "https://localhost/.well-known/oauth-protected-resource/programmatic-api/mcp",
    );

    expect(protectedResourceResponse.status).toBe(200);
    await expect(protectedResourceResponse.json()).resolves.toMatchObject({
      resource: "https://localhost/programmatic-api/mcp",
      authorization_servers: ["https://localhost"],
      scopes_supported: ["mcp"],
      resource_name: "tatsumaki API",
    });

    const response = await SELF.fetch(
      "https://localhost/programmatic-api/mcp",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "tools",
          method: "tools/list",
          params: {},
        }),
      },
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(
      `resource_metadata="https://localhost/.well-known/oauth-protected-resource/programmatic-api/mcp"`,
    );
  });

  describe("authorization consent", () => {
    async function buildAuthorizeUrl() {
      const clientId = await registerClient();
      const url = new URL("https://localhost/oauth/authorize");
      url.searchParams.set("response_type", "code");
      url.searchParams.set("client_id", clientId);
      url.searchParams.set("redirect_uri", "https://claude.example/callback");
      url.searchParams.set("scope", "mcp");
      url.searchParams.set("state", "state-consent");
      url.searchParams.set(
        "code_challenge",
        await createCodeChallenge("test-verifier-123456789"),
      );
      url.searchParams.set("code_challenge_method", "S256");
      return url;
    }

    async function loadNonce(
      url: URL,
      identity?: Parameters<typeof createAuthHeaders>[0],
    ) {
      const page = await SELF.fetch(url, {
        headers: await createAuthHeaders(identity),
        redirect: "manual",
      });
      expect(page.status).toBe(200);
      const html = await page.text();
      expect(html).toContain("Claude Code");
      return /name="nonce" value="([^"]+)"/.exec(html)?.[1] ?? "";
    }

    async function postDecision(
      fields: Record<string, string>,
      options: {
        origin?: string;
        identity?: Parameters<typeof createAuthHeaders>[0];
      } = {},
    ) {
      return SELF.fetch("https://localhost/oauth/authorize", {
        method: "POST",
        headers: {
          ...(await createAuthHeaders(options.identity)),
          origin: options.origin ?? "https://localhost",
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams(fields).toString(),
        redirect: "manual",
      });
    }

    it("accepts tatsumakis own session on the consent page", async () => {
      const url = await buildAuthorizeUrl();
      const response = await SELF.fetch(url, {
        headers: await createSessionHeaders(),
        redirect: "manual",
      });
      expect(response.status).toBe(200);
      expect(await response.text()).toContain("Claude Code");
    });

    it("returns the extended session cookie from the consent page", async () => {
      const url = await buildAuthorizeUrl();
      const headers = await createSessionHeaders();
      await env.DB.prepare(
        "UPDATE auth_sessions SET expires_at = expires_at - ?, updated_at = updated_at - ?",
      )
        .bind(2 * 86_400_000, 2 * 86_400_000)
        .run();

      const response = await SELF.fetch(url, { headers, redirect: "manual" });

      expect(response.status).toBe(200);
      expect(response.headers.get("set-cookie")).toContain(
        "__Host-tm_session=",
      );
    });

    it("shows the consent page without issuing a code", async () => {
      const url = await buildAuthorizeUrl();
      const response = await SELF.fetch(url, {
        headers: await createAuthHeaders(),
        redirect: "manual",
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("x-frame-options")).toBe("DENY");
      expect(response.headers.get("referrer-policy")).toBe("same-origin");
      expect(response.headers.get("content-security-policy")).toContain(
        "form-action 'self';",
      );
      expect(response.headers.get("location")).toBeNull();
    });

    it("redirects with access_denied and no code when denied", async () => {
      const response = await submitConsent(await buildAuthorizeUrl(), "deny");
      expect(response.status).toBe(200);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("content-security-policy")).toContain(
        "form-action 'none';",
      );
      const redirect = await decisionRedirect(response);
      expect(redirect?.origin).toBe("https://claude.example");
      expect(redirect?.searchParams.get("error")).toBe("access_denied");
      expect(redirect?.searchParams.get("state")).toBe("state-consent");
      expect(redirect?.searchParams.get("code")).toBeNull();
    });

    it("rejects unsupported scopes before showing the consent page", async () => {
      const url = await buildAuthorizeUrl();
      for (const scope of ["mcp admin", "constructor"]) {
        url.searchParams.set("scope", scope);
        const response = await SELF.fetch(url, {
          headers: await createAuthHeaders(),
          redirect: "manual",
        });
        expect(response.status).toBe(302);
        const redirect = new URL(response.headers.get("location") ?? "");
        expect(redirect.origin).toBe("https://claude.example");
        expect(redirect.searchParams.get("error")).toBe("invalid_scope");
        expect(redirect.searchParams.get("state")).toBe("state-consent");
      }
    });

    it("rejects invalid authorize requests on the consent page", async () => {
      const url = await buildAuthorizeUrl();
      url.searchParams.set("redirect_uri", "https://evil.example/callback");
      const response = await SELF.fetch(url, {
        headers: await createAuthHeaders(),
        redirect: "manual",
      });
      expect(response.status).toBe(400);
    });

    it("rejects missing, cross-origin, replayed and other-user decisions", async () => {
      const url = await buildAuthorizeUrl();

      expect((await postDecision({ decision: "approve" })).status).toBe(400);
      expect(
        (await postDecision({ nonce: "unknown", decision: "approve" })).status,
      ).toBe(400);

      const crossOriginNonce = await loadNonce(url);
      expect(
        (
          await postDecision(
            { nonce: crossOriginNonce, decision: "approve" },
            { origin: "https://evil.example" },
          )
        ).status,
      ).toBe(403);

      const otherUser = {
        sub: "github|other-user",
        email: "other@example.com",
      };
      const stolenNonce = await loadNonce(url);
      expect(
        (
          await postDecision(
            { nonce: stolenNonce, decision: "approve" },
            { identity: otherUser },
          )
        ).status,
      ).toBe(403);
      expect(
        (await postDecision({ nonce: stolenNonce, decision: "approve" }))
          .status,
      ).toBe(400);

      const nonce = await loadNonce(url);
      const approved = await postDecision({ nonce, decision: "approve" });
      expect(
        (await decisionRedirect(approved))?.searchParams.get("code"),
      ).toBeTruthy();
      expect((await postDecision({ nonce, decision: "approve" })).status).toBe(
        400,
      );
    });
  });

  describe("concurrent consent decisions", () => {
    it("issues an authorization code once for simultaneous approvals of one nonce", async () => {
      const clientId = await registerClient();
      const url = new URL("https://localhost/oauth/authorize");
      url.searchParams.set("response_type", "code");
      url.searchParams.set("client_id", clientId);
      url.searchParams.set("redirect_uri", "https://claude.example/callback");
      url.searchParams.set("scope", "mcp");
      url.searchParams.set("state", "state-concurrent");
      url.searchParams.set(
        "code_challenge",
        await createCodeChallenge("test-verifier-123456789"),
      );
      url.searchParams.set("code_challenge_method", "S256");
      const headers = await createAuthHeaders();
      const page = await SELF.fetch(url, { headers, redirect: "manual" });
      const nonce = /name="nonce" value="([^"]+)"/.exec(await page.text())?.[1];
      expect(nonce).toBeTruthy();

      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          SELF.fetch("https://localhost/oauth/authorize", {
            method: "POST",
            headers: {
              ...headers,
              origin: "https://localhost",
              "content-type": "application/x-www-form-urlencoded",
            },
            body: new URLSearchParams({
              nonce: nonce ?? "",
              decision: "approve",
            }).toString(),
            redirect: "manual",
          }),
        ),
      );
      const redirects = await Promise.all(responses.map(decisionRedirect));
      expect(redirects.filter((r) => r?.searchParams.has("code"))).toHaveLength(
        1,
      );
      expect(responses.filter((r) => r.status === 400)).toHaveLength(4);
    });
  });

  it("authorizes via Access and scopes list_stories to the authenticated user", async () => {
    const ownProjectId = await createProject("Alpha Project");
    await createStory(ownProjectId, "Visible story");

    const otherProjectId = await createProject("Hidden Project", {
      sub: "github|other-user",
      email: "other@example.com",
    });
    await createStory(otherProjectId, "Hidden story", {
      authOverrides: {
        sub: "github|other-user",
        email: "other@example.com",
      },
    });

    const accessToken = await issueMcpAccessToken();

    const toolsListResponse = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "tools",
      method: "tools/list",
      params: {},
    });

    expect(toolsListResponse.status).toBe(200);

    const ownStoriesResponse = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "own-stories",
      method: "tools/call",
      params: {
        name: "list_stories",
        arguments: {
          projectId: ownProjectId,
        },
      },
    });

    expect(ownStoriesResponse.status).toBe(200);
    const ownStoriesPayload = (await parseMcpResult(ownStoriesResponse)) as {
      result?: {
        content?: Array<{ text?: string }>;
      };
    };
    const ownStoriesText = ownStoriesPayload.result?.content?.[0]?.text;
    expect(ownStoriesText).toBeTruthy();
    expect(JSON.parse(ownStoriesText ?? "")).toEqual({
      stories: [
        expect.objectContaining({
          title: "Visible story",
          status: "Unstarted",
          isIcebox: false,
          storyPoint: null,
          type: "feature",
        }),
      ],
    });

    const hiddenStoriesResponse = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "hidden-stories",
      method: "tools/call",
      params: {
        name: "list_stories",
        arguments: {
          projectId: otherProjectId,
        },
      },
    });

    expect(hiddenStoriesResponse.status).toBe(200);
    const hiddenStoriesPayload = (await parseMcpResult(
      hiddenStoriesResponse,
    )) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(hiddenStoriesPayload.result?.isError).toBe(true);
    expect(hiddenStoriesPayload.result?.content?.[0]?.text).toContain(
      "You do not have access to this project.",
    );
  });

  it("returns the authorized user with the same fields as whoami", async () => {
    await createProject("Alpha Project");
    await createProject("Hidden Project", {
      sub: "github|other-user",
      email: "other@example.com",
    });
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "current-user",
      method: "tools/call",
      params: { name: "get_current_user", arguments: {} },
    });
    const whoami = await SELF.fetch(
      "https://localhost/programmatic-api/v1/whoami",
      {
        headers: {
          authorization: `Bearer ${await issueAccessToken()}`,
        },
      },
    );

    const body = (await parseMcpResult(response)) as {
      result: { isError?: boolean; content: { text: string }[] };
    };
    expect(body.result.isError).not.toBe(true);
    const currentUser = JSON.parse(body.result.content[0]!.text);
    expect(currentUser).toEqual({
      id: "github|test-user",
      email: "tester@example.com",
      displayName: expect.any(String),
    });
    expect(whoami.status).toBe(200);
    expect(currentUser).toEqual(await whoami.json());
  });

  it("gives clients the decision guidance as instructions and tool descriptions", async () => {
    const accessToken = await issueMcpAccessToken();

    const initialized = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "initialize",
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "test", version: "0.0.0" },
      },
    });
    const { result: server } = (await parseMcpResult(initialized)) as {
      result: { instructions?: string };
    };
    for (const point of [
      'list_decisions with status "answered"',
      "acknowledge_decision",
      "create_story_comment",
      "request_decision",
      "same story has an open decision",
      "cancel_decision",
      "leave the others unacknowledged",
      "only asked to read",
      "permission or action",
      "also when you ask them in a chat or on a card",
      "put several things to confirm into one decision",
      "Do not request one for acceptance",
      "call get_decision before you close it",
      "do not cancel it",
      "ask the person which holds",
      "never secrets, credentials or private answers",
      "5, 10, 30 and 60 minutes, then 2, 6 and 12 hours after requesting",
      "cancel the remaining checks",
      "If there is still no answer at 12 hours, stop checking",
    ]) {
      expect(server.instructions).toContain(point);
    }

    const listed = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "tools",
      method: "tools/list",
      params: {},
    });
    const { result } = (await parseMcpResult(listed)) as {
      result: { tools: { name: string; description: string }[] };
    };
    const descriptionOf = (name: string) =>
      result.tools.find((tool) => tool.name === name)?.description;
    expect(descriptionOf("request_decision")).toContain(
      "choices that can be undone",
    );
    expect(descriptionOf("request_decision")).toContain(
      "also when you ask them in a chat or on a card",
    );
    expect(descriptionOf("request_decision")).toContain(
      "already has an open decision",
    );
    expect(descriptionOf("request_decision")).toContain("stop that story");
    expect(descriptionOf("list_decisions")).toContain(
      "every time you start working",
    );
    expect(descriptionOf("acknowledge_decision")).toContain(
      "create_story_comment",
    );
    expect(descriptionOf("cancel_decision")).toContain(
      "Do not leave such a decision open",
    );
    expect(descriptionOf("update_story_status")).toContain(
      "ACCEPTANCE_REQUIRES_HUMAN",
    );
  });

  it("annotates every MCP tool with a title and a read-only or destructive hint", async () => {
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "tools",
      method: "tools/list",
      params: {},
    });

    expect(response.status).toBe(200);
    const body = (await parseMcpResult(response)) as {
      result: {
        tools: {
          name: string;
          title?: string;
          annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
        }[];
      };
    };
    const tools = body.result.tools;

    for (const tool of tools) {
      expect(tool.title, tool.name).toBeTruthy();
      expect(
        tool.annotations?.readOnlyHint === true ||
          tool.annotations?.destructiveHint === true,
        tool.name,
      ).toBe(true);
    }
    expect(
      tools
        .filter((tool) => tool.annotations?.readOnlyHint === true)
        .map((tool) => tool.name)
        .sort(),
    ).toEqual([
      "get_artifact",
      "get_artifact_version",
      "get_current_user",
      "get_decision",
      "get_label_deletion_impact",
      "get_label_epic",
      "get_label_epic_progress",
      "get_project",
      "get_story",
      "get_story_map",
      "list_artifact_versions",
      "list_artifacts",
      "list_decisions",
      "list_epic_progress",
      "list_epics",
      "list_labels",
      "list_stories",
      "list_story_comments",
      "list_story_maps",
      "read_artifact_file",
    ]);
    expect(
      tools
        .filter((tool) => tool.annotations?.destructiveHint === true)
        .map((tool) => tool.name)
        .sort(),
    ).toEqual([
      "acknowledge_decision",
      "add_story_map_activity",
      "add_story_map_card",
      "add_story_map_slice",
      "add_story_map_task",
      "archive_artifact",
      "archive_story",
      "archive_story_map",
      "block_story",
      "cancel_decision",
      "create_artifact",
      "create_label",
      "create_story",
      "create_story_comment",
      "create_story_from_story_map_card",
      "create_story_map",
      "delete_story_map_activity",
      "delete_story_map_card",
      "delete_story_map_slice",
      "delete_story_map_task",
      "disable_label_epic",
      "enable_label_epic",
      "move_story_map_activity",
      "move_story_map_card",
      "move_story_map_slice",
      "move_story_map_task",
      "publish_artifact_version",
      "rename_story_map_activity",
      "rename_story_map_slice",
      "rename_story_map_task",
      "reorder_stories",
      "request_decision",
      "restore_story_map",
      "set_story_map_card_story",
      "unarchive_artifact",
      "unarchive_story",
      "unassign_story_iteration",
      "unblock_story",
      "update_artifact",
      "update_label_epic_plan",
      "update_story",
      "update_story_map",
      "update_story_map_card",
      "update_story_status",
    ]);
  });

  it("creates a story through create_story and returns the created story details", async () => {
    const projectId = await createProject("Story Project");
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "create-story",
      method: "tools/call",
      params: {
        name: "create_story",
        arguments: {
          projectId,
          title: "Add MCP creation",
          type: "feature",
          description: "Create a story from an MCP client",
        },
      },
    });

    expect(response.status).toBe(200);
    const payload = (await parseMcpResult(response)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(payload.result?.isError).not.toBe(true);

    const text = payload.result?.content?.[0]?.text;
    expect(text).toBeTruthy();
    expect(JSON.parse(text ?? "")).toMatchObject({
      story: {
        id: expect.any(String),
        storyNumber: 1,
        title: "Add MCP creation",
        status: "Unstarted",
        isIcebox: false,
        storyPoint: null,
        type: "feature",
      },
    });

    const storiesResponse = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "list-created-story",
      method: "tools/call",
      params: {
        name: "list_stories",
        arguments: { projectId },
      },
    });
    const storiesPayload = (await parseMcpResult(storiesResponse)) as {
      result?: {
        content?: Array<{ text?: string }>;
      };
    };
    expect(JSON.parse(storiesPayload.result?.content?.[0]?.text ?? "")).toEqual(
      {
        stories: [
          expect.objectContaining({
            title: "Add MCP creation",
            description: "Create a story from an MCP client",
            status: "Unstarted",
            isIcebox: false,
            storyPoint: null,
            type: "feature",
          }),
        ],
      },
    );
  });

  it("creates a release story through create_story", async () => {
    const projectId = await createProject("Release Story Project");
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "create-release-story",
      method: "tools/call",
      params: {
        name: "create_story",
        arguments: {
          projectId,
          title: "Ship v1",
          type: "release",
          description: "Release marker",
        },
      },
    });

    expect(response.status).toBe(200);
    const payload = (await parseMcpResult(response)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };

    expect(payload.result?.isError).not.toBe(true);
    expect(JSON.parse(payload.result?.content?.[0]?.text ?? "")).toEqual({
      story: expect.objectContaining({
        title: "Ship v1",
        status: "Unstarted",
        storyPoint: null,
        type: "release",
      }),
    });
  });

  it("returns MCP tool errors when create_story input is invalid", async () => {
    const projectId = await createProject("Validation Project");
    const accessToken = await issueMcpAccessToken();

    const missingTitleResponse = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "missing-title",
      method: "tools/call",
      params: {
        name: "create_story",
        arguments: {
          projectId,
          type: "feature",
          description: "Missing title",
        },
      },
    });

    expect(missingTitleResponse.status).toBe(200);
    const missingTitlePayload = (await parseMcpResult(
      missingTitleResponse,
    )) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(missingTitlePayload.result?.isError).toBe(true);
    expect(missingTitlePayload.result?.content?.[0]?.text).toContain(
      "Story title is required",
    );

    const invalidTypeResponse = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "invalid-type",
      method: "tools/call",
      params: {
        name: "create_story",
        arguments: {
          projectId,
          title: "Bad story type",
          type: "spike",
          description: "Still invalid",
        },
      },
    });

    expect(invalidTypeResponse.status).toBe(200);
    const invalidTypePayload = (await parseMcpResult(invalidTypeResponse)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(invalidTypePayload.result?.isError).toBe(true);
    expect(invalidTypePayload.result?.content?.[0]?.text).toContain(
      "Story type must be feature, bug, chore, or release",
    );
  });

  it("authorizes CLI v1 endpoint with OAuth bearer token", async () => {
    const accessToken = await issueAccessTokenForResource(
      "https://localhost/programmatic-api/v1",
    );

    const response = await SELF.fetch(
      "https://localhost/programmatic-api/v1/version",
      {
        headers: {
          authorization: `Bearer ${accessToken}`,
        },
      },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      apiVersion: expect.any(String),
      minClientVersion: expect.any(String),
    });
  });

  it("reorders stories through reorder_stories and returns stories in updated priority order", async () => {
    const projectId = await createProject("Reorder Project");
    const firstStoryId = await createStory(projectId, "First story");
    await createStory(projectId, "Second story");
    const thirdStoryId = await createStory(projectId, "Third story");
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "reorder-stories",
      method: "tools/call",
      params: {
        name: "reorder_stories",
        arguments: {
          projectId,
          orderedIds: [firstStoryId, thirdStoryId],
        },
      },
    });

    expect(response.status).toBe(200);
    const payload = (await parseMcpResult(response)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(payload.result?.isError).not.toBe(true);
    expect(JSON.parse(payload.result?.content?.[0]?.text ?? "")).toEqual({
      stories: [
        expect.objectContaining({
          id: firstStoryId,
          title: "First story",
        }),
        expect.objectContaining({
          title: "Second story",
        }),
        expect.objectContaining({
          id: thirdStoryId,
          title: "Third story",
        }),
      ],
    });
  });

  it("returns an error when reorder_stories receives invalid orderedIds", async () => {
    const projectId = await createProject("Invalid Reorder Project");
    const storyId = await createStory(projectId, "Single story");
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "invalid-reorder-stories",
      method: "tools/call",
      params: {
        name: "reorder_stories",
        arguments: {
          projectId,
          orderedIds: [storyId, storyId],
        },
      },
    });

    expect(response.status).toBe(200);
    const payload = (await parseMcpResult(response)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(payload.result?.isError).toBe(true);
    expect(payload.result?.content?.[0]?.text).toContain("Invalid story order");
  });

  it("creates description mention notifications once through update_story", async () => {
    const projectId = await createProject("Mention Project");
    const storyId = await createStory(projectId, "Mention story");
    const countMentions = await addMemberAndCountMentions(projectId);
    const accessToken = await issueMcpAccessToken();
    const callUpdate = async (args: Record<string, unknown>) => {
      const response = await fetchMcp(accessToken, {
        jsonrpc: "2.0",
        id: "update-story-mention",
        method: "tools/call",
        params: {
          name: "update_story",
          arguments: { projectId, storyId, ...args },
        },
      });
      const payload = (await parseMcpResult(response)) as {
        result?: { isError?: boolean };
      };
      expect(payload.result?.isError).not.toBe(true);
    };

    await callUpdate({ title: "Renamed" });
    expect(await countMentions()).toBe(0);
    await callUpdate({ description: "hi @github|mentioned" });
    expect(await countMentions()).toBe(1);
    await callUpdate({ description: "hi @github|mentioned" });
    expect(await countMentions()).toBe(1);
  });

  it("sets labels by ID through update_story and rejects label names", async () => {
    const projectId = await createProject("Label Project");
    const storyId = await createStory(projectId, "Label story");
    const accessToken = await issueMcpAccessToken();
    const labelResponse = await SELF.fetch(
      `https://localhost/api/projects/${projectId}/labels`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(await createAuthHeaders()),
        },
        body: JSON.stringify({ name: "backend", color: "#3b82f6" }),
      },
    );
    const labelId = ((await labelResponse.json()) as { label: { id: string } })
      .label.id;

    const call = async (args: Record<string, unknown>) => {
      const response = await fetchMcp(accessToken, {
        jsonrpc: "2.0",
        id: "update-story-labels",
        method: "tools/call",
        params: {
          name: "update_story",
          arguments: { projectId, storyId, ...args },
        },
      });
      return (await parseMcpResult(response)) as {
        result?: { isError?: boolean; content?: Array<{ text?: string }> };
      };
    };

    const updated = await call({ addLabelIds: [labelId] });
    expect(updated.result?.isError).not.toBe(true);
    expect(
      JSON.parse(updated.result?.content?.[0]?.text ?? "{}").story.labels,
    ).toEqual([{ id: labelId, name: expect.any(String) }]);

    const rejected = await call({ title: "x", labels: ["backend"] });
    expect(rejected.result?.isError).toBe(true);
    expect(rejected.result?.content?.[0]?.text).toContain("labelIds");
  });

  it("updates a story status through update_story_status and returns the updated story", async () => {
    const projectId = await createProject("Status Project");
    const storyId = await createStory(projectId, "Ship status update", {
      storyPoint: 3,
    });
    const { startDate, endDate } = buildCurrentIterationWindow();
    const currentIterationId = await insertIteration(
      projectId,
      startDate,
      endDate,
    );
    await assignStoryToIteration(projectId, currentIterationId, storyId);
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "update-story-status",
      method: "tools/call",
      params: {
        name: "update_story_status",
        arguments: {
          projectId,
          storyId,
          status: "Started",
        },
      },
    });

    expect(response.status).toBe(200);
    const payload = (await parseMcpResult(response)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(payload.result?.isError).not.toBe(true);
    expect(JSON.parse(payload.result?.content?.[0]?.text ?? "")).toMatchObject({
      story: {
        id: storyId,
        storyNumber: 1,
        title: "Ship status update",
        status: "Started",
        isIcebox: false,
        storyPoint: 3,
        type: "feature",
      },
    });
  });

  it("applies each step when update_story_status skips ahead", async () => {
    const projectId = await createProject("Invalid Transition Project");
    const storyId = await createStory(projectId, "Skip ahead", {
      storyPoint: 5,
    });
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "invalid-update-story-status",
      method: "tools/call",
      params: {
        name: "update_story_status",
        arguments: {
          projectId,
          storyId,
          status: "Delivered",
        },
      },
    });

    expect(response.status).toBe(200);
    const payload = (await parseMcpResult(response)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(payload.result?.isError).not.toBe(true);
    expect(payload.result?.content?.[0]?.text).toContain("Delivered");
  });

  it("returns an estimate-required error when update_story_status starts an unestimated feature", async () => {
    const projectId = await createProject("Estimate Required Project");
    const storyId = await createStory(projectId, "Estimate me first");
    const { startDate, endDate } = buildCurrentIterationWindow();
    const currentIterationId = await insertIteration(
      projectId,
      startDate,
      endDate,
    );
    await assignStoryToIteration(projectId, currentIterationId, storyId);
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "estimate-required",
      method: "tools/call",
      params: {
        name: "update_story_status",
        arguments: {
          projectId,
          storyId,
          status: "Started",
        },
      },
    });

    expect(response.status).toBe(200);
    const payload = (await parseMcpResult(response)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(payload.result?.isError).toBe(true);
    expect(payload.result?.content?.[0]?.text).toContain(
      "Cannot change status to Started without an estimate.",
    );
  });

  it("gets a single story through get_story and returns its details", async () => {
    const projectId = await createProject("Get Story Project");
    const storyId = await createStory(projectId, "Fetch me", {
      storyPoint: 2,
    });
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "get-story",
      method: "tools/call",
      params: {
        name: "get_story",
        arguments: {
          projectId,
          storyId,
        },
      },
    });

    expect(response.status).toBe(200);
    const payload = (await parseMcpResult(response)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(payload.result?.isError).not.toBe(true);
    expect(JSON.parse(payload.result?.content?.[0]?.text ?? "")).toMatchObject({
      story: {
        id: storyId,
        storyNumber: 1,
        title: "Fetch me",
        description: "Fetch me description",
        status: "Unstarted",
        isIcebox: false,
        archivedAt: null,
        storyPoint: 2,
        type: "feature",
        labels: [],
      },
    });
  });

  it("gets a story through get_story using storyNumber instead of storyId", async () => {
    const projectId = await createProject("Story Number Lookup Project");
    const storyId = await createStory(projectId, "Look me up by number");
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "get-story-by-number",
      method: "tools/call",
      params: {
        name: "get_story",
        arguments: {
          projectId,
          storyNumber: "#1",
        },
      },
    });

    expect(response.status).toBe(200);
    const payload = (await parseMcpResult(response)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(payload.result?.isError).not.toBe(true);
    expect(JSON.parse(payload.result?.content?.[0]?.text ?? "")).toMatchObject({
      story: {
        id: storyId,
        storyNumber: 1,
        title: "Look me up by number",
        description: "Look me up by number description",
        status: "Unstarted",
        isIcebox: false,
        archivedAt: null,
        storyPoint: null,
        type: "feature",
        labels: [],
      },
    });
  });

  it("archives, finds and restores stories through MCP", async () => {
    const projectId = await createProject("Archive Project");
    const storyId = await createStory(projectId, "Archived story");
    const token = await issueMcpAccessToken();
    const call = async (name: string, args: Record<string, unknown>) => {
      const response = await fetchMcp(token, {
        jsonrpc: "2.0",
        id: name,
        method: "tools/call",
        params: { name, arguments: args },
      });
      const payload = (await parseMcpResult(response)) as {
        result: { isError?: boolean; content: { text: string }[] };
      };
      expect(payload.result.isError).not.toBe(true);
      return JSON.parse(payload.result.content[0]!.text);
    };
    expect(
      (await call("archive_story", { projectId, storyId })).story.archivedAt,
    ).toBeTruthy();
    expect((await call("list_stories", { projectId })).stories).toHaveLength(0);
    expect(
      (await call("list_stories", { projectId, archived: "only" })).stories[0]
        .id,
    ).toBe(storyId);
    expect(
      (await call("unarchive_story", { projectId, storyNumber: 1 })).story
        .archivedAt,
    ).toBeNull();
    await createDb(env.DB)
      .update(projectMembersTable)
      .set({ role: "viewer" })
      .where(eq(projectMembersTable.projectId, projectId));
    const denied = await fetchMcp(token, {
      jsonrpc: "2.0",
      id: "viewer-archive",
      method: "tools/call",
      params: { name: "archive_story", arguments: { projectId, storyId } },
    });
    const deniedPayload = (await parseMcpResult(denied)) as {
      result: { isError?: boolean };
    };
    expect(deniedPayload.result.isError).toBe(true);
  });

  it("returns an error when get_story is called with a non-existent storyNumber", async () => {
    const projectId = await createProject("Missing Story Number Project");
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "get-missing-story-number",
      method: "tools/call",
      params: {
        name: "get_story",
        arguments: {
          projectId,
          storyNumber: 999,
        },
      },
    });

    expect(response.status).toBe(200);
    const payload = (await parseMcpResult(response)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(payload.result?.isError).toBe(true);
    expect(payload.result?.content?.[0]?.text).toContain(
      "Story not found for storyNumber 999.",
    );
  });

  it("fetches project information via get_project", async () => {
    const projectId = await createProject("My Team Project");
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "get-project",
      method: "tools/call",
      params: {
        name: "get_project",
        arguments: { projectId },
      },
    });

    expect(response.status).toBe(200);
    const payload = (await parseMcpResult(response)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(payload.result?.isError).not.toBe(true);

    const text = payload.result?.content?.[0]?.text;
    expect(text).toBeTruthy();
    expect(JSON.parse(text ?? "")).toMatchObject({
      project: {
        id: projectId,
        name: "My Team Project",
        sprintDurationDays: 14,
        pointScaleType: "fibonacci",
        customPointScale: null,
        estimateBugs: true,
        estimateChores: true,
        iterationStartDay: 1,
        currentUserRole: "owner",
      },
    });
  });

  it("returns access denied when get_project is called for a non-member project", async () => {
    const otherProjectId = await createProject("Other Project", {
      sub: "github|other-user",
      email: "other@example.com",
    });
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "get-project-denied",
      method: "tools/call",
      params: {
        name: "get_project",
        arguments: { projectId: otherProjectId },
      },
    });

    expect(response.status).toBe(200);
    const payload = (await parseMcpResult(response)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(payload.result?.isError).toBe(true);
    expect(payload.result?.content?.[0]?.text).toContain(
      "You do not have access to this project.",
    );
  });

  it("returns an error when get_project is called with a non-existent projectId", async () => {
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "get-project-missing",
      method: "tools/call",
      params: {
        name: "get_project",
        arguments: { projectId: "non-existent-project-id" },
      },
    });

    expect(response.status).toBe(200);
    const payload = (await parseMcpResult(response)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(payload.result?.isError).toBe(true);
  });

  it("returns an error when get_story is called with a non-existent storyId", async () => {
    const projectId = await createProject("Missing Story Project");
    const accessToken = await issueMcpAccessToken();

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "get-missing-story",
      method: "tools/call",
      params: {
        name: "get_story",
        arguments: {
          projectId,
          storyId: "non-existent-id",
        },
      },
    });

    expect(response.status).toBe(200);
    const payload = (await parseMcpResult(response)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(payload.result?.isError).toBe(true);
    expect(payload.result?.content?.[0]?.text).toContain(
      "Story not found: non-existent-id",
    );
  });

  it("filters stories to the current iteration and applies limit in priority order", async () => {
    const projectId = await createProject("Current Iteration Project");
    const accessToken = await issueMcpAccessToken();
    const firstStoryId = await createStory(projectId, "Current story 1");
    const secondStoryId = await createStory(projectId, "Current story 2");
    const futureStoryId = await createStory(projectId, "Future story");

    const today = new Date().toISOString().slice(0, 10);
    const currentIterationId = await insertIteration(
      projectId,
      addDays(today, -1),
      addDays(today, 7),
    );
    const futureIterationId = await insertIteration(
      projectId,
      addDays(today, 8),
      addDays(today, 15),
    );

    await assignStoryToIteration(projectId, currentIterationId, firstStoryId);
    await assignStoryToIteration(projectId, currentIterationId, secondStoryId);
    await assignStoryToIteration(projectId, futureIterationId, futureStoryId);

    const response = await fetchMcp(accessToken, {
      jsonrpc: "2.0",
      id: "current-iteration-stories",
      method: "tools/call",
      params: {
        name: "list_stories",
        arguments: {
          projectId,
          iterationScope: "current",
          limit: 1,
        },
      },
    });

    expect(response.status).toBe(200);
    const payload = (await parseMcpResult(response)) as {
      result?: {
        isError?: boolean;
        content?: Array<{ text?: string }>;
      };
    };
    expect(payload.result?.isError).not.toBe(true);
    expect(JSON.parse(payload.result?.content?.[0]?.text ?? "")).toEqual({
      stories: [
        expect.objectContaining({
          id: secondStoryId,
          title: "Current story 2",
          iterationId: currentIterationId,
        }),
      ],
    });
  });
});

describe("MCP story and label operations", () => {
  let projectId: string;
  let token: string;

  beforeEach(async () => {
    await resetDatabase(env.DB);
    await clearOAuthKv();
    projectId = await createProject("Parity Project");
    token = await issueMcpAccessToken();
  });

  async function callTool(name: string, args: Record<string, unknown> = {}) {
    const response = await fetchMcp(token, {
      jsonrpc: "2.0",
      id: name,
      method: "tools/call",
      params: { name, arguments: { projectId, ...args } },
    });
    const payload = (await parseMcpResult(response)) as {
      result: { isError?: boolean; content: { text: string }[] };
    };
    const text = payload.result.content[0]!.text;
    return {
      isError: payload.result.isError === true,
      text,
      json: () => {
        expect(payload.result.isError, text).not.toBe(true);
        return JSON.parse(text);
      },
    };
  }

  async function backlogTitles() {
    const { stories } = (await callTool("list_stories")).json();
    return stories.map((story: { title: string }) => story.title);
  }

  const becomeViewer = () =>
    createDb(env.DB)
      .update(projectMembersTable)
      .set({ role: "viewer" })
      .where(eq(projectMembersTable.projectId, projectId));

  const newStory = (title: string, args: Record<string, unknown> = {}) =>
    callTool("create_story", {
      title,
      type: "feature",
      description: "",
      ...args,
    });

  it("creates with an estimate, a release date and a position", async () => {
    await createStory(projectId, "first");
    const estimated = (
      await newStory("estimated", {
        storyPoint: 3,
        placement: { position: "top" },
      })
    ).json();
    expect(estimated.story.storyPoint).toBe(3);
    const release = (
      await newStory("release", {
        type: "release",
        releaseDate: "2030-01-31",
        placement: { position: "after", relativeToStoryNumber: 2 },
      })
    ).json();
    expect(release.story.releaseDate).toBe("2030-01-31");
    expect(await backlogTitles()).toEqual(["estimated", "release", "first"]);
  });

  it("rejects invalid creation input without creating a story", async () => {
    const cases: [Record<string, unknown>, string][] = [
      [
        { isIcebox: true, placement: { position: "top" } },
        "Icebox stories cannot be positioned",
      ],
      [{ placement: { position: "after" } }, "Invalid placement"],
      [
        { placement: { position: "before", relativeToStoryNumber: 99 } },
        "Reference story not found",
      ],
      [{ releaseDate: "2030-02-30" }, "releaseDate must be"],
      [
        { releaseDate: "2030-01-31" },
        "releaseDate can only be set on release stories",
      ],
      [{ storyPoint: 4 }, "Story point must be"],
    ];
    for (const [args, message] of cases) {
      const result = await newStory("rejected", args);
      expect(result.isError, message).toBe(true);
      expect(result.text).toContain(message);
    }
    expect(await backlogTitles()).toEqual([]);
  });

  it("updates owners, position and Icebox like the CLI", async () => {
    await createStory(projectId, "first");
    await createStory(projectId, "second");
    const member = await env.DB.prepare(
      "select user_id from project_members where project_id = ?",
    )
      .bind(projectId)
      .first<{ user_id: string }>();

    const owned = (
      await callTool("update_story", {
        storyNumber: 2,
        ownerIds: [member!.user_id],
      })
    ).json();
    expect(owned.story.ownerIds).toEqual([member!.user_id]);

    (
      await callTool("update_story", {
        storyNumber: 2,
        placement: { position: "top" },
      })
    ).json();
    expect(await backlogTitles()).toEqual(["second", "first"]);

    (await callTool("update_story", { storyNumber: 1, isIcebox: true })).json();
    const icebox = (await callTool("list_stories", { icebox: true })).json();
    expect(icebox.stories).toMatchObject([
      { title: "first", section: "Icebox", iterationNumber: null },
    ]);
    const positioned = await callTool("update_story", {
      storyNumber: 1,
      placement: { position: "top" },
    });
    expect(positioned.text).toBe(
      "Only stories outside the Icebox can be positioned",
    );
    (
      await callTool("update_story", {
        storyNumber: 1,
        isIcebox: false,
        placement: { position: "top" },
      })
    ).json();
    expect(await backlogTitles()).toEqual(["first", "second"]);

    const conflict = await callTool("list_stories", {
      icebox: true,
      iterationScope: "current",
    });
    expect(conflict.text).toBe("icebox and iterationScope cannot be combined");
  });

  it("moves a story by number", async () => {
    await createStory(projectId, "first");
    await createStory(projectId, "second");
    (
      await callTool("reorder_stories", {
        storyNumber: 1,
        placement: { position: "end" },
      })
    ).json();
    expect(await backlogTitles()).toEqual(["second", "first"]);

    const both = await callTool("reorder_stories", {
      storyNumber: 1,
      orderedIds: ["x"],
    });
    expect(both.text).toBe("orderedIds and storyNumber cannot be combined");
    const self = await callTool("reorder_stories", {
      storyNumber: 1,
      placement: { position: "after", relativeToStoryNumber: 1 },
    });
    expect(self.text).toBe("A story cannot be positioned relative to itself");
  });

  it("registers and removes blockers", async () => {
    await createStory(projectId, "first");
    await createStory(projectId, "second");
    const args = {
      storyNumber: 1,
      relation: "blockedBy",
      targetStoryNumber: "#2",
    };

    const added = (await callTool("block_story", args)).json();
    expect(added.changed).toBe(true);
    expect(added.story.isBlocked).toBe(true);
    expect(added.relatedStory.isBlocking).toBe(true);
    expect((await callTool("block_story", args)).json().changed).toBe(false);

    const cycle = await callTool("block_story", {
      ...args,
      relation: "blocks",
    });
    expect(cycle.isError).toBe(true);
    expect(cycle.text).toContain("Cannot make #1 block #2");
    const itself = await callTool("block_story", {
      ...args,
      targetStoryNumber: 1,
    });
    expect(itself.text).toBe("A story cannot block itself");
    const missing = await callTool("block_story", {
      storyNumber: 1,
      relation: "blocks",
    });
    expect(missing.text).toBe("Specify targetStoryId or targetStoryNumber.");

    const removed = (await callTool("unblock_story", args)).json();
    expect(removed.changed).toBe(true);
    expect(removed.story.isBlocked).toBe(false);
    expect((await callTool("unblock_story", args)).json().changed).toBe(false);
  });

  it("removes a story from its iteration", async () => {
    const storyId = await createStory(projectId, "planned", { storyPoint: 1 });
    const { startDate, endDate } = buildCurrentIterationWindow();
    const iterationId = await insertIteration(projectId, startDate, endDate);
    await assignStoryToIteration(projectId, iterationId, storyId);

    const removed = (
      await callTool("unassign_story_iteration", { storyId })
    ).json();
    expect(removed).toMatchObject({
      changed: true,
      story: { iterationId: null },
    });
    expect(
      (await callTool("unassign_story_iteration", { storyNumber: 1 })).json()
        .changed,
    ).toBe(false);

    (
      await callTool("update_story_status", {
        storyNumber: 1,
        status: "Started",
      })
    ).json();
    const started = await callTool("unassign_story_iteration", {
      storyNumber: 1,
    });
    expect(started.text).toBe(
      "Only unstarted stories can be removed from an iteration",
    );

    await becomeViewer();
    const denied = await callTool("unassign_story_iteration", {
      storyNumber: 1,
    });
    expect(denied.text).toBe("Viewers cannot change story iterations");
  });

  it("creates labels", async () => {
    const created = (
      await callTool("create_label", { name: "api", color: "#ff0000" })
    ).json();
    expect(created.label).toMatchObject({ name: "api", color: "#ff0000" });

    const duplicate = await callTool("create_label", {
      name: "api",
      color: "#ff0000",
    });
    expect(duplicate.text).toBe("A label with this name already exists");
    const color = await callTool("create_label", {
      name: "web",
      color: "red",
    });
    expect(color.text).toContain("Color must be a valid hex color");

    await becomeViewer();
    const denied = await callTool("create_label", {
      name: "web",
      color: "#00ff00",
    });
    expect(denied.text).toBe("Viewers cannot change labels");
    expect((await callTool("list_labels")).json().labels).toHaveLength(1);
  });

  it("refuses the added write tools on a view-only project", async () => {
    const member = await env.DB.prepare(
      "select user_id from project_members where project_id = ?",
    )
      .bind(projectId)
      .first<{ user_id: string }>();
    const bindings = {
      ...env,
      ENTITLEMENT_MODE: "control-plane",
      PROJECT_WRITE_ENFORCEMENT: "true",
      CONTROL_PLANE: {
        getProjectUsage: async () => projectUsage("read_only", { projectId }),
      },
    } as unknown as Parameters<typeof handleMcpRequest>[1];
    const target = { storyNumber: 1, relation: "blocks" };
    const writes: [string, Record<string, unknown>][] = [
      ["block_story", { ...target, targetStoryNumber: 2 }],
      ["unblock_story", { ...target, targetStoryNumber: 2 }],
      ["unassign_story_iteration", { storyNumber: 1 }],
      ["create_label", { name: "api", color: "#ff0000" }],
    ];
    for (const [name, args] of writes) {
      const response = await handleMcpRequest(
        new Request("https://localhost/programmatic-api/mcp", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "mcp-protocol-version": "2025-03-26",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: name,
            method: "tools/call",
            params: { name, arguments: { projectId, ...args } },
          }),
        }),
        bindings,
        { id: member!.user_id } as Parameters<typeof handleMcpRequest>[2],
      );
      const payload = (await parseMcpResult(response)) as {
        result: { isError?: boolean; content: { text: string }[] };
      };
      expect(payload.result.content[0]!.text, name).toContain(
        "PROJECT_SUSPENDED",
      );
    }
  });
});

async function createProject(
  name: string,
  overrides?: Parameters<typeof createAuthHeaders>[0],
) {
  const response = await SELF.fetch("https://localhost/api/projects", {
    method: "POST",
    headers: {
      ...(await createAuthHeaders(overrides)),
      "content-type": "application/json",
    },
    body: JSON.stringify({ name }),
  });

  expect(response.status).toBe(201);
  const payload = (await response.json()) as { project: { id: string } };
  return payload.project.id;
}

async function createStory(
  projectId: string,
  title: string,
  options?: {
    authOverrides?: Parameters<typeof createAuthHeaders>[0];
    type?: "feature" | "bug" | "chore" | "release";
    storyPoint?: number | null;
    status?: string;
  },
) {
  const response = await SELF.fetch(
    `https://localhost/api/projects/${projectId}/stories`,
    {
      method: "POST",
      headers: {
        ...(await createAuthHeaders(options?.authOverrides)),
        "content-type": "application/json",
      },
      body: JSON.stringify({
        title,
        description: `${title} description`,
        type: options?.type ?? "feature",
        status: options?.status ?? "Unstarted",
        storyPoint: options?.storyPoint ?? null,
        labelIds: [],
      }),
    },
  );

  expect(response.status).toBe(201);
  const payload = (await response.json()) as { story: { id: string } };
  return payload.story.id;
}

async function insertIteration(
  projectId: string,
  startDate: string,
  endDate: string,
) {
  const db = createDb(env.DB);
  const id = ulid();
  const now = new Date().toISOString();
  const existing = await db
    .select({ iterationNumber: iterationsTable.iterationNumber })
    .from(iterationsTable)
    .where(eq(iterationsTable.projectId, projectId))
    .all();
  const nextIterationNumber =
    existing.reduce((max, row) => Math.max(max, row.iterationNumber), 0) + 1;
  await db.insert(iterationsTable).values({
    id,
    projectId,
    iterationNumber: nextIterationNumber,
    startDate,
    endDate,
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

function buildCurrentIterationWindow() {
  const today = new Date();
  const start = new Date(today);
  start.setDate(today.getDate() - 1);
  const end = new Date(today);
  end.setDate(today.getDate() + 14);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

async function assignStoryToIteration(
  projectId: string,
  iterationId: string,
  storyId: string,
) {
  const response = await SELF.fetch(
    `https://localhost/api/projects/${projectId}/iterations/${iterationId}/stories`,
    {
      method: "POST",
      headers: {
        ...(await createAuthHeaders()),
        "content-type": "application/json",
      },
      body: JSON.stringify({ storyId }),
    },
  );

  expect(response.status).toBe(200);
}

async function registerClient() {
  const response = await SELF.fetch("https://localhost/oauth/register", {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify({
      client_name: "Claude Code",
      redirect_uris: ["https://claude.example/callback"],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: "mcp",
    }),
  });

  expect(response.status).toBe(201);
  const payload = (await response.json()) as ClientRegistrationResponse;
  expect(payload.client_id).toBeTruthy();
  return payload.client_id ?? "";
}

async function issueMcpAccessToken() {
  return issueAccessTokenForResource("https://localhost/programmatic-api/mcp");
}

async function issueAccessTokenForResource(resource: string) {
  const clientId = await registerClient();
  const verifier = "test-verifier-123456789";
  const challenge = await createCodeChallenge(verifier);

  const authorizeUrl = new URL("https://localhost/oauth/authorize");
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", clientId);
  authorizeUrl.searchParams.set(
    "redirect_uri",
    "https://claude.example/callback",
  );
  authorizeUrl.searchParams.set("scope", "mcp");
  authorizeUrl.searchParams.set("state", "state-123");
  authorizeUrl.searchParams.set("code_challenge", challenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");
  authorizeUrl.searchParams.set("resource", resource);

  const authorizeResponse = await submitConsent(authorizeUrl, "approve");

  const redirectUrl = await decisionRedirect(authorizeResponse);
  expect(redirectUrl?.origin).toBe("https://claude.example");
  expect(redirectUrl?.searchParams.get("state")).toBe("state-123");
  const code = redirectUrl?.searchParams.get("code");
  expect(code).toBeTruthy();

  const tokenResponse = await SELF.fetch("https://localhost/oauth/token", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      code: code ?? "",
      redirect_uri: "https://claude.example/callback",
      code_verifier: verifier,
    }).toString(),
  });

  expect(tokenResponse.status).toBe(200);
  const tokenBody = (await tokenResponse.json()) as TokenResponse;
  expect(tokenBody.access_token).toBeTruthy();
  return tokenBody.access_token ?? "";
}

async function fetchMcp(accessToken: string, body: unknown) {
  return SELF.fetch("https://localhost/programmatic-api/mcp", {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-03-26",
    },
    body: JSON.stringify(body),
  });
}

async function clearOAuthKv() {
  const oauthKv = env.OAUTH_KV;
  if (!oauthKv) {
    throw new Error("OAUTH_KV is not configured in the test environment");
  }

  let cursor: string | undefined;

  do {
    const page = await oauthKv.list({ cursor });
    await Promise.all(
      page.keys.map((key) => {
        return oauthKv.delete(key.name);
      }),
    );
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
}

async function createCodeChallenge(verifier: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );

  return toBase64Url(new Uint8Array(digest));
}

function toBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00.000Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

async function parseMcpResult(response: Response) {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return response.json();
  }

  const text = await response.text();
  const data = text
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => {
      return line.slice("data: ".length);
    })
    .join("\n");

  return JSON.parse(data);
}

async function addMemberAndCountMentions(projectId: string) {
  await env.DB.prepare(
    "insert into project_members (project_id, user_id, role) values (?, ?, ?)",
  )
    .bind(projectId, "github|mentioned", "member")
    .run();
  return async () => {
    const row = await env.DB.prepare(
      "select count(*) as n from notifications where project_id = ? and recipient_user_id = ? and kind = 'mention'",
    )
      .bind(projectId, "github|mentioned")
      .first<{ n: number }>();
    return row?.n ?? 0;
  };
}
