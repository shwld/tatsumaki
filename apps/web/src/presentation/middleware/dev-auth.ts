import type { MiddlewareHandler } from "hono";
import type { Env } from "../../index";
import { SESSION_COOKIE_NAME } from "../../infrastructure/auth/better-auth";
import { devSignInCookies } from "../dev-sign-in";
import { hasSessionCookie, resolveCurrentUser } from "./current-user";

const ACCESS_HEADER_NAME = "Cf-Access-Jwt-Assertion";
// seed スクリプトと、以前の開発用ログインが使う利用者 ID。
const DEV_USER_ID = "dev|local";

/** 開発中は、DEV_AUTH_EMAIL の利用者で自動的にログインする。 */
export const devAuth = (): MiddlewareHandler<Env> => {
  return async (c, next) => {
    const email = c.env.DEV_AUTH_EMAIL;
    if (!email || c.req.header(ACCESS_HEADER_NAME)) return next();

    if (hasSessionCookie(c.req.raw)) {
      const { user } = await resolveCurrentUser(c.req.raw, c.env).catch(() => ({
        user: null,
      }));
      if (user) return next();
    }

    const cookies = await devSignInCookies(
      c.env,
      new URL(c.req.url).origin,
      email,
      DEV_USER_ID,
    );
    if (!cookies) return next();

    const headers = new Headers(c.req.raw.headers);
    const others = (headers.get("cookie") ?? "")
      .split("; ")
      .filter((pair) => pair && !pair.startsWith(`${SESSION_COOKIE_NAME}=`));
    headers.set(
      "cookie",
      [...others, ...cookies.map((cookie) => cookie.split(";")[0])].join("; "),
    );
    c.req.raw = new Request(c.req.raw, { headers });

    await next();
    // WebSocket の upgrade 応答は作り直せないので触らない。
    if (c.res.status !== 101) {
      for (const cookie of cookies) {
        c.header("Set-Cookie", cookie, { append: true });
      }
    }
  };
};
