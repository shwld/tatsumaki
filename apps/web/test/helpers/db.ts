import { createDb } from "../../src/infrastructure/db/client";
import {
  authRateLimitsTable,
  authUsersTable,
  authVerificationsTable,
} from "../../src/infrastructure/db/schema/auth";
import { projectLabelsTable } from "../../src/infrastructure/db/schema/project-labels";
import {
  projectInvitationsTable,
  projectMembersTable,
} from "../../src/infrastructure/db/schema/project-members";
import { projectApiKeysTable } from "../../src/infrastructure/db/schema/project-api-keys";
import { projectsTable } from "../../src/infrastructure/db/schema/projects";
import {
  storyOwnersTable,
  storiesTable,
  storyPriorityHistoryTable,
} from "../../src/infrastructure/db/schema/stories";
import { storyLabelsTable } from "../../src/infrastructure/db/schema/story-labels";
import { storyBlockersTable } from "../../src/infrastructure/db/schema/story-blockers";
import { iterationDailySnapshotsTable } from "../../src/infrastructure/db/schema/iteration-daily-snapshots";
import { iterationsTable } from "../../src/infrastructure/db/schema/iterations";
import { storyTimelineEntriesTable } from "../../src/infrastructure/db/schema/story-timeline";
import {
  artifactFilesTable,
  artifactPinsTable,
  artifactUploadSessionFilesTable,
  artifactUploadSessionsTable,
  artifactVersionsTable,
  artifactsTable,
} from "../../src/infrastructure/db/schema/artifacts";
import { projectCreationRequestsTable } from "../../src/infrastructure/db/schema/project-creation-requests";
import { projectDeletionRequestsTable } from "../../src/infrastructure/db/schema/project-deletion-requests";
import { projectOwnershipTransfersTable } from "../../src/infrastructure/db/schema/project-ownership-transfers";
import { objectSweepCursorsTable } from "../../src/infrastructure/db/schema/object-sweep-cursors";
import { usersTable } from "../../src/infrastructure/db/schema/users";

/**
 * Reset database by deleting all data between tests.
 *
 * Tables are created by migrations applied in test/helpers/apply-migrations.ts
 * via @cloudflare/vitest-pool-workers (readD1Migrations + applyD1Migrations).
 *
 * Delete order respects foreign key constraints (children before parents).
 */
export async function resetDatabase(db: D1Database): Promise<void> {
  await db.prepare("DELETE FROM project_name_notifications").run();
  const client = createDb(db);
  await client.delete(objectSweepCursorsTable);
  await client.delete(projectCreationRequestsTable);
  await client.delete(projectDeletionRequestsTable);
  await client.delete(projectOwnershipTransfersTable);
  await client.delete(artifactPinsTable);
  await client.delete(artifactUploadSessionFilesTable);
  await client.delete(artifactUploadSessionsTable);
  await client.delete(artifactFilesTable);
  await client.delete(artifactVersionsTable);
  await client.delete(artifactsTable);
  await client.delete(projectInvitationsTable);
  await client.delete(projectMembersTable);
  await client.delete(projectApiKeysTable);
  await client.delete(storyLabelsTable);
  await client.delete(projectLabelsTable);
  await client.delete(storyTimelineEntriesTable);
  await client.delete(storyBlockersTable);
  await client.delete(storyOwnersTable);
  await client.delete(storyPriorityHistoryTable);
  await client.delete(storiesTable);
  await client.delete(iterationDailySnapshotsTable);
  await client.delete(iterationsTable);
  await client.delete(projectsTable);
  await client.delete(usersTable);
  // onboarding 前の利用者は users に行がないので、別に消す。
  await client.delete(authUsersTable);
  await client.delete(authVerificationsTable);
  await client.delete(authRateLimitsTable);
}
