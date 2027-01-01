import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { linkGoogleToAccessUser } from "../src/infrastructure/auth/auth-links";
import { D1AccessIdentities } from "../src/infrastructure/db/repositories/d1-access-identities";
import { createAccessJwt, createAuthHeaders } from "./helpers/access-jwt";
import { resetDatabase } from "./helpers/db";
import {
  cookiesOf,
  countRows,
  errorOf,
  GOOGLE_ENV,
  mockGoogle,
  ORIGIN,
  request,
  returnFromGoogle,
  sessionCookie,
} from "./helpers/google";

const gmail = (address: string, sub = "google-sub-1") => ({
  email: address,
  sub,
  hd: undefined,
});

/** 利用者が Access で 1 回アクセスする。 */
async function visitThroughAccess(sub: string, email: string) {
  const headers = await createAuthHeaders({ sub, email });
  expect((await request("/api/auth/me", { headers })).status).toBe(200);
  return headers;
}

async function signInWithGoogle(claims: Record<string, unknown>) {
  const start = await request("/api/identity/google");
  return returnFromGoogle(start, claims);
}

/** ログインした利用者の ID。Access を止めた状態で確かめる。 */
async function signedInAs(cookie: string | undefined) {
  const response = await request(
    "/api/auth/me",
    { headers: { cookie: cookie ?? "" } },
    { ...GOOGLE_ENV, ACCESS_SIGN_IN: "false" },
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { id: string }).id;
}

const linkedSubs = async (userId: string) =>
  (
    await env.DB.prepare(
      "SELECT account_id FROM auth_accounts WHERE user_id = ?1",
    )
      .bind(userId)
      .all<{ account_id: string }>()
  ).results.map((row) => row.account_id);

let google: ReturnType<typeof mockGoogle>;

beforeEach(async () => {
  await resetDatabase(env.DB);
  google = mockGoogle();
});
afterEach(() => {
  google.mockRestore();
  vi.restoreAllMocks();
});

describe("Access identities", () => {
  const recorded = async () =>
    (await env.DB.prepare("SELECT user_id, email FROM access_identities").all())
      .results;

  it("records the email that Access proved, and keeps it current", async () => {
    await visitThroughAccess("access|a", "Old@gmail.com");
    expect(await recorded()).toEqual([
      { user_id: "access|a", email: "old@gmail.com" },
    ]);

    await visitThroughAccess("access|a", "new@gmail.com");
    expect(await recorded()).toEqual([
      { user_id: "access|a", email: "new@gmail.com" },
    ]);
  });

  it("does not record a visitor who has not onboarded", async () => {
    await request("/api/onboarding", {
      headers: { "Cf-Access-Jwt-Assertion": await createAccessJwt() },
    });
    expect(await recorded()).toEqual([]);
  });

  it("is removed with the user", async () => {
    await visitThroughAccess("access|a", "a@gmail.com");
    await env.DB.prepare("DELETE FROM users").run();
    expect(await recorded()).toEqual([]);
  });
});

describe("first Google sign-in of an existing user", () => {
  it("enters the account whose Access email matches", async () => {
    await visitThroughAccess("access|a", "a@gmail.com");

    const response = await signInWithGoogle(gmail("A@gmail.com"));

    expect(await signedInAs(sessionCookie(response))).toBe("access|a");
    expect(await countRows("auth_users")).toBe(1);
    expect(await linkedSubs("access|a")).toEqual(["google-sub-1"]);

    const again = await signInWithGoogle(gmail("a@gmail.com"));
    expect(await signedInAs(sessionCookie(again))).toBe("access|a");
  });

  it("creates a new user when no Access email matches", async () => {
    await visitThroughAccess("access|a", "a@gmail.com");
    // プロフィールのメールは本人が自由に書き換えられるので、照合しない。
    await env.DB.prepare(
      "UPDATE users SET email = 'someone@gmail.com' WHERE id = 'access|a'",
    ).run();

    const response = await signInWithGoogle({
      ...gmail("someone@gmail.com"),
    });

    // 新しい利用者の登録の可否が問われる。
    expect(errorOf(response)).toBe("signup_not_allowed");
    expect(await countRows("auth_accounts")).toBe(0);
  });

  it("refuses when several accounts match", async () => {
    await visitThroughAccess("access|a", "a@gmail.com");
    await visitThroughAccess("access|b", "a@gmail.com");

    const response = await signInWithGoogle(gmail("a@gmail.com"));

    expect(errorOf(response)).toBe("account_ambiguous");
    expect(sessionCookie(response)).toBeUndefined();
    expect(await countRows("auth_users")).toBe(0);
  });

  it("does not link a Workspace address automatically", async () => {
    await visitThroughAccess("access|a", "person@allowed.example");

    const response = await signInWithGoogle({});

    expect(errorOf(response)).toBe("link_required");
    expect(await countRows("auth_users")).toBe(0);
  });

  it("does not add a second Google account", async () => {
    await visitThroughAccess("access|a", "a@gmail.com");
    await signInWithGoogle(gmail("a@gmail.com"));

    const response = await signInWithGoogle(
      gmail("a@gmail.com", "google-sub-2"),
    );

    expect(errorOf(response)).toBe("account_not_linked");
    expect(await linkedSubs("access|a")).toEqual(["google-sub-1"]);
  });
});

