import { sql } from "drizzle-orm";
import { integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

export const projectCreationRequestsTable = sqliteTable(
  "project_creation_requests",
  {
    projectId: text("project_id").primaryKey(),
    requesterUserId: text("requester_user_id").notNull(),
    name: text("name").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    acquisitionRequestId: text("acquisition_request_id").notNull(),
    invitationDigest: text("invitation_digest"),
    status: text("status").notNull().default("pending"),
    attemptCount: integer("attempt_count").notNull().default(0),
    materializeFailureCount: integer("materialize_failure_count")
      .notNull()
      .default(0),
    nextAttemptAt: text("next_attempt_at"),
    lastError: text("last_error"),
    stalledReason: text("stalled_reason"),
    outcomeNotified: integer("outcome_notified").notNull().default(1),
    outcomeAt: text("outcome_at"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => ({
    requesterKey: unique().on(table.requesterUserId, table.idempotencyKey),
  }),
);
