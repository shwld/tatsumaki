import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { normalizeUserEmail } from "../src/application/usecases/current-user-input";
import worker from "../src/index";
import wranglerDevConfig from "../wrangler.dev.toml?raw";
import { resetDatabase } from "./helpers/db";

const ORIGIN = "https://localhost";
const DEV_ENV = { DEV_LOGIN: "true", DEV_AUTH_EMAIL: "dev@localhost.test" };

const request = (
  path: string,
  init: RequestInit = {},
  overrides: Record<string, string> = DEV_ENV,
) =>
  worker.fetch(
    new Request(`${ORIGIN}${path}`, { redirect: "manual", ...init }),
    { ...env, ...overrides } as never,
    { waitUntil() {}, passThroughOnException() {} } as never,
  );

const login = (email: string, overrides?: Record<string, string>) =>
  request(
    "/api/identity/dev-login",
    {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email }),
    },
    overrides,
  );

const cookieOf = (response: Response) =>
  response.headers.getSetCookie()[0]?.split(";")[0] ?? "";

const signedInEmail = async (response: Response) =>
  ((await response.json()) as { email?: string }).email;

beforeEach(() => resetDatabase(env.DB));

describe("development sign-in", () => {
  it("signs in as DEV_AUTH_EMAIL without any Access value", async () => {
    const overrides = {
      ...DEV_ENV,
      ACCESS_AUD: "",
      ACCESS_TEAM_DOMAIN: "",
      ACCESS_SIGN_IN: "false",
    };
    const first = await request("/api/onboarding", {}, overrides);
    expect(first.status).toBe(200);
    const cookie = cookieOf(first);
    expect(cookie).toContain("__Host-tm_session=");
    expect(await signedInEmail(first)).toBe("dev@localhost.test");

    // 発行したセッションを使い回し、作り直さない。
    const second = await request(
      "/api/onboarding",
      { headers: { cookie } },
      overrides,
    );
    expect(second.status).toBe(200);
    expect(second.headers.getSetCookie()).toEqual([]);
  });

  it("keeps the ID of an existing user with that address", async () => {
    await env.DB.prepare(
      `INSERT INTO users (id, display_name, email, access_status)
       VALUES ('dev|local', 'dev', 'dev@localhost.test', 'allowed')`,
    ).run();
    await request("/api/onboarding");
    const row = await env.DB.prepare("SELECT id FROM auth_users").first();
    expect(row).toEqual({ id: "dev|local" });
  });

  it("keeps the development user whose profile address was changed", async () => {
    await env.DB.prepare(
      `INSERT INTO users (id, display_name, email, access_status)
       VALUES ('dev|local', 'dev', 'other@example.com', 'allowed')`,
    ).run();
    await request("/api/onboarding");
    const rows = await env.DB.prepare("SELECT id FROM auth_users").all();
    expect(rows.results).toEqual([{ id: "dev|local" }]);
  });

  it("uses the development user ID that the seed script writes to", async () => {
    await request("/api/onboarding");
    const row = await env.DB.prepare("SELECT id FROM auth_users").first();
    expect(row).toEqual({ id: "dev|local" });
  });

  it("signs in as the posted address", async () => {
    const response = await login("newcomer@localhost.test", {
      DEV_LOGIN: "true",
    });
    expect(response.status).toBe(200);
    const me = await request(
      "/api/onboarding",
      { headers: { cookie: cookieOf(response) } },
      { DEV_LOGIN: "true" },
    );
    expect(await signedInEmail(me)).toBe("newcomer@localhost.test");
  });

  it.each([
    ["the variable is not set", { DEV_AUTH_EMAIL: "dev@localhost.test" }],
    ["hosted", { ...DEV_ENV, HOSTED_DEPLOYMENT: "true" }],
    [
      "billed by the Control Plane",
      { ...DEV_ENV, ENTITLEMENT_MODE: "control-plane" },
    ],
  ])("is unavailable when %s", async (_name, overrides) => {
    const posted = await login("newcomer@localhost.test", overrides);
    expect(posted.status).toBe(404);
    const automatic = await request("/api/onboarding", {}, overrides);
    expect(automatic.status).toBe(401);
    expect(automatic.headers.getSetCookie()).toEqual([]);
  });
});

describe("local development config", () => {
  it("uses a DEV_AUTH_EMAIL that onboarding accepts", () => {
    const email = wranglerDevConfig.match(/^DEV_AUTH_EMAIL = "(.*)"$/m)?.[1];

    expect(normalizeUserEmail(email ?? "").isOk()).toBe(true);
  });
});