describe("adding Google while signed in through Access", () => {
  const status = async (
    headers: Record<string, string>,
    overrides: Record<string, unknown> = GOOGLE_ENV,
  ) =>
    (await request("/api/identity/link-google", { headers }, overrides)).json();

  async function addGoogle(
    headers: Record<string, string>,
    claims: Record<string, unknown>,
  ) {
    const start = await request("/api/identity/link-google/start", {
      headers,
    });
    expect(start.status).toBe(302);
    return returnFromGoogle(start, claims, { headers });
  }

  it("links a Google account with another address", async () => {
    const headers = await visitThroughAccess("access|a", "a@work.example");
    expect(await status(headers)).toEqual({ available: true, linked: false });

    const response = await addGoogle(headers, gmail("private@gmail.com"));

    expect(response.headers.get("location")).toBe("/account");
    expect(await linkedSubs("access|a")).toEqual(["google-sub-1"]);
    expect(await status(headers)).toEqual({ available: true, linked: true });
    const signIn = await signInWithGoogle(gmail("private@gmail.com"));
    expect(await signedInAs(sessionCookie(signIn))).toBe("access|a");
  });

  it("lets a later Google sign-in link after the flow was left", async () => {
    const headers = await visitThroughAccess("access|a", "a@gmail.com");
    await request("/api/identity/link-google/start", { headers });

    const response = await signInWithGoogle(gmail("a@gmail.com"));

    expect(await signedInAs(sessionCookie(response))).toBe("access|a");
  });

  it("refuses a Google account that belongs to another user", async () => {
    await visitThroughAccess("access|b", "b@gmail.com");
    await signInWithGoogle(gmail("b@gmail.com"));
    const headers = await visitThroughAccess("access|a", "a@gmail.com");

    const response = await addGoogle(headers, gmail("b@gmail.com"));

    expect(errorOf(response)).toBe("account_already_linked_to_different_user");
    expect(await linkedSubs("access|a")).toEqual([]);
  });

  it("is gone once Access sign-in is turned off", async () => {
    const headers = await visitThroughAccess("access|a", "a@gmail.com");
    const off = { ...GOOGLE_ENV, ACCESS_SIGN_IN: "false" };

    expect(await status(headers, off)).toEqual({
      available: false,
      linked: false,
    });
    const start = await request(
      "/api/identity/link-google/start",
      { headers },
      off,
    );
    expect(start.status).toBe(404);
  });

  it("cannot be started by another site or without Access", async () => {
    const headers = await visitThroughAccess("access|a", "a@gmail.com");

    const crossSite = await request("/api/identity/link-google/start", {
      headers: { ...headers, "sec-fetch-site": "cross-site" },
    });
    expect(crossSite.status).toBe(403);
    expect((await request("/api/identity/link-google/start")).status).toBe(404);
  });

  it("does not link to an account other than the one signed in", async () => {
    await visitThroughAccess("access|b", "b@gmail.com");
    const other = await signInWithGoogle(gmail("b@gmail.com"));
    const headers = await visitThroughAccess("access|a", "a@gmail.com");

    const start = await request("/api/identity/link-google/start", {
      headers: { ...headers, cookie: sessionCookie(other) ?? "" },
    });

    expect(start.status).toBe(404);
  });
});

