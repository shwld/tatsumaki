import { Hono } from "hono";
import type { Env } from "../../index";
import { getAuth } from "../../infrastructure/auth/better-auth";
import { ACCESS_LOGOUT_PATH } from "../cloudflare-access";
import {
  hasSessionCookie,
  isAccessSignInEnabled,
} from "../middleware/current-user";

/** ログイン画面が出す手段。認証の前に呼ぶ。 */
export const signInMethodsRoute = new Hono<Env>().get("/methods", (c) =>
  c.json({ methods: isAccessSignInEnabled(c.env) ? ["access"] : [] }),
);

/** 画面のリンクから開くログアウト。自前のセッションを消してから Access へ送る。 */
export const logoutRoute = new Hono<Env>().get("/", async (c) => {
  // 他の site からの遷移でログアウトさせない。
  const site = c.req.header("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return c.text("Forbidden", 403);
  }

  const secret = c.env.AUTH_SECRET;
  if (secret && hasSessionCookie(c.req.raw)) {
    const { headers } = await getAuth(
      { DB: c.env.DB, AUTH_SECRET: secret },
      new URL(c.req.url).origin,
    ).api.signOut({ headers: c.req.raw.headers, returnHeaders: true });
    for (const cookie of headers.getSetCookie()) {
      c.header("Set-Cookie", cookie, { append: true });
    }
  }

  c.header("Cache-Control", "no-store");
  return c.redirect(
    isAccessSignInEnabled(c.env) ? ACCESS_LOGOUT_PATH : "/login",
    302,
  );
});
