import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import worker from "../src/index";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { resetDatabase } from "./helpers/db";
import { createSessionHeaders } from "./helpers/sign-in";

const ORIGIN = "https://localhost";

const countRows = async (table: string) =>
  (
    await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{
      n: number;
    }>()
  )?.n;

const fetchWith = (
  path: string,
  headers: Record<string, string>,
  init: RequestInit = {},
) =>
  SELF.fetch(`${ORIGIN}${path}`, {
    redirect: "manual",
    ...init,
    headers,
  });

const fetchWithEnv = async (
  path: string,
  headers: Record<string, string>,
  overrides: Record<string, string>,
) =>
  worker.fetch(
    new Request(`${ORIGIN}${path}`, { headers, redirect: "manual" }),
    { ...env, ...overrides } as never,
    { waitUntil() {}, passThroughOnException() {} } as never,
  );

describe("own sessions", () => {
  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
  });

  it("authenticates the API with the session cookie alone", async () => {
    const headers = await createSessionHeaders();

    const response = await fetchWith("/api/projects", headers);

    expect(response.status).toBe(200);
  });

  it("still authenticates with an Access JWT", async () => {
    const response = await fetchWith(
      "/api/projects",
      await createAuthHeaders(),
    );

    expect(response.status).toBe(200);
  });

  it("rejects Access JWTs once Access sign-in is turned off", async () => {
    const off = { ACCESS_SIGN_IN: "false" };

    const access = await fetchWithEnv(
      "/api/projects",
      await createAuthHeaders(),
      off,
    );
    const session = await fetchWithEnv(
      "/api/projects",
      await createSessionHeaders(),
      off,
    );

    expect(access.status).toBe(401);
    expect(session.status).toBe(200);
  });

  it("rejects a cookie with a broken signature", async () => {
    const { cookie } = await createSessionHeaders();

    const response = await fetchWith("/api/projects", {
      cookie: `${cookie.slice(0, -6)}AAAAAA`,
    });

    expect(response.status).toBe(401);
  });

  it("rejects an expired session", async () => {
    const headers = await createSessionHeaders();
    await env.DB.prepare("UPDATE auth_sessions SET expires_at = 0").run();

    const response = await fetchWith("/api/projects", headers);

    expect(response.status).toBe(401);
  });

  it("guards writes made with the session cookie from other origins", async () => {
    const headers = await createSessionHeaders();

    const response = await fetchWith(
      "/api/projects",
      { ...headers, origin: "https://evil.example" },
      { method: "POST", body: JSON.stringify({ name: "Alpha" }) },
    );

    expect(response.status).toBe(403);
  });

  // 2 日前に作られたことにして、次の要求で延長されるようにする。
  const ageSessions = () =>
    env.DB.prepare(
      "UPDATE auth_sessions SET expires_at = expires_at - ?, updated_at = updated_at - ?",
    )
      .bind(2 * 86_400_000, 2 * 86_400_000)
      .run();

  it("returns the extended cookie on the root page too", async () => {
    const headers = await createSessionHeaders();
    await ageSessions();

    const response = await fetchWith("/", headers);

    expect(response.headers.get("set-cookie")).toContain("__Host-tm_session=");
  });

  it("does not extend a session it cannot hand a cookie back for", async () => {
    const headers = await createSessionHeaders();
    await ageSessions();
    const expiry = () =>
      env.DB.prepare("SELECT expires_at AS at FROM auth_sessions").first<{
        at: number;
      }>();
    const before = await expiry();

    await fetchWith("/api/projects", { ...headers, upgrade: "websocket" });

    expect(await expiry()).toEqual(before);
  });

  it("keeps the session cookie to the app host", async () => {
    const headers = await createSessionHeaders();
    await ageSessions();

    // 延長された cookie を返すので、属性を確かめられる。
    const response = await fetchWith("/api/projects", headers);

    const cookie = response.headers
      .getSetCookie()
      .find((value) => value.startsWith("__Host-tm_session="));
    expect(cookie).toMatch(/; Path=\/(;|$)/);
    expect(cookie).toMatch(/; Secure/i);
    expect(cookie).toMatch(/; HttpOnly/i);
    expect(cookie).toMatch(/; SameSite=Lax/i);
    expect(cookie).not.toMatch(/; Domain=/i);
  });

  it("logs out by deleting the session and then leaving Access", async () => {
    const headers = await createSessionHeaders();

    const response = await fetchWith("/logout", {
      ...headers,
      "sec-fetch-site": "same-origin",
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/cdn-cgi/access/logout");
    expect(response.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
    expect(await countRows("auth_sessions")).toBe(0);
    expect((await fetchWith("/api/projects", headers)).status).toBe(401);
  });

  it("does not log out for a link on another site", async () => {
    const headers = await createSessionHeaders();

    const response = await fetchWith("/logout", {
      ...headers,
      "sec-fetch-site": "cross-site",
    });

    expect(response.status).toBe(403);
    expect(await countRows("auth_sessions")).toBe(1);
  });

  it("drops the sessions of a blocked user", async () => {
    const headers = await createSessionHeaders();

    await env.DB.prepare(
      "UPDATE users SET access_status = 'blocked' WHERE id = 'session-user'",
    ).run();

    expect(await countRows("auth_sessions")).toBe(0);
    expect((await fetchWith("/api/projects", headers)).status).toBe(401);
  });

  it("removes the sign-in records with the user", async () => {
    await createSessionHeaders();

    await env.DB.prepare("DELETE FROM users WHERE id = 'session-user'").run();

    expect(await countRows("auth_users")).toBe(0);
    expect(await countRows("auth_sessions")).toBe(0);
  });

  it("lists the enabled sign-in methods without authentication", async () => {
    const on = await fetchWith("/api/identity/methods", {});
    const off = await fetchWithEnv(
      "/api/identity/methods",
      {},
      { ACCESS_SIGN_IN: "false" },
    );

    expect(await on.json()).toEqual({ methods: ["access"] });
    expect(await off.json()).toEqual({ methods: [] });
  });
});
