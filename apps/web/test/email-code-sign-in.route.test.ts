import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { resetDatabase } from "./helpers/db";

const ORIGIN = "https://localhost";
const send = vi.fn(async (_message: Record<string, string>) => {});

const EMAIL_ENV = {
  AUTH_METHODS: "email_code",
  AUTH_ALLOWED_EMAILS: "@allowed.example",
  EMAIL_FROM: "login@tatsumaki.example",
  EMAIL: { send },
};

const request = (
  path: string,
  init: RequestInit = {},
  overrides: Record<string, unknown> = EMAIL_ENV,
) =>
  worker.fetch(
    new Request(`${ORIGIN}${path}`, { redirect: "manual", ...init }),
    { ...env, ...overrides } as never,
    { waitUntil() {}, passThroughOnException() {} } as never,
  );

const post = (
  path: string,
  body: unknown,
  overrides?: Record<string, unknown>,
  headers: Record<string, string> = { origin: ORIGIN },
) =>
  request(
    path,
    {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    },
    overrides,
  );

const requestCode = (email: string, overrides?: Record<string, unknown>) =>
  post("/api/identity/email-code", { email }, overrides);

const verify = (email: string, code: string, returnTo?: string) =>
  post("/api/identity/email-code/verify", { email, code, returnTo });

const sentCode = () => {
  const text = send.mock.calls.at(-1)?.[0].text ?? "";
  return /\d{6}/.exec(text)?.[0] ?? "";
};

const wrongCode = () => (sentCode() === "000000" ? "000001" : "000000");

const count = async (table: string) =>
  (
    await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{
      n: number;
    }>()
  )?.n;

