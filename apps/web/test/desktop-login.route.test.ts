import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import worker from "../src/index";
import { resetDatabase } from "./helpers/db";
import { createSessionHeaders } from "./helpers/sign-in";

const ORIGIN = "https://localhost";
const VERIFIER = "v".repeat(43);
const STATE = "s".repeat(43);

const challengeOf = async (verifier: string) =>
  btoa(
    String.fromCharCode(
      ...new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(verifier),
        ),
      ),
    ),
  )
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

const request = (path: string, init: RequestInit = {}) =>
  worker.fetch(
    new Request(`${ORIGIN}${path}`, { redirect: "manual", ...init }),
    env as never,
    { waitUntil() {}, passThroughOnException() {} } as never,
  );

const params = async () => ({
  challenge: await challengeOf(VERIFIER),
  state: STATE,
  port: "49152",
});

const startPath = async () =>
  `/api/identity/desktop/start?${new URLSearchParams(await params())}`;

const signIn = () =>
  createSessionHeaders({
    userId: "desktop-user",
    email: "desktop@example.com",
  });

/** 承認画面を開き、その nonce を返す。 */
async function openConsent(headers: Record<string, string>) {
  const page = await request(await startPath(), { headers });
  return (await page.text()).match(/name="nonce" value="([^"]+)"/)?.[1] ?? "";
}

const submit = (
  headers: Record<string, string>,
  nonce: string,
  decision: "approve" | "deny" = "approve",
  origin = ORIGIN,
) =>
  request("/api/identity/desktop/start", {
    method: "POST",
    headers: { ...headers, origin },
    body: new URLSearchParams({ nonce, decision }),
  });

/** ブラウザで承認し、アプリに戻る URL を返す。 */
async function decide(
  headers: Record<string, string>,
  decision: "approve" | "deny" = "approve",
) {
  return submit(headers, await openConsent(headers), decision);
}

const codeCount = async () =>
  (
    await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM desktop_login_codes",
    ).first<{ n: number }>()
  )?.n;

const callbackOf = async (response: Response) => {
  const url = (await response.text()).match(/url=([^"]+)"/)?.[1] ?? "";
  return new URL(url.replaceAll("&amp;", "&"));
};

const issueCode = async () => {
  const response = await decide(await signIn());
  return (await callbackOf(response)).searchParams.get("code") ?? "";
};

const exchange = (code: string, verifier = VERIFIER, origin = ORIGIN) =>
  request("/api/identity/desktop/exchange", {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ code, verifier }),
  });

beforeEach(() => resetDatabase(env.DB));

describe("desktop sign-in", () => {
  it("sends a browser without a session to the login screen and back", async () => {
    const path = await startPath();
    const response = await request(path);

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      `/login?returnTo=${encodeURIComponent(path)}`,
    );
  });

  it("asks before issuing a code", async () => {
    const response = await request(await startPath(), {
      headers: await signIn(),
    });

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("desktop@example.com");
    expect(await codeCount()).toBe(0);
  });

  it("gives the app a session for the approving user, once", async () => {
    const code = await issueCode();

    const first = await exchange(code);
    expect(first.status).toBe(200);
    const cookie = first.headers.getSetCookie()[0]?.split(";")[0] ?? "";
    const me = await request("/api/onboarding", { headers: { cookie } });
    expect(await me.json()).toMatchObject({ email: "desktop@example.com" });

    const second = await exchange(code);
    expect(second.status).toBe(400);
    expect(second.headers.getSetCookie()).toEqual([]);
  });

  it("rejects another verifier and spends the code", async () => {
    const code = await issueCode();

    const wrong = await exchange(code, "w".repeat(43));
    expect(wrong.status).toBe(400);
    expect(wrong.headers.getSetCookie()).toEqual([]);
    expect((await exchange(code)).status).toBe(400);
  });

  it("rejects an expired code", async () => {
    const code = await issueCode();
    await env.DB.prepare("UPDATE desktop_login_codes SET expires_at = ?1")
      .bind(Date.now() - 1)
      .run();

    expect((await exchange(code)).status).toBe(400);
  });

  it("returns no code when the user denies", async () => {
    const callback = await callbackOf(await decide(await signIn(), "deny"));

    expect(callback.origin).toBe("http://127.0.0.1:49152");
    expect(callback.searchParams.get("error")).toBe("access_denied");
    expect(callback.searchParams.get("code")).toBeNull();
  });

  it("refuses an approval or exchange from another origin", async () => {
    const headers = await signIn();
    const approval = await submit(
      headers,
      await openConsent(headers),
      "approve",
      "https://evil.example",
    );
    expect(approval.status).toBe(403);
    const response = await exchange(
      "c".repeat(43),
      VERIFIER,
      "https://evil.example",
    );
    expect(response.status).toBe(403);
  });

  it("issues no code when the account changed after the screen", async () => {
    const nonce = await openConsent(await signIn());
    const other = await createSessionHeaders({
      userId: "other-user",
      email: "other@example.com",
    });

    expect((await submit(other, nonce)).status).toBe(400);
    expect(await codeCount()).toBe(0);
  });

  it("issues one code per screen, and none after it expired", async () => {
    const headers = await signIn();
    const nonce = await openConsent(headers);
    expect((await submit(headers, nonce)).status).toBe(200);
    expect((await submit(headers, nonce)).status).toBe(400);
    expect(await codeCount()).toBe(1);

    const expired = await openConsent(headers);
    await env.DB.prepare("UPDATE oauth_consent_nonces SET expires_at = ?1")
      .bind(Date.now() - 1)
      .run();
    expect((await submit(headers, expired)).status).toBe(400);
    expect(await codeCount()).toBe(1);
  });

  it("does not extend the browser session it only reads", async () => {
    const headers = await signIn();
    // 延長の時期を過ぎたセッションにする。
    const expiresAt = Date.now() + 60 * 60 * 1000;
    await env.DB.prepare("UPDATE auth_sessions SET expires_at = ?1")
      .bind(expiresAt)
      .run();

    expect((await decide(headers)).status).toBe(200);
    const row = await env.DB.prepare(
      "SELECT expires_at FROM auth_sessions",
    ).first<{ expires_at: number }>();
    expect(row?.expires_at).toBe(expiresAt);
  });

  it("rejects a malformed start request", async () => {
    const response = await request(
      "/api/identity/desktop/start?challenge=x&state=y&port=80",
    );

    expect(response.status).toBe(400);
  });
});
