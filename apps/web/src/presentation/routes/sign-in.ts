import { Hono } from "hono";
import type { Env } from "../../index";
import { D1PushSubscriptionRepository } from "../../infrastructure/db/repositories/d1-push-subscription-repository";
import { ACCESS_LOGOUT_PATH } from "../cloudflare-access";
import { hasSessionCookie } from "../middleware/current-user";
import { isFromAnotherSite } from "../lib/is-from-another-site";
import { safeReturnTo } from "../lib/safe-return-to";
import { forgetPushBrowser, readPushBrowser } from "../push-browser-cookie";
import {
  authFor,
  googleClient,
  isAccessSignInEnabled,
  signInCodeSender,
} from "../sign-in-config";
import { devLoginRoute } from "./dev-login";
import { emailCodeRoute } from "./email-code";
import { linkGoogleRoute } from "./link-google";

/** ログイン画面が出す手段と、自前のログインの入口。認証の前に呼ぶ。 */
export const signInRoute = new Hono<Env>()
  .route("/dev-login", devLoginRoute)
  .route("/email-code", emailCodeRoute)
  .route("/link-google", linkGoogleRoute)
  .get("/methods", (c) =>
    c.json({
      methods: [
        ...(isAccessSignInEnabled(c.env) ? ["access"] : []),
        ...(googleClient(c.env) ? ["google"] : []),
        ...(signInCodeSender(c.env) ? ["email_code"] : []),
      ],
    }),
  )
  .get("/google", async (c) => {
    // 他の site からログインを始めさせない。
    if (isFromAnotherSite(c.req.raw)) return c.text("Forbidden", 403);
    const url = new URL(c.req.url);
    const auth = authFor(c.env, url.origin);
    if (!auth || !googleClient(c.env)) return c.notFound();

    const returnTo = safeReturnTo(c.req.query("returnTo"), url.origin);
    const { headers, response } = await auth.api.signInSocial({
      body: {
        provider: "google",
        callbackURL: returnTo,
        // 失敗して再試行しても、戻り先を失わないようにする。
        errorCallbackURL:
          returnTo === "/"
            ? "/login"
            : `/login?returnTo=${encodeURIComponent(returnTo)}`,
        disableRedirect: true,
      },
      headers: c.req.raw.headers,
      returnHeaders: true,
    });
    if (!response.url) return c.notFound();
    for (const cookie of headers.getSetCookie()) {
      c.header("Set-Cookie", cookie, { append: true });
    }
    c.header("Cache-Control", "no-store");
    return c.redirect(response.url, 302);
  })
  // Better Auth の handler は、この callback にだけ公開する。
  .get("/callback/google", async (c) => {
    const auth = authFor(c.env, new URL(c.req.url).origin);
    if (!auth || !googleClient(c.env)) return c.notFound();
    return auth.handler(c.req.raw);
  });

/** 画面のリンクから開くログアウト。自前のセッションを消してから Access へ送る。 */
export const logoutRoute = new Hono<Env>().get("/", async (c) => {
  // 他の site からの遷移でログアウトさせない。
  if (isFromAnotherSite(c.req.raw)) return c.text("Forbidden", 403);

  // このブラウザに通知が届かないようにする。失敗してもログアウトは続ける。
  const pushBrowser = readPushBrowser(c);
  if (pushBrowser) {
    const deleted = await new D1PushSubscriptionRepository(
      c.env.DB,
    ).deleteBrowser(pushBrowser.userId, pushBrowser.key);
    if (deleted.isErr()) console.error("Failed to delete a push subscription");
    else forgetPushBrowser(c);
  }

  const auth = hasSessionCookie(c.req.raw)
    ? authFor(c.env, new URL(c.req.url).origin)
    : null;
  if (auth) {
    const { headers } = await auth.api.signOut({
      headers: c.req.raw.headers,
      returnHeaders: true,
    });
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
