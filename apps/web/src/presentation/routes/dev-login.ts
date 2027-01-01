import { Hono } from "hono";
import { z } from "zod";
import type { Env } from "../../index";
import { devSignInCookies, isDevLoginEnabled } from "../dev-sign-in";
import { rejectCrossOriginWrites } from "../middleware/same-origin";

const requestSchema = z.object({ email: z.email().max(254) });

/** E2E と開発用の入口。指定したメールの利用者としてログインする。 */
export const devLoginRoute = new Hono<Env>().post(
  "/",
  rejectCrossOriginWrites(),
  async (c) => {
    if (!isDevLoginEnabled(c.env)) return c.notFound();
    const body = requestSchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "invalid_email" }, 400);

    const cookies = await devSignInCookies(
      c.env,
      new URL(c.req.url).origin,
      body.data.email,
    );
    if (!cookies) return c.notFound();
    for (const cookie of cookies) {
      c.header("Set-Cookie", cookie, { append: true });
    }
    c.header("Cache-Control", "no-store");
    return c.json({ ok: true });
  },
);
