import { betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/d1";
import {
  authAccountsTable,
  authRateLimitsTable,
  authSessionsTable,
  authUsersTable,
  authVerificationsTable,
} from "../db/schema/auth";

export const SESSION_COOKIE_NAME = "__Host-tm_session";
export const AUTH_BASE_PATH = "/api/identity";

const DAY_SECONDS = 60 * 60 * 24;

/** ログインの手段は #597 / #598 で足す。ここはセッションの土台だけを持つ。 */
export function authOptions(db: D1Database, secret: string, origin: string) {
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
    session: { expiresIn: 30 * DAY_SECONDS, updateAge: DAY_SECONDS },
    rateLimit: { storage: "database" },
    advanced: {
      database: { generateId: () => crypto.randomUUID() },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      // useSecureCookies は名前の前に __Secure- を足すので使わず、属性を直接指定する。
      useSecureCookies: false,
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
  env: { DB: D1Database; AUTH_SECRET: string },
  origin: string,
): Auth {
  let byOrigin = instances.get(env);
  if (!byOrigin) {
    byOrigin = new Map();
    instances.set(env, byOrigin);
  }
  let auth = byOrigin.get(origin);
  if (!auth) {
    auth = betterAuth(authOptions(env.DB, env.AUTH_SECRET, origin));
    byOrigin.set(origin, auth);
  }
  return auth;
}
