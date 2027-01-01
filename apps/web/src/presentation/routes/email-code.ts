import { APIError } from "better-auth/api";
import { Hono } from "hono";
import { z } from "zod";
import type { Env } from "../../index";
import { limitCodeRequest } from "../../application/usecases/limit-code-requests";
import { matchExistingUser } from "../../application/usecases/match-existing-user";
import { createLoginForAccessUser } from "../../infrastructure/auth/auth-links";
import { D1AccessIdentities } from "../../infrastructure/db/repositories/d1-access-identities";
import { D1AttemptCounter } from "../../infrastructure/db/repositories/d1-attempt-counter";
import { safeReturnTo } from "../lib/safe-return-to";
import { rejectCrossOriginWrites } from "../middleware/same-origin";
import { authFor, signInCodeSender } from "../sign-in-config";

const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
const requestSchema = z.object({ email: emailSchema });
const verifySchema = z.object({
  email: emailSchema,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/),
  returnTo: z.string().optional(),
});

const VERIFY_ERRORS: Record<string, string> = {
  INVALID_OTP: "invalid_code",
  OTP_EXPIRED: "expired_code",
  TOO_MANY_ATTEMPTS: "too_many_attempts",
  signup_not_allowed: "signup_not_allowed",
  google_account: "google_account",
  account_ambiguous: "account_ambiguous",
  link_required: "link_required",
  account_blocked: "account_blocked",
};

/**
 * 今の利用者がコードで初めて入るなら、コードを確かめてから、その利用者の
 * ID でログインの記録を作る。照合のあとに条件が変わっていたら false。
 */
async function prepareExistingUser(
  db: D1Database,
  auth: NonNullable<ReturnType<typeof authFor>>,
  email: string,
  otp: string,
): Promise<boolean> {
  const match = await matchExistingUser(new D1AccessIdentities(db), email);
  if (match.kind !== "matched" || match.hasLogin || !match.allowed) {
    return true;
  }
  try {
    await auth.api.checkVerificationOTP({
      body: { email, type: "sign-in", otp },
    });
    return true;
  } catch (error) {
    // コードは正しいが、まだ利用者がいない場合の応答。
    if (!(error instanceof APIError) || error.body?.code !== "USER_NOT_FOUND") {
      throw error;
    }
  }
  const { userId } = match;
  if (!(await createLoginForAccessUser(db, { userId, email }))) return false;
  console.info("Linked an email code to an existing user", { userId });
  return true;
}

/** メールのコードでのログイン。認証の前に呼ぶ。 */
export const emailCodeRoute = new Hono<Env>()
  .use("*", rejectCrossOriginWrites())
  .post("/", async (c) => {
    const sender = signInCodeSender(c.env);
    const auth = authFor(c.env, new URL(c.req.url).origin);
    if (!sender || !auth) return c.notFound();
    const body = requestSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_email" }, 400);

    const { email } = body.data;
    // 登録の有無を見る前に数えるので、429 から登録の有無は分からない。
    const retryAfter = await limitCodeRequest(
      { email, ip: c.req.header("cf-connecting-ip") ?? "unknown" },
      new D1AttemptCounter(c.env.DB),
      Date.now(),
    );
    if (retryAfter !== null) {
      c.header("Retry-After", String(retryAfter));
      return c.json({ error: "rate_limited" }, 429);
    }

    const code = await auth.api.createVerificationOTP({
      body: { email, type: "sign-in" },
    });
    try {
      await sender.sendCode(email, code);
    } catch (error) {
      console.error("Failed to send a sign-in code", error);
      return c.json({ error: "send_failed" }, 502);
    }
    return c.json({ ok: true });
  })
  .post("/verify", async (c) => {
    const url = new URL(c.req.url);
    const auth = authFor(c.env, url.origin);
    if (!signInCodeSender(c.env) || !auth) return c.notFound();
    const body = verifySchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_code" }, 400);

    const { email, code, returnTo } = body.data;
    try {
      if (!(await prepareExistingUser(c.env.DB, auth, email, code))) {
        return c.json({ error: "link_required" }, 400);
      }
      const { headers } = await auth.api.signInEmailOTP({
        body: { email, otp: code },
        headers: c.req.raw.headers,
        returnHeaders: true,
      });
      for (const cookie of headers.getSetCookie()) {
        c.header("Set-Cookie", cookie, { append: true });
      }
    } catch (error) {
      const reason =
        error instanceof APIError
          ? VERIFY_ERRORS[String(error.body?.code)]
          : undefined;
      if (!reason) throw error;
      return c.json({ error: reason }, 400);
    }
    c.header("Cache-Control", "no-store");
    return c.json({ redirectTo: safeReturnTo(returnTo, url.origin) });
  });
