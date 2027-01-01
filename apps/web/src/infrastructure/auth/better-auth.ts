import { betterAuth, type BetterAuthOptions } from "better-auth";
import { APIError, getOAuthState } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { emailOTP } from "better-auth/plugins";
import { google as googleProvider } from "better-auth/social-providers";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  authAccountsTable,
  authRateLimitsTable,
  authSessionsTable,
  authUsersTable,
  authVerificationsTable,
} from "../db/schema/auth";
import type { AccessIdentities } from "../../application/ports/access-identities";
import {
  isGmailAddress,
  matchExistingUser,
} from "../../application/usecases/match-existing-user";
import {
  hasGoogleAccount,
  isBlockedUser,
  isLoginEmailTaken,
  linkGoogleToAccessUser,
  useProvenEmail,
} from "./auth-links";
import { issueSessionPlugin } from "./issue-session";

export const SESSION_COOKIE_NAME = "__Host-tm_session";
export const AUTH_BASE_PATH = "/api/identity";

const DAY_SECONDS = 60 * 60 * 24;

type GoogleClient = { clientId: string; clientSecret: string };

export type AuthSettings = {
  db: D1Database;
  secret: string;
  origin: string;
  google: GoogleClient | null;
  /** 新しい利用者を作ってよいか。 */
  canSignUp: (email: string) => Promise<boolean>;
  /** Access が証明したメール。今の利用者を探すのに使う。 */
  accessIdentities: AccessIdentities;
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

const EMAIL_CODE_PATH = "/sign-in/email-otp";

/** 今の利用者が @gmail.com の Google で初めて入るなら、先に結び付ける。 */
function linkingGoogle(settings: AuthSettings, client: GoogleClient) {
  const defaults = googleProvider(client);
  type Token = Parameters<typeof defaults.getUserInfo>[0];
  return {
    ...client,
    getUserInfo: async (token: Token) => {
      const info = await defaults.getUserInfo(token);
      const email = info?.user.email;
      if (!info || !email || info.user.emailVerified !== true) return info;
      // ログイン中の本人が追加するときは、選んだ利用者にだけ結び付ける。
      if ((await getOAuthState())?.link) return info;
      const sub = String(info.data.sub);
      if (
        !isGmailAddress(email) ||
        (await hasGoogleAccount(settings.db, { sub }))
      ) {
        return info;
      }
      const match = await matchExistingUser(settings.accessIdentities, email);
      if (match.kind !== "matched") return info;
      const { userId } = match;
      if (await linkGoogleToAccessUser(settings.db, { userId, email, sub })) {
        console.info("Linked a Google account to an existing user", { userId });
      }
      return info;
    },
  };
}

/**
 * 新しい利用者を作る前の確認。今の利用者に当たる人には、別の利用者を作らない。
 * 結び付けられる人は、ここに来る前に今の利用者の行を作ってある。
 */
async function checkNewUser(
  settings: AuthSettings,
  email: string,
  method: "oauth" | "email-otp",
  // 運用者が結び付けるときに使うので、ログに残す。
  googleSub?: unknown,
): Promise<{ error: string } | undefined> {
  const match = await matchExistingUser(settings.accessIdentities, email);
  if (match.kind === "ambiguous") {
    console.warn("Refused a sign-in that matches several users", {
      method,
      googleSub,
    });
    return { error: "account_ambiguous" };
  }
  if (match.kind === "matched") {
    console.warn("Refused a sign-in that needs linking", {
      method,
      userId: match.userId,
      googleSub,
    });
    return { error: "link_required" };
  }
  if (!(await settings.canSignUp(email))) {
    return { error: "signup_not_allowed" };
  }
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
    socialProviders: google ? { google: linkingGoogle(settings, google) } : {},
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
        const googleSub = source.oauth?.profile?.sub;
        if (source.action === "create-user") {
          const checked = await checkNewUser(
            settings,
            String(user.email),
            "oauth",
            googleSub,
          );
          return checked;
        }
        const proven = {
          userId: String(user.id),
          email: String(user.email),
          sub: String(googleSub),
        };
        // 追加は失敗することがあるので、ここではメールを変えない。次に
        // その Google でログインしたときに合わせる。
        if (source.action === "link-account") {
          // 結び付き済みの sub は、別の利用者のものなら Better Auth が拒否する。
          return !(await hasGoogleAccount(settings.db, { sub: proven.sub })) &&
            (await isLoginEmailTaken(settings.db, proven))
            ? { error: "email_in_use" }
            : undefined;
        }
        if (!(await useProvenEmail(settings.db, proven))) {
          return { error: "email_in_use" };
        }
      },
    },
    account: {
      // メールが同じだけの別の Google アカウントは結び付けない(ADR-0023 §7)。
      // 違うメールを許すのは、ログイン中の本人が追加する場合だけに効く。
      accountLinking: {
        disableImplicitLinking: true,
        allowDifferentEmails: true,
      },
      updateAccountOnSignIn: false,
    },
    databaseHooks: {
      user: {
        create: {
          // コードの確認後に確かめる。今の利用者に当たる人が別の ID を
          // 持たないように、当たる場合はここで拒否する。
          before: async (user, context) => {
            if (context?.path !== EMAIL_CODE_PATH) return;
            const refused = await checkNewUser(
              settings,
              user.email,
              "email-otp",
            );
            if (refused) {
              throw new APIError("FORBIDDEN", { code: refused.error });
            }
          },
        },
      },
      session: {
        create: {
          // アドレスが別の人に再割り当てされても元の利用者に入れないように、
          // Google で登録した利用者はメールのコードではログインさせない
          // (ADR-0023 §7)。コードの確認後なので、持ち主以外には分からない。
          before: async (session, context) => {
            // DB の制約でも拒否するが、画面に失敗として返すためにここでも見る。
            if (await isBlockedUser(settings.db, session.userId)) {
              throw new APIError("FORBIDDEN", { code: "account_blocked" });
            }
            if (context?.path !== EMAIL_CODE_PATH) return;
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
        // 同じアカウントをもう一度追加すると、作成ではなく更新になる。
        update: {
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
