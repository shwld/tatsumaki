import type { Context, MiddlewareHandler } from "hono";
import type { Bindings, Env } from "../../index";
import {
  getAuth,
  SESSION_COOKIE_NAME,
} from "../../infrastructure/auth/better-auth";
import {
  getCurrentUserFromAccessRequest,
  type CurrentUser,
} from "./access-auth";

type RequireAuthOptions = {
  redirectOnFailure?: boolean;
  redirectPath?: string;
};

/** 移行が終わるまで Access JWT も受け付ける。"false" を設定したときだけ止める。 */
export function isAccessSignInEnabled(env: Bindings): boolean {
  return env.ACCESS_SIGN_IN !== "false";
}

export function hasSessionCookie(request: Request): boolean {
  return (
    request.headers.get("cookie")?.includes(`${SESSION_COOKIE_NAME}=`) ?? false
  );
}

type Resolved = {
  user: CurrentUser | null;
  /** セッションの延長や破棄で Better Auth が返す cookie。応答に付ける。 */
  setCookies: string[];
};

const resolutions = new WeakMap<Request, Promise<Resolved>>();

/**
 * 利用者を決める唯一の場所。自前のセッションを先に見て、なければ Access JWT。
 * セッションの延長は 1 回しか cookie を返さないので、1 リクエストでは結果を使い回す。
 */
export function resolveCurrentUser(
  request: Request,
  env: Bindings,
): Promise<Resolved> {
  let resolution = resolutions.get(request);
  if (!resolution) {
    resolution = readCurrentUser(request, env);
    resolutions.set(request, resolution);
  }
  return resolution;
}

async function readCurrentUser(
  request: Request,
  env: Bindings,
): Promise<Resolved> {
  let setCookies: string[] = [];
  const secret = env.AUTH_SECRET;
  if (secret && hasSessionCookie(request)) {
    try {
      const { headers, response } = await getAuth(
        { DB: env.DB, AUTH_SECRET: secret },
        new URL(request.url).origin,
      ).api.getSession({
        headers: request.headers,
        returnHeaders: true,
        // WebSocket の応答には cookie を付けられないので、延長は次の通常の要求に任せる。
        query: {
          disableRefresh:
            request.headers.get("upgrade")?.toLowerCase() === "websocket",
        },
      });
      setCookies = headers.getSetCookie();
      if (response) {
        return {
          user: { id: response.user.id, email: response.user.email },
          setCookies,
        };
      }
    } catch (error) {
      // セッションを読めなくても、移行期間の Access は止めない。
      console.error("Failed to read the session", error);
    }
  }

  const user = isAccessSignInEnabled(env)
    ? await getCurrentUserFromAccessRequest(request, env)
    : null;
  return { user, setCookies };
}

export const requireAuth = (
  options: RequireAuthOptions = {},
): MiddlewareHandler<Env> => {
  return async (c, next) => {
    try {
      const { user, setCookies } = await resolveCurrentUser(c.req.raw, c.env);
      if (!user) {
        appendCookies(c, setCookies);
        return onAuthFailure(c, options);
      }
      c.set("currentUser", user);

      await next();
      // WebSocket の upgrade 応答は作り直せないので触らない。
      if (c.res.status !== 101) appendCookies(c, setCookies);
    } catch {
      return onAuthFailure(c, options);
    }
  };
};

function appendCookies(c: Context<Env>, cookies: string[]) {
  for (const cookie of cookies) {
    c.header("Set-Cookie", cookie, { append: true });
  }
}

const onAuthFailure = (c: Context<Env>, options: RequireAuthOptions) => {
  if (options.redirectOnFailure && c.req.method === "GET") {
    return c.redirect(options.redirectPath ?? "/login", 302);
  }

  return c.json({ error: "Unauthorized" }, 401);
};
