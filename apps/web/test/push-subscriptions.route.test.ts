import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { pushBrowserKey } from "../src/domain/entities/push-subscription";
import { D1PushSubscriptionRepository } from "../src/infrastructure/db/repositories/d1-push-subscription-repository";
import { issueAccessToken } from "./helpers/cli-auth";
import { resetDatabase } from "./helpers/db";
import type { McpBindings } from "./helpers/mcp-tool";
import { createAuthHeaders } from "./helpers/sign-in";

const PATH = "/api/auth/me/push-subscription";

const base64Url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

async function createKeys(algorithm: "ECDH" | "ECDSA") {
  const pair = (await crypto.subtle.generateKey(
    { name: algorithm, namedCurve: "P-256" },
    true,
    algorithm === "ECDH" ? ["deriveBits"] : ["sign", "verify"],
  )) as CryptoKeyPair;
  return {
    publicKey: base64Url(
      (await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer,
    ),
    privateKey: (
      (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey
    ).d!,
  };
}

describe("Web Push for decisions", () => {
  let bindings: McpBindings;
  let browserKeys: { p256dh: string; auth: string };
  let projectId: string;
  let userId: string;
  const pushed: Request[] = [];
  let pushStatus: Record<string, number> = {};
  let whileSending: () => Promise<unknown> = async () => {};

  const endpoint = (name: string) =>
    `https://fcm.googleapis.com/fcm/send/${name}`;

  /** A request to the Worker with the keys set, waiting for deferred work. */
  async function call(
    path: string,
    method = "GET",
    body?: unknown,
    {
      headers,
      environment = bindings,
    }: { headers?: Record<string, string>; environment?: McpBindings } = {},
  ) {
    const deferred: Promise<unknown>[] = [];
    const response = await worker.fetch(
      new Request(`https://localhost${path}`, {
        method,
        redirect: "manual",
        headers: {
          ...(headers ?? (await createAuthHeaders())),
          "content-type": "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      environment,
      {
        waitUntil: (work: Promise<unknown>) => deferred.push(work),
        passThroughOnException: () => {},
        props: {},
      } as unknown as ExecutionContext,
    );
    await Promise.all(deferred);
    return response;
  }

  /** The signed-in headers of the test user, with one more cookie. */
  const signedInWith = async (cookie: string) => {
    const headers = await createAuthHeaders();
    return { ...headers, cookie: `${headers.cookie}; ${cookie}` };
  };

  const subscribe = (name: string) =>
    call(PATH, "PUT", { endpoint: endpoint(name), keys: browserKeys });

  const stored = async () =>
    (
      await env.DB.prepare(
        "SELECT endpoint, user_id FROM push_subscriptions ORDER BY endpoint",
      ).all<{ endpoint: string; user_id: string }>()
    ).results;

  const addMember = async (id: string, role: string | null) => {
    await env.DB.prepare(
      "INSERT INTO users (id, display_name, email, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(id, id, `${id}@example.com`, "2027-01-01", "2027-01-01")
      .run();
    if (role) {
      await env.DB.prepare(
        "INSERT INTO project_members (project_id, user_id, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      )
        .bind(projectId, id, role, "2027-01-01", "2027-01-01")
        .run();
    }
    await new D1PushSubscriptionRepository(env.DB).save(id, {
      endpoint: endpoint(id),
      ...browserKeys,
    });
  };

  const form = {
    question: "Which color?",
    context: "Secret background",
    components: [{ type: "text", id: "note", label: "Note" }],
  };

  const requestByCli = async (environment = bindings) =>
    call(
      `/programmatic-api/v1/projects/${projectId}/stories/1/decisions`,
      "POST",
      form,
      {
        headers: { authorization: `Bearer ${await issueAccessToken()}` },
        environment,
      },
    );

  beforeEach(async () => {
    await resetDatabase(env.DB);
    const vapid = await createKeys("ECDSA");
    bindings = {
      ...env,
      VAPID_PUBLIC_KEY: vapid.publicKey,
      VAPID_PRIVATE_KEY: vapid.privateKey,
    } as unknown as McpBindings;
    browserKeys = {
      p256dh: (await createKeys("ECDH")).publicKey,
      auth: base64Url(crypto.getRandomValues(new Uint8Array(16))),
    };
    pushed.length = 0;
    pushStatus = {};
    whileSending = async () => {};
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const request = new Request(input, init);
      if (!request.url.startsWith("https://fcm.googleapis.com/")) {
        return realFetch(input, init);
      }
      pushed.push(request);
      await whileSending();
      const status = pushStatus[request.url] ?? 201;
      if (status === 0) throw new TypeError("network");
      return new Response(null, { status });
    });

    const created = await call("/api/projects", "POST", { name: "Push" });
    projectId = ((await created.json()) as { project: { id: string } }).project
      .id;
    await call(`/api/projects/${projectId}/stories`, "POST", {
      title: "Story",
      type: "feature",
    });
    userId = (await env.DB.prepare(
      "SELECT user_id FROM project_members WHERE project_id = ?",
    )
      .bind(projectId)
      .first<{ user_id: string }>())!.user_id;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("registers, reports and removes only one's own browser", async () => {
    const saved = await subscribe("mine");
    expect(saved.status).toBe(204);
    expect(saved.headers.get("set-cookie")).toContain("HttpOnly");
    const status = async (name: string) =>
      (
        await call(`${PATH}/status`, "POST", { endpoint: endpoint(name) })
      ).json();
    expect(await status("mine")).toEqual({ registered: true });

    await addMember("other", "member");
    expect(await status("other")).toEqual({ registered: false });
    expect(
      (await call(PATH, "DELETE", { endpoint: endpoint("other") })).status,
    ).toBe(204);
    expect(await stored()).toHaveLength(2);

    await call(PATH, "DELETE", { endpoint: endpoint("mine") });
    expect(await stored()).toEqual([
      { endpoint: endpoint("other"), user_id: "other" },
    ]);
  });

  it("moves a browser to whoever turns it on last", async () => {
    await addMember("other", "member");

    await subscribe("other");

    expect(await stored()).toEqual([
      { endpoint: endpoint("other"), user_id: userId },
    ]);
  });

  it("refuses other hosts, bad keys and other origins", async () => {
    for (const value of [
      "https://example.com/push",
      "http://fcm.googleapis.com/fcm/send/a",
      "https://fcm.googleapis.com:8443/fcm/send/a",
      "https://fcm.googleapis.com.example.com/a",
    ]) {
      const response = await call(PATH, "PUT", {
        endpoint: value,
        keys: browserKeys,
      });
      expect(response.status, value).toBe(400);
    }
    const badKeys = await call(PATH, "PUT", {
      endpoint: endpoint("a"),
      keys: { p256dh: "AAAA", auth: "AAAA" },
    });
    expect(badKeys.status).toBe(400);
    const crossOrigin = await call(
      PATH,
      "PUT",
      { endpoint: endpoint("a"), keys: browserKeys },
      {
        headers: {
          ...(await createAuthHeaders()),
          origin: "https://evil.example",
        },
      },
    );
    expect(crossOrigin.status).toBe(403);
    expect(await stored()).toEqual([]);
  });

  it("pushes a decision to writers only, from the CLI and from MCP", async () => {
    await subscribe("mine");
    await addMember("editor", "member");
    await addMember("viewer", "viewer");
    await addMember("outsider", null);

    expect((await requestByCli()).status).toBe(201);

    expect(pushed.map((request) => request.url).sort()).toEqual([
      endpoint("editor"),
      endpoint("mine"),
    ]);
    const sent = pushed[0]!;
    expect(sent.method).toBe("POST");
    expect(sent.headers.get("content-encoding")).toBe("aes128gcm");
    expect(sent.headers.get("authorization")).toMatch(/^vapid t=.+, k=.+/);

    pushed.length = 0;
    const deferred: Promise<unknown>[] = [];
    const { handleMcpRequest } = await import("../src/presentation/routes/mcp");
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
          id: 1,
          method: "tools/call",
          params: {
            name: "request_decision",
            arguments: { projectId, storyNumber: 1, ...form },
          },
        }),
      }),
      bindings,
      { id: userId },
      null,
      (work) => deferred.push(work),
    );
    await response.text();
    await Promise.all(deferred);
    expect(pushed).toHaveLength(2);
  });

  it("keeps the decision when sending fails and drops gone browsers", async () => {
    await subscribe("mine");
    await addMember("gone", "member");
    await addMember("missing", "member");
    await addMember("refused", "member");
    pushStatus = {
      [endpoint("mine")]: 0,
      [endpoint("gone")]: 410,
      [endpoint("missing")]: 404,
      [endpoint("refused")]: 429,
    };
    vi.spyOn(console, "error").mockImplementation(() => {});

    expect((await requestByCli()).status).toBe(201);

    expect((await stored()).map((row) => row.endpoint)).toEqual([
      endpoint("mine"),
      endpoint("refused"),
    ]);
  });

  it("stops pushing after logging out in that browser", async () => {
    const saved = await subscribe("mine");
    const cookie = saved.headers.get("set-cookie")!.split(";")[0]!;

    await call("/logout", "GET", undefined, { headers: { cookie } });

    expect(await stored()).toEqual([]);
  });

  it("drops a browser where someone else turns out to be signed in", async () => {
    await addMember("earlier", "member");
    await subscribe("mine");
    const key = await pushBrowserKey(endpoint("earlier"));

    const response = await call("/api/auth/me", "GET", undefined, {
      headers: await signedInWith(`push_browser=${key}.earlier`),
    });

    expect(response.headers.get("set-cookie")).toContain("push_browser=;");
    expect((await stored()).map((row) => row.user_id)).toEqual([userId]);
  });

  it("releases a browser whose cookie is from an older registration", async () => {
    const saved = await subscribe("mine");
    const cookie = saved.headers.get("set-cookie")!.split(";")[0]!;
    // Registered again (another tab), and that response's cookie got lost.
    await subscribe("mine");

    await call("/logout", "GET", undefined, { headers: { cookie } });

    expect(await stored()).toEqual([]);
  });

  it("tells the service worker who is signed in and in the project", async () => {
    const viewer = async (project: string) =>
      (await call(`${PATH}/viewer?project=${project}`)).json();

    expect(await viewer(projectId)).toEqual({ userId, member: true });
    expect(await viewer("another")).toEqual({ userId, member: false });
    const response = await call(`${PATH}/viewer?project=${projectId}`);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("keeps one's own browser on the next request", async () => {
    const saved = await subscribe("mine");
    const cookie = saved.headers.get("set-cookie")!.split(";")[0]!;

    await call("/api/auth/me", "GET", undefined, {
      headers: await signedInWith(cookie),
    });

    expect(await stored()).toHaveLength(1);
  });

  it("keeps a browser that registered again while an old send failed", async () => {
    await subscribe("mine");
    pushStatus = { [endpoint("mine")]: 410 };
    whileSending = () =>
      new D1PushSubscriptionRepository(env.DB).save(userId, {
        endpoint: endpoint("mine"),
        ...browserKeys,
      });

    await requestByCli();

    expect(await stored()).toHaveLength(1);
  });

  it("works as before without the keys", async () => {
    const unconfigured = env as unknown as McpBindings;
    await addMember("editor", "member");

    const key = await call(PATH, "GET", undefined, {
      environment: unconfigured,
    });
    expect(await key.json()).toEqual({ publicKey: null });
    const saved = await call(
      PATH,
      "PUT",
      { endpoint: endpoint("a"), keys: browserKeys },
      { environment: unconfigured },
    );
    expect(saved.status).toBe(503);
    expect((await requestByCli(unconfigured)).status).toBe(201);
    expect(pushed).toEqual([]);
  });

  it("removes the subscriptions with the account", async () => {
    await addMember("leaver", null);

    await env.DB.prepare("DELETE FROM users WHERE id = 'leaver'").run();

    expect(await stored()).toEqual([]);
  });
});
