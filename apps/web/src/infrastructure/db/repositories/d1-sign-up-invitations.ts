import { and, eq, sql } from "drizzle-orm";
import { createDb } from "../client";
import { projectInvitationsTable } from "../schema/project-members";

/** そのメール宛ての、受けられる招待があるか。 */
export async function hasPendingInvitationForEmail(
  db: D1Database,
  email: string,
): Promise<boolean> {
  const rows = await createDb(db)
    .select({ id: projectInvitationsTable.id })
    .from(projectInvitationsTable)
    .where(
      and(
        eq(projectInvitationsTable.targetEmail, email),
        eq(projectInvitationsTable.status, "pending"),
        sql`datetime(${projectInvitationsTable.expiresAt}) > CURRENT_TIMESTAMP`,
      ),
    )
    .limit(1);
  return rows.length > 0;
}
