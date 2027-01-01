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

/** 停止されていない利用者か。 */
export async function isAllowedUser(
  db: D1Database,
  userId: string,
): Promise<boolean> {
  return (
    (await db
      .prepare(
        "SELECT id FROM users WHERE id = ?1 AND access_status = 'allowed'",
      )
      .bind(userId)
      .first()) !== null
  );
}

export async function isBlockedUser(
  db: D1Database,
  userId: string,
): Promise<boolean> {
  return (
    (await db
      .prepare(
        "SELECT id FROM users WHERE id = ?1 AND access_status = 'blocked'",
      )
      .bind(userId)
      .first()) !== null
  );
}

// 照合のあとに記録や停止状態が変わっても、古い照合先には結び付けない。
// ?1 が利用者 ID、?2 が小文字のメール。
const STILL_THE_ONLY_MATCH = `
  EXISTS (SELECT 1 FROM users WHERE id = ?1 AND access_status = 'allowed')
  AND EXISTS (
    SELECT 1 FROM access_identities WHERE user_id = ?1 AND email = ?2
  )
  AND (SELECT COUNT(*) FROM access_identities WHERE email = ?2) = 1`;

const insertAuthUserForMatch = (
  db: D1Database,
  userId: string,
  address: string,
) =>
  db
    .prepare(
      `INSERT OR IGNORE INTO auth_users
         (id, name, email, email_verified, created_at, updated_at)
       SELECT ?1, '', ?2, 1, ?3, ?3 WHERE ${STILL_THE_ONLY_MATCH}`,
    )
    .bind(userId, address, Date.now());

/**
 * 受信を確認したメールで、今の利用者の auth_users を作る。照合のあとに
 * 条件が変わっていれば作らずに false。
 */
export async function createLoginForAccessUser(
  db: D1Database,
  { userId, email }: { userId: string; email: string },
): Promise<boolean> {
  const result = await insertAuthUserForMatch(
    db,
    userId,
    email.toLowerCase(),
  ).run();
  return result.meta.changes > 0;
}

/**
 * 今の利用者に Google の sub を結び付ける。条件の確認と挿入は同じ
 * トランザクションで行う(ADR-0023 §7)。結び付けたら true。
 */
export async function linkGoogleToAccessUser(
  db: D1Database,
  { userId, email, sub }: { userId: string; email: string; sub: string },
): Promise<boolean> {
  const address = email.toLowerCase();
  const now = Date.now();
  const [, linked] = await db.batch([
    insertAuthUserForMatch(db, userId, address),
    db
      .prepare(
        `INSERT INTO auth_accounts
           (id, user_id, account_id, provider_id, created_at, updated_at)
         SELECT ?3, u.id, ?4, 'google', ?5, ?5 FROM auth_users u
         WHERE u.id = ?1 AND u.email = ?2
           AND NOT EXISTS (
             SELECT 1 FROM auth_accounts
             WHERE provider_id = 'google' AND (user_id = ?1 OR account_id = ?4)
           )
           AND ${STILL_THE_ONLY_MATCH}`,
      )
      .bind(userId, address, crypto.randomUUID(), sub, now),
  ]);
  return (linked?.meta.changes ?? 0) > 0;
}

/** そのメールを別の利用者のログインの記録が使っているか。 */
export async function isLoginEmailTaken(
  db: D1Database,
  { userId, email }: { userId: string; email: string },
): Promise<boolean> {
  return (
    (await db
      .prepare("SELECT id FROM auth_users WHERE id <> ?1 AND email = ?2")
      .bind(userId, email.toLowerCase())
      .first()) !== null
  );
}

/**
 * 結び付いた Google でログインするときに、ログインの記録のメールを今回
 * 証明されたものにする。招待などのメールによる認可に、以前のアドレスを
 * 使わないため。停止した利用者の記録は変えない。別の利用者が使っていて
 * 変えられなければ false。
 */
export async function useProvenEmail(
  db: D1Database,
  { userId, email, sub }: { userId: string; email: string; sub: string },
): Promise<boolean> {
  await db
    .prepare(
      `UPDATE OR IGNORE auth_users SET email = ?2, updated_at = ?3
       WHERE id = ?1 AND email <> ?2
         AND EXISTS (
           SELECT 1 FROM auth_accounts
           WHERE provider_id = 'google' AND user_id = ?1 AND account_id = ?4
         )
         AND NOT EXISTS (
           SELECT 1 FROM users WHERE id = ?1 AND access_status = 'blocked'
         )`,
    )
    .bind(userId, email.toLowerCase(), Date.now(), sub)
    .run();
  return !(await isLoginEmailTaken(db, { userId, email }));
}
