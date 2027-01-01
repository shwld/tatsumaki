import type { Context, MiddlewareHandler } from "hono";
import type { Bindings, Env } from "../../index";
import { SESSION_COOKIE_NAME } from "../../infrastructure/auth/better-auth";
import { D1AccessIdentities } from "../../infrastructure/db/repositories/d1-access-identities";
import {
  authFor,
  hasOwnSignIn,
  isAccessSignInEnabled,
} from "../sign-in-config";
import {
  getCurrentUserFromAccessRequest,
  type CurrentUser,
} from "./access-auth";

type RequireAuthOptions = {
  redirectOnFailure?: boolean;
  redirectPath?: string;
};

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
  const auth = hasSessionCookie(request)
    ? authFor(env, new URL(request.url).origin)
    : null;
  if (auth) {
    try {
      const { headers, response } = await auth.api.getSession({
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
  if (user?.email) await recordAccessIdentity(env, user.id, user.email);
  return { user, setCookies };
}

/** 新しいログインへ結び付けるために、Access が証明したメールを残す。 */
async function recordAccessIdentity(
  env: Bindings,
  userId: string,
  email: string,
) {
  try {
    await new D1AccessIdentities(env.DB).record(userId, email, Date.now());
  } catch (error) {
    console.error("Failed to record the Access identity", error);
  }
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

/** 自前の手段でログインしたあと、開こうとした画面に戻れるようにする。 */
function loginPath(c: Context<Env>): string {
  const { pathname, search } = new URL(c.req.url);
  const target = `${pathname}${search}`;
  if (target === "/" || !hasOwnSignIn(c.env)) return "/login";
  return `/login?returnTo=${encodeURIComponent(target)}`;
}

function appendCookies(c: Context<Env>, cookies: string[]) {
  for (const cookie of cookies) {
    c.header("Set-Cookie", cookie, { append: true });
  }
}

const onAuthFailure = (c: Context<Env>, options: RequireAuthOptions) => {
  if (options.redirectOnFailure && c.req.method === "GET") {
    return c.redirect(options.redirectPath ?? loginPath(c), 302);
  }

  return c.json({ error: "Unauthorized" }, 401);
};
