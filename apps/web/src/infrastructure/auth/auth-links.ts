/** 利用者の ID をそのまま使う auth_users の行を作る SQL。 */
const insertAuthUser = (db: D1Database, userId: string, email: string) =>
  db
    .prepare(
      `INSERT OR IGNORE INTO auth_users
         (id, name, email, email_verified, created_at, updated_at)
       VALUES (?1, '', ?2, 1, ?3, ?3)`,
    )
    .bind(userId, email.toLowerCase(), Date.now());

/**
 * ログイン中の利用者の auth_users を用意する。メールが別の利用者に
 * 使われていて作れなければ false。
 */
export async function ensureAuthUser(
  db: D1Database,
  userId: string,
  email: string,
): Promise<boolean> {
  await insertAuthUser(db, userId, email).run();
  return (
    (await db
      .prepare("SELECT id FROM auth_users WHERE id = ?1")
      .bind(userId)
      .first()) !== null
  );
}

export async function hasGoogleAccount(
  db: D1Database,
  by: { userId: string } | { sub: string },
): Promise<boolean> {
  const [column, value] =
    "userId" in by ? ["user_id", by.userId] : ["account_id", by.sub];
  return (
    (await db
      .prepare(
        `SELECT id FROM auth_accounts
         WHERE provider_id = 'google' AND ${column} = ?1`,
      )
      .bind(value)
      .first()) !== null
  );
}

/**
 * 今の利用者に Google の sub を結び付ける。条件の確認と挿入を 1 つの文で行う
 * (ADR-0023 §7)。結び付けたら true。
 */
export async function linkGoogleToAccessUser(
  db: D1Database,
  { userId, email, sub }: { userId: string; email: string; sub: string },
): Promise<boolean> {
  const address = email.toLowerCase();
  const [, linked] = await db.batch([
    insertAuthUser(db, userId, address),
    db
      .prepare(
        `INSERT INTO auth_accounts
           (id, user_id, account_id, provider_id, created_at, updated_at)
         SELECT ?1, u.id, ?2, 'google', ?3, ?3 FROM auth_users u
         WHERE u.id = ?4 AND u.email = ?5
           AND NOT EXISTS (
             SELECT 1 FROM auth_accounts
             WHERE provider_id = 'google' AND (user_id = ?4 OR account_id = ?2)
           )
           AND (SELECT COUNT(*) FROM access_identities WHERE email = ?5) = 1`,
      )
      .bind(crypto.randomUUID(), sub, Date.now(), userId, address),
  ]);
  return (linked?.meta.changes ?? 0) > 0;
}
