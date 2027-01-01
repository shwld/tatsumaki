import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { z } from "zod";

/**
 * 開発用ログインのセッション発行。auth.api からだけ呼べて、HTTP には出ない。
 */
export const devSessionPlugin = () =>
  ({
    id: "dev-session",
    endpoints: {
      createDevSession: createAuthEndpoint.serverOnly(
        { method: "POST", body: z.object({ userId: z.string() }) },
        async (ctx) => {
          const user = await ctx.context.internalAdapter.findUserById(
            ctx.body.userId,
          );
          if (!user) throw new APIError("NOT_FOUND");
          const session = await ctx.context.internalAdapter.createSession(
            user.id,
          );
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ ok: true });
        },
      ),
    },
  }) satisfies BetterAuthPlugin;

/**
 * そのメールの利用者の ID を返す。無ければ作る。users に同じメールがあれば
 * その ID を使い、開発中のデータを引き継ぐ。
 */
export async function ensureDevAuthUser(
  db: D1Database,
  email: string,
): Promise<string> {
  const address = email.trim().toLowerCase();
  const find = () =>
    db
      .prepare("SELECT id FROM auth_users WHERE email = ?1")
      .bind(address)
      .first<{ id: string }>();
  const existing = await find();
  if (existing) return existing.id;

  const user = await db
    .prepare("SELECT id FROM users WHERE lower(email) = ?1 LIMIT 1")
    .bind(address)
    .first<{ id: string }>();
  await db
    .prepare(
      `INSERT OR IGNORE INTO auth_users
         (id, name, email, email_verified, created_at, updated_at)
       VALUES (?1, '', ?2, 1, ?3, ?3)`,
    )
    .bind(user?.id ?? crypto.randomUUID(), address, Date.now())
    .run();
  const created = await find();
  if (!created) throw new Error("Failed to create the development user");
  return created.id;
}
