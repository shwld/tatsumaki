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

/** ブラウザで承認し、アプリに戻る URL を返す。 */
async function decide(
  headers: Record<string, string>,
  decision: "approve" | "deny" = "approve",
  origin = ORIGIN,
) {
  return request("/api/identity/desktop/start", {
    method: "POST",
    headers: { ...headers, origin },
    body: new URLSearchParams({ ...(await params()), decision }),
  });
}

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
    const codes = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM desktop_login_codes",
    ).first<{ n: number }>();
    expect(codes?.n).toBe(0);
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
    const approval = await decide(
      await signIn(),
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

  it("rejects a malformed start request", async () => {
    const response = await request(
      "/api/identity/desktop/start?challenge=x&state=y&port=80",
    );

    expect(response.status).toBe(400);
  });
});
