import type {
  AccessIdentities,
  AccessUser,
} from "../../../application/ports/access-identities";

const DAY_MS = 24 * 60 * 60 * 1000;

export class D1AccessIdentities implements AccessIdentities {
  constructor(private readonly db: D1Database) {}

  async record(userId: string, email: string, now: number): Promise<void> {
    // onboarding 前の利用者は記録しない。同じ内容は 1 日に 1 回だけ書く。
    await this.db
      .prepare(
        `INSERT INTO access_identities (user_id, email, last_seen_at)
         SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM users WHERE id = ?1)
         ON CONFLICT(user_id) DO UPDATE
           SET email = excluded.email, last_seen_at = excluded.last_seen_at
           WHERE access_identities.email <> excluded.email
             OR access_identities.last_seen_at < excluded.last_seen_at - ?4`,
      )
      .bind(userId, email.toLowerCase(), now, DAY_MS)
      .run();
  }

  async findByEmail(email: string): Promise<AccessUser[]> {
    const { results } = await this.db
      .prepare(
        `SELECT a.user_id, l.id IS NOT NULL AS has_login,
           u.access_status = 'allowed' AS allowed
         FROM access_identities a
         JOIN users u ON u.id = a.user_id
         LEFT JOIN auth_users l ON l.id = a.user_id
         WHERE a.email = ?1 LIMIT 2`,
      )
      .bind(email.toLowerCase())
      .all<{ user_id: string; has_login: number; allowed: number }>();
    return results.map((row) => ({
      userId: row.user_id,
      hasLogin: row.has_login === 1,
      allowed: row.allowed === 1,
    }));
  }
}
