import type {
  DesktopLoginCode,
  DesktopLoginCodes,
} from "../../../application/ports/desktop-login-codes";

export class D1DesktopLoginCodes implements DesktopLoginCodes {
  constructor(private readonly db: D1Database) {}

  async save(code: DesktopLoginCode, now: number): Promise<void> {
    await this.db.batch([
      this.db
        .prepare("DELETE FROM desktop_login_codes WHERE expires_at <= ?1")
        .bind(now),
      this.db
        .prepare(
          `INSERT INTO desktop_login_codes
             (code_hash, challenge, user_id, expires_at)
           VALUES (?1, ?2, ?3, ?4)`,
        )
        .bind(code.codeHash, code.challenge, code.userId, code.expiresAt),
    ]);
  }

  async take(codeHash: string, now: number): Promise<DesktopLoginCode | null> {
    const row = await this.db
      .prepare(
        `DELETE FROM desktop_login_codes
         WHERE code_hash = ?1 AND expires_at > ?2
         RETURNING challenge, user_id, expires_at`,
      )
      .bind(codeHash, now)
      .first<{ challenge: string; user_id: string; expires_at: number }>();
    return row
      ? {
          codeHash,
          challenge: row.challenge,
          userId: row.user_id,
          expiresAt: row.expires_at,
        }
      : null;
  }
}