describe("changes between matching and linking", () => {
  const link = (userId: string) =>
    linkGoogleToAccessUser(env.DB, {
      userId,
      email: "a@gmail.com",
      sub: "google-sub-1",
    });

  it("does not link a user who no longer has the email", async () => {
    await visitThroughAccess("access|a", "a@gmail.com");
    await visitThroughAccess("access|a", "moved@gmail.com");
    await visitThroughAccess("access|b", "a@gmail.com");

    expect(await link("access|a")).toBe(false);
    expect(await countRows("auth_users")).toBe(0);
  });

  it("does not link once several users have the email", async () => {
    await visitThroughAccess("access|a", "a@gmail.com");
    await visitThroughAccess("access|b", "a@gmail.com");

    expect(await link("access|a")).toBe(false);
    expect(await countRows("auth_users")).toBe(0);
  });
});

describe("a blocked user", () => {
  const block = () =>
    env.DB.prepare(
      "UPDATE users SET access_status = 'blocked' WHERE id = 'access|a'",
    ).run();

  it("is not linked by a first sign-in", async () => {
    await visitThroughAccess("access|a", "a@gmail.com");
    await block();

    const response = await signInWithGoogle(gmail("a@gmail.com"));

    expect(errorOf(response)).toBe("link_required");
    expect(await countRows("auth_users")).toBe(0);
  });

  // 停止の確認のあとに停止されても、書き込みの時点で拒否する。
  it.each([
    `INSERT INTO auth_users (id, name, email, email_verified, created_at, updated_at)
     VALUES ('access|a', '', 'a@gmail.com', 1, 1, 1)`,
    `INSERT INTO auth_accounts (id, user_id, account_id, provider_id, created_at, updated_at)
     VALUES ('x', 'access|a', 'sub', 'google', 1, 1)`,
    `INSERT INTO auth_sessions (id, user_id, token, expires_at, created_at, updated_at)
     VALUES ('x', 'access|a', 'x', 9999999999999, 1, 1)`,
  ])("gets no new login record: %s", async (statement) => {
    await visitThroughAccess("access|a", "a@gmail.com");
    await block();

    await expect(env.DB.prepare(statement).run()).rejects.toThrow(
      "blocked user",
    );
  });

  it("cannot start adding Google", async () => {
    const headers = await visitThroughAccess("access|a", "a@gmail.com");
    await block();

    const start = await request("/api/identity/link-google/start", {
      headers,
    });

    expect(start.status).toBe(404);
    expect(await countRows("auth_users")).toBe(0);
    expect(await countRows("auth_sessions")).toBe(0);
  });

  it("cannot finish adding Google started before the block", async () => {
    const headers = await visitThroughAccess("access|a", "a@gmail.com");
    const start = await request("/api/identity/link-google/start", {
      headers,
    });
    await block();

    await returnFromGoogle(start, gmail("a@gmail.com"), { headers });

    expect(await countRows("auth_accounts")).toBe(0);
  });
});