beforeEach(async () => {
  await resetDatabase(env.DB);
  send.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe("email code sign-in", () => {
  it("signs a new user in with the code sent by mail", async () => {
    expect((await requestCode(" Person@Allowed.example ")).status).toBe(200);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "login@tatsumaki.example",
        to: "person@allowed.example",
      }),
    );

    const response = await verify(
      "person@allowed.example",
      sentCode(),
      "/projects",
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ redirectTo: "/projects" });
    const cookie = response.headers.getSetCookie()[0]?.split(";")[0] ?? "";
    expect(cookie).toContain("__Host-tm_session=");

    const me = await request("/api/onboarding", { headers: { cookie } });
    expect(me.status).toBe(200);
    // 利用者の行は onboarding まで作らない(ADR-0011)。
    expect(await count("users")).toBe(0);
    expect(await count("auth_users")).toBe(1);
  });

  it("keeps a Google account closed to email codes", async () => {
    await requestCode("person@allowed.example");
    await verify("person@allowed.example", sentCode());
    await env.DB.prepare(
      `INSERT INTO auth_accounts
         (id, user_id, account_id, provider_id, created_at, updated_at)
       SELECT 'a1', id, 'google-sub-1', 'google', 1, 1 FROM auth_users`,
    ).run();
    await env.DB.prepare("DELETE FROM auth_sessions").run();
    await env.DB.prepare("DELETE FROM auth_rate_limits").run();

    await requestCode("person@allowed.example");
    const response = await verify("person@allowed.example", sentCode());
    expect(await response.json()).toEqual({ error: "google_account" });
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await count("auth_sessions")).toBe(0);
  });

  it("signs an email code user in again", async () => {
    await requestCode("person@allowed.example");
    await verify("person@allowed.example", sentCode());
    await env.DB.prepare("DELETE FROM auth_rate_limits").run();

    await requestCode("person@allowed.example");
    const response = await verify("person@allowed.example", sentCode());
    expect(response.status).toBe(200);
    expect(await count("auth_users")).toBe(1);
  });

  it("does not redirect to another site", async () => {
    await requestCode("person@allowed.example");
    const response = await verify(
      "person@allowed.example",
      sentCode(),
      "https://elsewhere.example/",
    );
    expect(await response.json()).toEqual({ redirectTo: "/" });
  });

  it("rejects an address that may not register", async () => {
    await requestCode("person@other.example");
    const response = await verify("person@other.example", sentCode());
    expect(await response.json()).toEqual({ error: "signup_not_allowed" });
    expect(await count("auth_users")).toBe(0);
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("rejects a code for another address", async () => {
    await requestCode("person@allowed.example");
    const response = await verify("else@allowed.example", sentCode());
    expect(await response.json()).toEqual({ error: "invalid_code" });
    expect(await count("auth_sessions")).toBe(0);
  });

  it("rejects an expired code", async () => {
    await requestCode("person@allowed.example");
    await env.DB.prepare("UPDATE auth_verifications SET expires_at = 1").run();
    const response = await verify("person@allowed.example", sentCode());
    expect(await response.json()).toEqual({ error: "expired_code" });
  });

  it("stops after three wrong codes", async () => {
    await requestCode("person@allowed.example");
    for (let attempt = 0; attempt < 3; attempt++) {
      const wrong = await verify("person@allowed.example", wrongCode());
      expect(await wrong.json()).toEqual({ error: "invalid_code" });
    }
    const response = await verify("person@allowed.example", sentCode());
    expect(await response.json()).toEqual({ error: "too_many_attempts" });
  });

  it("limits sending per address, by minute and by hour", async () => {
    const start = Date.now();
    const now = vi.spyOn(Date, "now").mockReturnValue(start);
    expect((await requestCode("person@allowed.example")).status).toBe(200);
    const limited = await requestCode("person@allowed.example");
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("60");

    for (let minute = 1; minute < 5; minute++) {
      now.mockReturnValue(start + minute * 61_000);
      expect((await requestCode("person@allowed.example")).status).toBe(200);
    }
    now.mockReturnValue(start + 5 * 61_000);
    expect((await requestCode("person@allowed.example")).status).toBe(429);
    now.mockReturnValue(start + 3_700_000);
    expect((await requestCode("person@allowed.example")).status).toBe(200);
  });

  it("limits sending per IP address", async () => {
    for (let index = 0; index < 20; index++) {
      const response = await requestCode(`person${index}@allowed.example`);
      expect(response.status).toBe(200);
    }
    expect((await requestCode("another@allowed.example")).status).toBe(429);
    expect(send).toHaveBeenCalledTimes(20);
  });

  it("fails the sign-in when the mail cannot be sent", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    send.mockRejectedValueOnce(new Error("unavailable"));
    const response = await requestCode("person@allowed.example");
    expect(response.status).toBe(502);
  });

  it("refuses requests from another origin", async () => {
    const response = await post(
      "/api/identity/email-code",
      { email: "person@allowed.example" },
      EMAIL_ENV,
      { origin: "https://elsewhere.example" },
    );
    expect(response.status).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ["is not listed", { ...EMAIL_ENV, AUTH_METHODS: "google" }],
    ["has no binding", { ...EMAIL_ENV, EMAIL: undefined }],
    ["is hosted", { ...EMAIL_ENV, HOSTED_DEPLOYMENT: "true" }],
    [
      "logs codes on the hosted service",
      {
        ...EMAIL_ENV,
        HOSTED_DEPLOYMENT: "true",
        AUTH_NONPRODUCTION: "true",
        EMAIL_SENDER: "log",
      },
    ],
  ])("is unavailable when it %s", async (_name, overrides) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const methods = await request("/api/identity/methods", {}, overrides);
    expect(await methods.json()).toEqual({
      methods: expect.not.arrayContaining(["email_code"]),
    });
    const sent = await requestCode("person@allowed.example", overrides);
    expect(sent.status).toBe(404);
    const verified = await post(
      "/api/identity/email-code/verify",
      { email: "person@allowed.example", code: "000000" },
      overrides,
    );
    expect(verified.status).toBe(404);
    expect(send).not.toHaveBeenCalled();
  });

  it("is offered on staging and previews of the hosted service", async () => {
    const response = await request(
      "/api/identity/methods",
      {},
      { ...EMAIL_ENV, HOSTED_DEPLOYMENT: "true", AUTH_NONPRODUCTION: "true" },
    );
    expect(await response.json()).toEqual({
      methods: ["access", "email_code"],
    });
  });

  it("can be used together with Google, and logs codes in development", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const overrides = {
      ...EMAIL_ENV,
      AUTH_METHODS: "google,email_code",
      GOOGLE_CLIENT_ID: "test-google-client",
      GOOGLE_CLIENT_SECRET: "test-google-value",
      EMAIL_SENDER: "log",
    };
    const methods = await request("/api/identity/methods", {}, overrides);
    expect(await methods.json()).toEqual({
      methods: ["access", "google", "email_code"],
    });
    await requestCode("person@allowed.example", overrides);
    expect(log).toHaveBeenCalledWith(
      expect.stringMatching(/person@allowed\.example: \d{6}$/),
    );
  });

  it("sends a signed-out visitor to the login screen with the path", async () => {
    const response = await request(
      "/projects",
      {},
      { ...EMAIL_ENV, ACCESS_SIGN_IN: "false" },
    );
    expect(response.headers.get("location")).toBe(
      "/login?returnTo=%2Fprojects",
    );
  });
});
