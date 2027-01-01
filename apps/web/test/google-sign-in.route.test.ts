import { env } from "cloudflare:test";
import { SignJWT, exportJWK, generateKeyPair, type JWK } from "jose";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import worker from "../src/index";
import { resetDatabase } from "./helpers/db";

const ORIGIN = "https://localhost";
const CLIENT_ID = "test-google-client";

const GOOGLE_ENV = {
  AUTH_METHODS: "google",
  GOOGLE_CLIENT_ID: CLIENT_ID,
  GOOGLE_CLIENT_SECRET: "test-google-value",
  AUTH_ALLOWED_EMAILS: "@allowed.example",
};

let privateKey: CryptoKey;
let publicJwk: JWK;
let profile: Record<string, unknown>;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256", { extractable: true });
  privateKey = pair.privateKey;
  publicJwk = {
    ...(await exportJWK(pair.publicKey)),
    kid: "google-test",
    alg: "RS256",
  };
});

/** Google の token endpoint と公開鍵を差し替える。 */
const mockGoogle = () =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith("https://oauth2.googleapis.com/token")) {
      const idToken = await new SignJWT(profile)
        .setProtectedHeader({ alg: "RS256", kid: "google-test" })
        .setIssuer("https://accounts.google.com")
        .setAudience(CLIENT_ID)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey);
      return Response.json({
        access_token: "google-access",
        refresh_token: "google-refresh",
        id_token: idToken,
        token_type: "Bearer",
        expires_in: 3600,
      });
    }
    if (url.startsWith("https://www.googleapis.com/oauth2/v3/certs")) {
      return Response.json({ keys: [publicJwk] });
    }
    throw new Error(`unexpected request: ${url}`);
  });

const request = (
  path: string,
  init: RequestInit = {},
  overrides: Record<string, string> = GOOGLE_ENV,
) =>
  worker.fetch(
    new Request(`${ORIGIN}${path}`, { redirect: "manual", ...init }),
    { ...env, ...overrides } as never,
    { waitUntil() {}, passThroughOnException() {} } as never,
  );

const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");

/** ログインを始めて、Google から戻ってきた応答を返す。 */
async function signInWithGoogle(
  claims: Record<string, unknown>,
  { returnTo = "", overrides = GOOGLE_ENV as Record<string, string> } = {},
) {
  profile = {
    sub: "google-sub-1",
    name: "New Person",
    email: "person@allowed.example",
    email_verified: true,
    // Workspace のアカウント。
    hd: "allowed.example",
    ...claims,
  };
  const start = await request(
    `/api/identity/google${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`,
    {},
    overrides,
  );
  expect(start.status).toBe(302);
  const state = new URL(start.headers.get("location") ?? "").searchParams.get(
    "state",
  );
  return request(
    `/api/identity/callback/google?code=code&state=${state}`,
    { headers: { cookie: cookiesOf(start) } },
    overrides,
  );
}

const sessionCookie = (response: Response) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith("__Host-tm_session="))
    ?.split(";")[0];

const countRows = async (table: string) =>
  (
    await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{
      n: number;
    }>()
  )?.n;

const errorOf = (response: Response) =>
  new URL(response.headers.get("location") ?? "", ORIGIN).searchParams.get(
    "error",
  );

