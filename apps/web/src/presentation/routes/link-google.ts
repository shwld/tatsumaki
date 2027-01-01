import { Hono } from "hono";
import type { Env } from "../../index";
import {
  ensureAuthUser,
  hasGoogleAccount,
  isAllowedUser,
} from "../../infrastructure/auth/auth-links";
import { isFromAnotherSite } from "../lib/is-from-another-site";
import { getCurrentUserFromAccessRequest } from "../middleware/access-auth";
import { resolveCurrentUser } from "../middleware/current-user";
import {
  authFor,
  googleClient,
  isAccessSignInEnabled,
} from "../sign-in-config";

const RETURN_PATH = "/account";

/** Google を追加できる、Access でログイン中の利用者。移行期間だけ使える。 */
async function linkableUser(request: Request, env: Env["Bindings"]) {
  const auth = authFor(env, new URL(request.url).origin);
  if (!auth || !googleClient(env) || !isAccessSignInEnabled(env)) return null;
  const access = await getCurrentUserFromAccessRequest(request, env);
  if (!access?.email) return null;
  // 画面に出ている利用者と違うアカウントには結び付けない。
  const { user } = await resolveCurrentUser(request, env);
  if (user?.id !== access.id) return null;
  if (!(await isAllowedUser(env.DB, access.id))) return null;
  return { auth, id: access.id, email: access.email };
}

/** ログイン中の本人が、今のアカウントに Google を追加する(ADR-0023 §7)。 */
export const linkGoogleRoute = new Hono<Env>()
  .get("/", async (c) => {
    const user = await linkableUser(c.req.raw, c.env);
    c.header("Cache-Control", "no-store");
    return c.json({
      available: user !== null,
      linked: user
        ? await hasGoogleAccount(c.env.DB, { userId: user.id })
        : false,
    });
  })
  .get("/start", async (c) => {
    // 他の site から結び付けを始めさせない。
    if (isFromAnotherSite(c.req.raw)) return c.text("Forbidden", 403);
    const user = await linkableUser(c.req.raw, c.env);
    if (!user) return c.notFound();
    if (!(await ensureAuthUser(c.env.DB, user.id, user.email))) {
      return c.redirect(`${RETURN_PATH}?error=email_in_use`, 302);
    }

    // Better Auth の追加の操作は、自前のセッションを求める。
    const { auth } = user;
    const headers = new Headers(c.req.raw.headers);
    const current = await auth.api.getSession({ headers });
    const cookies: string[] = [];
    if (current?.user.id !== user.id) {
      const issued = await auth.api.createSessionFor({
        body: { userId: user.id },
        returnHeaders: true,
      });
      cookies.push(...issued.headers.getSetCookie());
      headers.set(
        "cookie",
        cookies.map((cookie) => cookie.split(";")[0]).join("; "),
      );
    }

    const { headers: linkHeaders, response } = await auth.api.linkSocialAccount(
      {
        body: {
          provider: "google",
          callbackURL: RETURN_PATH,
          errorCallbackURL: RETURN_PATH,
          disableRedirect: true,
        },
        headers,
        returnHeaders: true,
      },
    );
    for (const cookie of [...cookies, ...linkHeaders.getSetCookie()]) {
      c.header("Set-Cookie", cookie, { append: true });
    }
    c.header("Cache-Control", "no-store");
    return c.redirect(response.url, 302);
  });
