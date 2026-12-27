import type { ActorChannel } from "../../../domain/entities/story-timeline";
import { and, asc, desc, eq, gt, lt, or, type SQL } from "drizzle-orm";
import { err, ok, type Result } from "neverthrow";
import type {
  StoryActivityAction,
  StoryActivityField,
  StoryTimelineEntry,
} from "../../../domain/entities/story-timeline";
import type {
  ListStoryTimelinePageInput,
  ListStoryTimelinePageResult,
  StoryTimelineReadRepository,
  StoryTimelineReadRepositoryError,
} from "../../../domain/repositories/story-timeline-read-repository";
import { STORY_TIMELINE_READ_REPOSITORY_ERROR } from "../../../domain/repositories/story-timeline-read-repository";
import { createDb, type DbClient } from "../client";
import { storyTimelineEntriesTable } from "../schema/story-timeline";
import { resolveLabelActivityNames } from "./story-activity-label-names";

type TimelineRow = typeof storyTimelineEntriesTable.$inferSelect;

function rowToTimelineEntry(row: TimelineRow): StoryTimelineEntry | null {
  if (row.entryType === "activity") {
    if (!row.storyId || !row.action || !row.fieldName) {
      return null;
    }
    return {
      __typename: "StoryTimelineActivityEntry",
      entryType: "activity",
      id: row.id,
      storyId: row.storyId,
      actorUserId: row.actorUserId,
      actorName: row.actorName,
      agentName: row.agentName,
      actorChannel: row.actorChannel as ActorChannel | null,
      apiKeyName: row.apiKeyName,
      action: row.action as StoryActivityAction,
      fieldName: row.fieldName as StoryActivityField,
      oldValue: row.oldValue,
      newValue: row.newValue,
      createdAt: row.createdAt,
    };
  }

  if (row.entryType === "comment") {
    if (!row.storyId || !row.body) {
      return null;
    }
    return {
      __typename: "StoryTimelineCommentEntry",
      entryType: "comment",
      id: row.id,
      storyId: row.storyId,
      actorUserId: row.actorUserId,
      actorName: row.actorName,
      agentName: row.agentName,
      actorChannel: row.actorChannel as ActorChannel | null,
      apiKeyName: row.apiKeyName,
      body: row.body,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  return null;
}

export class D1StoryTimelineReadRepository
  implements StoryTimelineReadRepository
{
  private readonly db: DbClient;

  constructor(d1: D1Database) {
    this.db = createDb(d1);
  }

  async listByStoryPage(
    projectId: string,
    storyId: string,
    input: ListStoryTimelinePageInput,
  ): Promise<
    Result<ListStoryTimelinePageResult, StoryTimelineReadRepositoryError>
  > {
    const take = input.limit + 1;
    const predicates: SQL[] = [
      eq(storyTimelineEntriesTable.projectId, projectId),
      eq(storyTimelineEntriesTable.storyId, storyId),
    ];

    const oldestFirst = input.order === "oldest";
    const past = oldestFirst ? gt : lt;
    const direction = oldestFirst ? asc : desc;
    if (input.entryType) {
      predicates.push(eq(storyTimelineEntriesTable.entryType, input.entryType));
    }

    if (input.before) {
      predicates.push(
        or(
          past(storyTimelineEntriesTable.createdAt, input.before.createdAt),
          and(
            eq(storyTimelineEntriesTable.createdAt, input.before.createdAt),
            past(storyTimelineEntriesTable.id, input.before.id),
          ),
        )!,
      );
    }

    try {
      const fetched = await this.db
        .select()
        .from(storyTimelineEntriesTable)
        .where(and(...predicates))
        // ページングは投稿日時順（既定は新しい側から `before` カーソルで遡る）
        .orderBy(
          direction(storyTimelineEntriesTable.createdAt),
          direction(storyTimelineEntriesTable.id),
        )
        .limit(take)
        .all();
      const rows = await resolveLabelActivityNames(this.db, fetched);

      const hasMore = rows.length > input.limit;
      const windowRows = hasMore ? rows.slice(0, input.limit) : rows;

      const ascending = oldestFirst ? windowRows : [...windowRows].reverse();
      const entriesAsc: StoryTimelineEntry[] = [];
      for (const row of ascending) {
        const mapped = rowToTimelineEntry(row);
        if (mapped) {
          entriesAsc.push(mapped);
        }
      }

      const last =
        windowRows.length > 0 ? windowRows[windowRows.length - 1]! : null;
      const nextBefore =
        hasMore && last ? { createdAt: last.createdAt, id: last.id } : null;

      return ok({
        entries: entriesAsc,
        hasMore,
        nextBefore,
      });
    } catch {
      return err(STORY_TIMELINE_READ_REPOSITORY_ERROR);
    }
  }
}
