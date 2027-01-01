import { betterAuth, type BetterAuthOptions } from "better-auth";
import { APIError } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { emailOTP } from "better-auth/plugins";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  authAccountsTable,
  authRateLimitsTable,
  authSessionsTable,
  authUsersTable,
  authVerificationsTable,
} from "../db/schema/auth";
import { issueSessionPlugin } from "./issue-session";

export const SESSION_COOKIE_NAME = "__Host-tm_session";
export const AUTH_BASE_PATH = "/api/identity";

const DAY_SECONDS = 60 * 60 * 24;

export type AuthSettings = {
  db: D1Database;
  secret: string;
  origin: string;
  google: { clientId: string; clientSecret: string } | null;
  /** 新しい利用者を作ってよいか。 */
  canSignUp: (email: string) => Promise<boolean>;
};

// Google の token は使わないので保存しない(ADR-0023 §3)。
const NO_TOKENS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
};

/**
 * Gmail でも Workspace(hd)でもないアドレスは、email_verified が真でも
 * 過去の確認結果でしかない(Google の ID token 検証の案内)。
 */
function isAuthoritativeGoogleEmail(
  email: string,
  profile: Record<string, unknown> | undefined,
): boolean {
  if (/@(gmail|googlemail)\.com$/i.test(email)) return true;
  return typeof profile?.hd === "string" && profile.hd !== "";
}

export function authOptions(settings: AuthSettings) {
  const { db, secret, origin, google } = settings;
  return {
    secret,
    baseURL: origin,
    basePath: AUTH_BASE_PATH,
    telemetry: { enabled: false },
    database: drizzleAdapter(drizzle(db), {
      provider: "sqlite",
      schema: {
        user: authUsersTable,
        session: authSessionsTable,
        account: authAccountsTable,
        verification: authVerificationsTable,
        rateLimit: authRateLimitsTable,
      },
    }),
    socialProviders: google ? { google } : {},
    plugins: [
      issueSessionPlugin(),
      // ADR-0023 §6。送信の制限と送信は route 側で行うので、plugin には送らせない。
      emailOTP({
        otpLength: 6,
        expiresIn: 5 * 60,
        allowedAttempts: 3,
        storeOTP: "hashed",
        sendVerificationOTP: async () => {
          throw new Error("Sign-in codes are sent by the email-code route");
        },
      }),
    ],
    user: {
      validateUserInfo: async ({ user, source }) => {
        // コードはメールを受け取れた証明なので、新規登録の可否だけ確かめる。
        if (
          source.method === "email-otp" &&
          source.action === "create-user" &&
          !(await settings.canSignUp(String(user.email)))
        ) {
          return { error: "signup_not_allowed" };
        }
        if (source.method !== "oauth") return;
        if (user.emailVerified !== true) {
          return { error: "email_not_verified" };
        }
        // メールは招待の承認にも使うので、Google が持ち主を保証するものだけ受け付ける。
        if (
          !isAuthoritativeGoogleEmail(String(user.email), source.oauth?.profile)
        ) {
          return { error: "email_not_authoritative" };
        }
        if (
          source.action === "create-user" &&
          !(await settings.canSignUp(String(user.email)))
        ) {
          return { error: "signup_not_allowed" };
        }
      },
    },
    account: {
      // メールが同じだけの別の Google アカウントは結び付けない(ADR-0023 §7)。
      accountLinking: { disableImplicitLinking: true },
      updateAccountOnSignIn: false,
    },
    databaseHooks: {
      session: {
        create: {
          // アドレスが別の人に再割り当てされても元の利用者に入れないように、
          // Google で登録した利用者はメールのコードではログインさせない
          // (ADR-0023 §7)。コードの確認後なので、持ち主以外には分からない。
          before: async (session, context) => {
            if (context?.path !== "/sign-in/email-otp") return;
            const google = await drizzle(db)
              .select({ id: authAccountsTable.id })
              .from(authAccountsTable)
              .where(
                and(
                  eq(authAccountsTable.userId, session.userId),
                  eq(authAccountsTable.providerId, "google"),
                ),
              )
              .get();
            if (google) {
              throw new APIError("FORBIDDEN", { code: "google_account" });
            }
          },
        },
      },
      account: {
        create: {
          before: async (account) => ({ data: { ...account, ...NO_TOKENS } }),
        },
      },
    },
    onAPIError: { errorURL: `${origin}/login` },
    session: { expiresIn: 30 * DAY_SECONDS, updateAge: DAY_SECONDS },
    rateLimit: { storage: "database" },
    advanced: {
      database: { generateId: () => crypto.randomUUID() },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      // useSecureCookies は名前の前に __Secure- を足すので使わず、属性を直接指定する。
      useSecureCookies: false,
      defaultCookieAttributes: { secure: true },
      cookies: {
        session_token: {
          name: SESSION_COOKIE_NAME,
          attributes: {
            secure: true,
            httpOnly: true,
            sameSite: "lax",
            path: "/",
          },
        },
      },
    },
  } satisfies BetterAuthOptions;
}

type Auth = ReturnType<typeof betterAuth<ReturnType<typeof authOptions>>>;

const instances = new WeakMap<object, Map<string, Auth>>();

/** D1 の binding は接続を持たないので、isolate の中で env と origin ごとに使い回す。 */
export function getAuth(
  env: object,
  origin: string,
  settings: () => AuthSettings,
): Auth {
  let byOrigin = instances.get(env);
  if (!byOrigin) {
    byOrigin = new Map();
    instances.set(env, byOrigin);
  }
  let auth = byOrigin.get(origin);
  if (!auth) {
    auth = betterAuth(authOptions(settings()));
    byOrigin.set(origin, auth);
  }
  return auth;
}