describe("the email that authorizes a session", () => {
  const loginEmail = async () =>
    (
      await env.DB.prepare(
        "SELECT email FROM auth_users WHERE id = 'access|a'",
      ).first<{ email: string }>()
    )?.email;

  it("is the one Google proved, not the Access one", async () => {
    const headers = await visitThroughAccess("access|a", "a@work.example");
    const start = await request("/api/identity/link-google/start", {
      headers,
    });
    await returnFromGoogle(start, gmail("private@gmail.com"), { headers });
    // 追加しただけでは変えない。
    expect(await loginEmail()).toBe("a@work.example");

    await signInWithGoogle(gmail("private@gmail.com"));
    expect(await loginEmail()).toBe("private@gmail.com");

    await signInWithGoogle(gmail("renamed@gmail.com"));
    expect(await loginEmail()).toBe("renamed@gmail.com");
  });

  it("is left alone for a blocked user", async () => {
    await visitThroughAccess("access|a", "a@gmail.com");
    await signInWithGoogle(gmail("a@gmail.com"));
    await env.DB.prepare(
      "UPDATE users SET access_status = 'blocked' WHERE id = 'access|a'",
    ).run();

    await signInWithGoogle(gmail("renamed@gmail.com"));

    expect(await loginEmail()).toBe("a@gmail.com");
  });

  it("stays as it was when adding Google fails", async () => {
    const headers = await visitThroughAccess("access|a", "a@work.example");
    const start = await request("/api/identity/link-google/start", {
      headers,
    });
    await env.DB.prepare(
      "UPDATE users SET access_status = 'blocked' WHERE id = 'access|a'",
    ).run();

    await returnFromGoogle(start, gmail("private@gmail.com"), { headers });

    expect(await loginEmail()).toBe("a@work.example");
    expect(await countRows("auth_accounts")).toBe(0);
  });

  it("refuses when another login already uses the proven email", async () => {
    await visitThroughAccess("access|a", "a@gmail.com");
    await signInWithGoogle(gmail("a@gmail.com"));
    await visitThroughAccess("access|b", "b@gmail.com");
    await signInWithGoogle(gmail("b@gmail.com", "google-sub-2"));

    const response = await signInWithGoogle(gmail("b@gmail.com"));

    expect(errorOf(response)).toBe("email_in_use");
    expect(sessionCookie(response)).toBeUndefined();
  });

  it("keeps no Google tokens when the same account is added again", async () => {
    const headers = await visitThroughAccess("access|a", "a@gmail.com");
    for (let i = 0; i < 2; i += 1) {
      const start = await request("/api/identity/link-google/start", {
        headers,
      });
      await returnFromGoogle(start, gmail("a@gmail.com"), { headers });
    }

    expect(
      await env.DB.prepare(
        "SELECT access_token, refresh_token, id_token FROM auth_accounts",
      ).first(),
    ).toEqual({ access_token: null, refresh_token: null, id_token: null });
  });
});

describe("first email code sign-in of an existing user", () => {
  beforeEach(async () => {
    await env.DB.prepare("DELETE FROM auth_rate_limits").run();
  });
  const send = vi.fn(async (_message: Record<string, string>) => {});
  const EMAIL_ENV = {
    AUTH_METHODS: "email_code",
    AUTH_ALLOWED_EMAILS: "",
    EMAIL_FROM: "login@tatsumaki.example",
    EMAIL: { send },
  };

  async function signInWithCode(email: string, typed?: "wrong") {
    const post = (path: string, body: unknown) =>
      request(
        path,
        {
          method: "POST",
          headers: { "content-type": "application/json", origin: ORIGIN },
          body: JSON.stringify(body),
        },
        EMAIL_ENV,
      );
    await post("/api/identity/email-code", { email });
    const sent = /\d{6}/.exec(send.mock.calls.at(-1)?.[0].text ?? "")?.[0];
    const code =
      typed === "wrong" ? (sent === "000000" ? "000001" : "000000") : sent;
    return post("/api/identity/email-code/verify", { email, code });
  }

  it("enters the account whose Access email matches", async () => {
    await visitThroughAccess("access|a", "a@work.example");

    const response = await signInWithCode("a@work.example");

    expect(await signedInAs(cookiesOf(response))).toBe("access|a");
    expect(await countRows("auth_users")).toBe(1);
  });

  it.each([
    ["moved to another user", "access|b"],
    ["shared with another user", "access|a"],
  ])("refuses when the email %s after matching", async (_name, owner) => {
    await visitThroughAccess("access|a", "a@work.example");
    await visitThroughAccess("access|b", "a@work.example");
    if (owner === "access|b") {
      await visitThroughAccess("access|a", "moved@work.example");
    }
    // 照合した時点では access|a だけだった状況。
    vi.spyOn(D1AccessIdentities.prototype, "findByEmail").mockResolvedValueOnce(
      [{ userId: "access|a", hasLogin: false, allowed: true }],
    );

    const response = await signInWithCode("a@work.example");

    expect(await response.json()).toEqual({ error: "link_required" });
    expect(await countRows("auth_users")).toBe(0);
    expect(await countRows("auth_sessions")).toBe(0);
  });

  it("does not create a login for a wrong code", async () => {
    await visitThroughAccess("access|a", "a@work.example");
    await signInWithCode("a@work.example", "wrong");

    expect(await countRows("auth_users")).toBe(0);
  });

  it("refuses when several accounts match", async () => {
    await visitThroughAccess("access|a", "a@work.example");
    await visitThroughAccess("access|b", "a@work.example");

    const response = await signInWithCode("a@work.example");

    expect(await response.json()).toEqual({ error: "account_ambiguous" });
    expect(await countRows("auth_users")).toBe(0);
  });
});
