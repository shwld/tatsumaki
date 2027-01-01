import type { AttemptCounter } from "../../../application/ports/attempt-counter";

/**
 * 固定の期間で数える。Better Auth の rate limit と同じ表を使い、
 * last_request には期間の始まりを入れる。
 */
export class D1AttemptCounter implements AttemptCounter {
  constructor(private readonly db: D1Database) {}

  async hit(key: string, windowMs: number, now: number): Promise<number> {
    const row = await this.db
      .prepare(
        `INSERT INTO auth_rate_limits (id, key, count, last_request)
         VALUES (?1, ?2, 1, ?3)
         ON CONFLICT(key) DO UPDATE SET
           count = CASE WHEN last_request <= ?3 - ?4 THEN 1 ELSE count + 1 END,
           last_request =
             CASE WHEN last_request <= ?3 - ?4 THEN ?3 ELSE last_request END
         RETURNING count`,
      )
      .bind(crypto.randomUUID(), key, now, windowMs)
      .first<{ count: number }>();
    if (!row) throw new Error("Failed to count a sign-in attempt");
    return row.count;
  }
}
