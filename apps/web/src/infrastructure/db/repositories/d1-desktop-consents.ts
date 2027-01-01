// oauth_consent_nonces は (nonce, user_id, search, expires_at) の表で、形が同じ
// なので使う。search の接頭辞で OAuth の承認と区別する。
const PREFIX = "desktop:";

export type DesktopConsent = { userId: string; request: string };

export class D1DesktopConsents {
  constructor(private readonly db: D1Database) {}

  async save(
    nonce: string,
    consent: DesktopConsent,
    now: number,
    expiresAt: number,
  ): Promise<void> {
    await this.db.batch([
      this.db
        .prepare("DELETE FROM oauth_consent_nonces WHERE expires_at <= ?1")
        .bind(now),
      this.db
        .prepare(
          "INSERT INTO oauth_consent_nonces (nonce, user_id, search, expires_at) VALUES (?1, ?2, ?3, ?4)",
        )
        .bind(nonce, consent.userId, `${PREFIX}${consent.request}`, expiresAt),
    ]);
  }

  /** 取り出すと同時に消す。期限切れと OAuth の nonce は null。 */
  async take(nonce: string, now: number): Promise<DesktopConsent | null> {
    const row = await this.db
      .prepare(
        `DELETE FROM oauth_consent_nonces
         WHERE nonce = ?1 AND expires_at > ?2 AND search LIKE ?3
         RETURNING user_id, search`,
      )
      .bind(nonce, now, `${PREFIX}%`)
      .first<{ user_id: string; search: string }>();
    return row
      ? { userId: row.user_id, request: row.search.slice(PREFIX.length) }
      : null;
  }
}
