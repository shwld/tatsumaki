import { err, ok, type Result } from "neverthrow";
import {
  MAX_PUSH_SUBSCRIPTIONS_PER_USER,
  type PushSubscription,
  pushBrowserKey,
  type RegisteredPushSubscription,
} from "../../../domain/entities/push-subscription";
import {
  PUSH_SUBSCRIPTION_REPOSITORY_ERROR,
  type PushSubscriptionRepository,
  type PushSubscriptionRepositoryError,
} from "../../../domain/repositories/push-subscription-repository";

export class D1PushSubscriptionRepository
  implements PushSubscriptionRepository
{
  constructor(private readonly db: D1Database) {}

  save(userId: string, subscription: PushSubscription) {
    return this.run(async () => {
      const id = crypto.randomUUID();
      await this.db.batch([
        this.db
          .prepare(
            `INSERT INTO push_subscriptions (endpoint, id, user_id, p256dh, auth, created_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (endpoint) DO UPDATE SET
               id = excluded.id, user_id = excluded.user_id, p256dh = excluded.p256dh,
               auth = excluded.auth, created_at = excluded.created_at`,
          )
          .bind(
            subscription.endpoint,
            id,
            userId,
            subscription.p256dh,
            subscription.auth,
            new Date().toISOString(),
          ),
        // Bounds how many requests one user can make the server send.
        this.db
          .prepare(
            `DELETE FROM push_subscriptions WHERE user_id = ?1 AND endpoint NOT IN (
               SELECT endpoint FROM push_subscriptions WHERE user_id = ?1
               ORDER BY created_at DESC, rowid DESC LIMIT ?2)`,
          )
          .bind(userId, MAX_PUSH_SUBSCRIPTIONS_PER_USER),
      ]);
      return id;
    });
  }

  isOwnedBy(userId: string, endpoint: string) {
    return this.run(async () => {
      const row = await this.db
        .prepare(
          "SELECT 1 FROM push_subscriptions WHERE user_id = ? AND endpoint = ?",
        )
        .bind(userId, endpoint)
        .first();
      return row !== null;
    });
  }

  deleteOwn(userId: string, endpoint: string) {
    return this.run(async () => {
      await this.db
        .prepare(
          "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?",
        )
        .bind(userId, endpoint)
        .run();
    });
  }

  deleteById(id: string) {
    return this.run(async () => {
      await this.db
        .prepare("DELETE FROM push_subscriptions WHERE id = ?")
        .bind(id)
        .run();
    });
  }

  deleteBrowser(userId: string, browserKey: string) {
    return this.run(async () => {
      // At most MAX_PUSH_SUBSCRIPTIONS_PER_USER rows.
      const { results } = await this.db
        .prepare("SELECT endpoint FROM push_subscriptions WHERE user_id = ?")
        .bind(userId)
        .all<{ endpoint: string }>();
      for (const { endpoint } of results) {
        if ((await pushBrowserKey(endpoint)) !== browserKey) continue;
        await this.db
          .prepare(
            "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?",
          )
          .bind(userId, endpoint)
          .run();
      }
    });
  }

  listForProjectWriters(projectId: string, userIds: string[]) {
    return this.run(async () => {
      // json_each keeps this one bound parameter, however many members.
      const { results } = await this.db
        .prepare(
          `SELECT p.id, p.user_id AS userId, p.endpoint, p.p256dh, p.auth FROM push_subscriptions p
           JOIN project_members m ON m.user_id = p.user_id
             AND m.project_id = ? AND m.role <> 'viewer'
           WHERE p.user_id IN (SELECT value FROM json_each(?))`,
        )
        .bind(projectId, JSON.stringify(userIds))
        .all<RegisteredPushSubscription>();
      return results;
    });
  }

  private async run<T>(
    query: () => Promise<T>,
  ): Promise<Result<T, PushSubscriptionRepositoryError>> {
    try {
      return ok(await query());
    } catch {
      // The error may quote the bound endpoint or keys, so it is not logged.
      return err(PUSH_SUBSCRIPTION_REPOSITORY_ERROR);
    }
  }
}