describe("Google sign-in", () => {
  let google: ReturnType<typeof mockGoogle>;

  beforeEach(async () => {
    await resetDatabase(env.DB);
    google = mockGoogle();
  });

  afterEach(() => google.mockRestore());

  it("sends the browser to Google with state and PKCE", async () => {
    const response = await request("/api/identity/google");

    const location = new URL(response.headers.get("location") ?? "");
    expect(location.origin).toBe("https://accounts.google.com");
    expect(location.searchParams.get("redirect_uri")).toBe(
      `${ORIGIN}/api/identity/callback/google`,
    );
    expect(location.searchParams.get("state")).toBeTruthy();
    expect(location.searchParams.get("code_challenge_method")).toBe("S256");
  });

  it("creates a new user who goes on to onboarding", async () => {
    const response = await signInWithGoogle({});

    const cookie = sessionCookie(response);
    expect(cookie).toBeTruthy();
    const onboarding = await request("/api/onboarding", {
      headers: { cookie: cookie ?? "" },
    });
    expect(onboarding.status).toBe(200);
    expect(await onboarding.json()).toMatchObject({
      email: "person@allowed.example",
    });
    expect(await countRows("users")).toBe(0);
  });

  it("keeps the same user the second time and stores no Google token", async () => {
    await signInWithGoogle({});
    await signInWithGoogle({});

    expect(await countRows("auth_users")).toBe(1);
    expect(await countRows("auth_accounts")).toBe(1);
    const account = await env.DB.prepare(
      "SELECT account_id, access_token, refresh_token, id_token FROM auth_accounts",
    ).first();
    expect(account).toEqual({
      account_id: "google-sub-1",
      access_token: null,
      refresh_token: null,
      id_token: null,
    });
  });

  it("rejects an unverified email without creating a user", async () => {
    const response = await signInWithGoogle({ email_verified: false });

    expect(errorOf(response)).toBe("email_not_verified");
    expect(sessionCookie(response)).toBeUndefined();
    expect(await countRows("auth_users")).toBe(0);
  });

  it("rejects an address whose owner Google does not vouch for", async () => {
    const response = await signInWithGoogle({ hd: undefined });

    expect(errorOf(response)).toBe("email_not_authoritative");
    expect(await countRows("auth_users")).toBe(0);
  });

  it("accepts a Gmail address without a hosted domain", async () => {
    const response = await signInWithGoogle(
      { email: "person@gmail.com", hd: undefined },
      { overrides: { ...GOOGLE_ENV, HOSTED_DEPLOYMENT: "true" } },
    );

    expect(sessionCookie(response)).toBeTruthy();
  });

  it("keeps the page a signed-out visitor opened", async () => {
    const page = "/projects/p1/invitations/i1/accept?from=mail";

    const redirect = await request(page);
    const login = new URL(redirect.headers.get("location") ?? "", ORIGIN);
    expect(login.pathname).toBe("/login");
    expect(login.searchParams.get("returnTo")).toBe(page);

    const failed = await signInWithGoogle(
      { email_verified: false },
      { returnTo: page },
    );
    const retry = new URL(failed.headers.get("location") ?? "", ORIGIN);
    expect(retry.searchParams.get("returnTo")).toBe(page);
    expect(retry.searchParams.get("error")).toBe("email_not_verified");

    const signedIn = await signInWithGoogle({}, { returnTo: page });
    expect(signedIn.headers.get("location")).toBe(page);
  });

  it("does not link a second Google account that only shares the email", async () => {
    await signInWithGoogle({});

    const response = await signInWithGoogle({ sub: "google-sub-2" });

    expect(errorOf(response)).toBe("account_not_linked");
    expect(sessionCookie(response)).toBeUndefined();
    expect(await countRows("auth_accounts")).toBe(1);
  });

  it("lets a self-hosted deployment register only allowed or invited people", async () => {
    const stranger = { email: "stranger@other.example" };

    const refused = await signInWithGoogle(stranger);
    expect(errorOf(refused)).toBe("signup_not_allowed");
    expect(await countRows("auth_users")).toBe(0);

    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO projects (id, name) VALUES ('invited-project', 'Invited')",
      ),
      env.DB.prepare(
        "INSERT INTO project_invitations (id, project_id, inviter_user_id, target_email, role, status, expires_at) VALUES ('inv-1', 'invited-project', 'owner', 'stranger@other.example', 'member', 'pending', datetime('now', '+1 day'))",
      ),
    ]);
    const invited = await signInWithGoogle(stranger);
    expect(sessionCookie(invited)).toBeTruthy();
  });

  it("lets anyone register on the hosted deployment", async () => {
    const response = await signInWithGoogle(
      { email: "stranger@other.example" },
      { overrides: { ...GOOGLE_ENV, HOSTED_DEPLOYMENT: "true" } },
    );

    expect(sessionCookie(response)).toBeTruthy();
  });

  it("rejects a callback whose state it did not issue", async () => {
    const response = await request(
      "/api/identity/callback/google?code=code&state=forged",
    );

    expect(sessionCookie(response)).toBeUndefined();
    expect(await countRows("auth_users")).toBe(0);
  });

  it.each([
    ["is not listed", { ...GOOGLE_ENV, AUTH_METHODS: "email_code" }],
    ["has no client secret", { ...GOOGLE_ENV, GOOGLE_CLIENT_SECRET: "" }],
  ])("is unavailable when Google %s", async (_name, overrides) => {
    const methods = await request("/api/identity/methods", {}, overrides);
    const start = await request("/api/identity/google", {}, overrides);
    const callback = await request(
      "/api/identity/callback/google?code=code&state=state",
      {},
      overrides,
    );

    expect(await methods.json()).toEqual({ methods: ["access"] });
    expect(start.status).toBe(404);
    expect(callback.status).toBe(404);
  });

  it("returns to the consent page after signing in", async () => {
    const overrides = { ...GOOGLE_ENV, HOSTED_DEPLOYMENT: "true" };
    const consent = "/oauth/authorize?client_id=abc&state=xyz";

    const redirect = await request(consent, {}, overrides);
    const login = new URL(redirect.headers.get("location") ?? "");
    expect(login.pathname).toBe("/login");
    expect(login.searchParams.get("returnTo")).toBe(consent);

    const response = await signInWithGoogle(
      {},
      { returnTo: consent, overrides },
    );
    expect(response.headers.get("location")).toBe(consent);
  });

  it.each([
    "https://evil.example/",
    "//evil.example",
    "/\\evil.example",
    "/.//evil.example",
    "/a/..//evil.example",
  ])("does not return to %s", async (returnTo) => {
    const response = await signInWithGoogle({}, { returnTo });

    expect(response.headers.get("location")).toBe("/");
  });
});
