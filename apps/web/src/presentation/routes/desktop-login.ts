import { Hono } from "hono";
import { z } from "zod";
import type { Env } from "../../index";
import {
  issueDesktopLoginCode,
  redeemDesktopLoginCode,
} from "../../application/usecases/desktop-login";
import { D1DesktopConsents } from "../../infrastructure/db/repositories/d1-desktop-consents";
import { D1DesktopLoginCodes } from "../../infrastructure/db/repositories/d1-desktop-login-codes";
import { rejectCrossOriginWrites } from "../middleware/same-origin";
import { clientRedirectPage, escapeHtml, page } from "../oauth-consent";
import { authFor } from "../sign-in-config";

// SHA-256 と 32 byte の乱数を base64url にした長さ。
const SECRET = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const startSchema = z.object({
  challenge: SECRET,
  state: SECRET,
  port: z.coerce.number().int().min(1024).max(65535),
});
const approveSchema = z.object({
  nonce: z.uuid(),
  decision: z.enum(["approve", "deny"]),
});
const CONSENT_TTL_MS = 600_000;
const exchangeSchema = z.object({ code: SECRET, verifier: SECRET });

const invalidRequest = () =>
  page(
    "ログインできません",
    "<h1>ログインできません</h1><p>デスクトップアプリから最初からやり直してください。</p>",
    400,
  );

/** このブラウザの、自前のセッションの利用者。 */
async function signedInUser(request: Request, env: Env["Bindings"]) {
  const auth = authFor(env, new URL(request.url).origin);
  // 延長の cookie を返さないので、ここではセッションを延長しない。
  const session = await auth?.api.getSession({
    headers: request.headers,
    query: { disableRefresh: true },
  });
  return session?.user ?? null;
}

/** デスクトップアプリのログイン(ADR-0023 §9)。認証の前に呼ぶ。 */
export const desktopLoginRoute = new Hono<Env>()
  // アプリがシステムのブラウザで開く。承認するまでコードは出さない。
  .get("/start", async (c) => {
    const url = new URL(c.req.url);
    if (!authFor(c.env, url.origin)) return c.notFound();
    const query = startSchema.safeParse(c.req.query());
    if (!query.success) return invalidRequest();

    const user = await signedInUser(c.req.raw, c.env);
    if (!user) {
      const returnTo = `${url.pathname}${url.search}`;
      return c.redirect(`/login?returnTo=${encodeURIComponent(returnTo)}`, 302);
    }

    // 表示したアカウントと要求を、1 回限りの nonce に結び付ける。
    const nonce = crypto.randomUUID();
    const now = Date.now();
    await new D1DesktopConsents(c.env.DB).save(
      nonce,
      { userId: user.id, request: url.search },
      now,
      now + CONSENT_TTL_MS,
    );
    return page(
      "デスクトップアプリのログイン",
      `<h1>デスクトップアプリにログインしますか？</h1>
<dl><dt>サインイン中のアカウント</dt><dd>${escapeHtml(user.email)}</dd></dl>
<p>このコンピューターの tatsumaki デスクトップアプリで、今ログインを始めた場合だけ承認してください。</p>
<form method="post" action="/api/identity/desktop/start">
<input type="hidden" name="nonce" value="${nonce}">
<div class="actions">
<button type="submit" name="decision" value="deny">拒否</button>
<button type="submit" name="decision" value="approve" class="approve">承認</button>
</div>
</form>`,
    );
  })
  .post("/start", rejectCrossOriginWrites(), async (c) => {
    const url = new URL(c.req.url);
    if (c.req.header("origin") !== url.origin) {
      return c.text("Forbidden", 403);
    }
    const form = approveSchema.safeParse(await c.req.parseBody());
    if (!form.success) return invalidRequest();
    const user = await signedInUser(c.req.raw, c.env);
    if (!user) return invalidRequest();
    const consent = await new D1DesktopConsents(c.env.DB).take(
      form.data.nonce,
      Date.now(),
    );
    // 表示のあとでアカウントが変わっていたら、コードを出さない。
    if (!consent || consent.userId !== user.id) return invalidRequest();
    const request = startSchema.safeParse(
      Object.fromEntries(new URLSearchParams(consent.request)),
    );
    if (!request.success) return invalidRequest();

    const { challenge, state, port } = request.data;
    const { decision } = form.data;
    // 戻り先はこのコンピューターの待ち受けだけで、port のほかは変えられない。
    const callback = new URL(`http://127.0.0.1:${port}/callback`);
    callback.searchParams.set("state", state);
    if (decision === "deny") {
      callback.searchParams.set("error", "access_denied");
    } else {
      const code = await issueDesktopLoginCode(
        new D1DesktopLoginCodes(c.env.DB),
        { userId: user.id, challenge },
        Date.now(),
      );
      callback.searchParams.set("code", code);
    }
    return clientRedirectPage(callback.toString());
  })
  // アプリの画面から呼び、その画面用のセッション cookie を渡す。
  .post("/exchange", rejectCrossOriginWrites(), async (c) => {
    const auth = authFor(c.env, new URL(c.req.url).origin);
    if (!auth) return c.notFound();
    const body = exchangeSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_code" }, 400);
    const userId = await redeemDesktopLoginCode(
      new D1DesktopLoginCodes(c.env.DB),
      body.data,
      Date.now(),
    );
    if (!userId) return c.json({ error: "invalid_code" }, 400);

    const { headers } = await auth.api.createSessionFor({
      body: { userId },
      returnHeaders: true,
    });
    for (const cookie of headers.getSetCookie()) {
      c.header("Set-Cookie", cookie, { append: true });
    }
    c.header("Cache-Control", "no-store");
    return c.json({ ok: true });
  });
