import { storyDecisionsTable } from "../schema/story-decisions";
import { projectsTable } from "../schema/projects";
import type { AcceptancePolicy } from "../../../domain/entities/project";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { err, ok, type Result } from "neverthrow";
import { ulid } from "ulid";
import type {
  Story,
  StoryLabel,
  StoryPoint,
  StoryRelation,
  StoryPriorityHistory,
  StoryStatus,
  StoryType,
} from "../../../domain/entities/story";
import {
  INVALID_STORY_IS_ICEBOX_ERROR,
  isResolvedStoryStatus,
  requiresIterationForStatusChange,
  resolveStoryIsIcebox,
  STORY_STATUSES,
} from "../../../domain/entities/story";
import type {
  AcceptedStoryIterationAnchor,
  CreateStoryInput,
  ListStoriesInput,
  ListStoriesSummary,
  ReassignStoriesAcrossIterationsInput,
  PlaceStoryNextToInput,
  StoryPosition,
  ReorderStoriesInput,
  StoryBlockerPair,
  StoryPlacementTarget,
  StoryRepository,
  StoryRepositoryError,
  UpdateStoryInput,
} from "../../../domain/repositories/story-repository";
import {
  STORY_OWNER_NOT_PROJECT_MEMBER_ERROR,
  STORY_REPOSITORY_ERROR,
  ACCEPTANCE_REQUIRES_HUMAN_ERROR,
  STORY_STATUS_CHANGED_CONCURRENTLY_ERROR,
  STORY_ARCHIVED_ERROR,
  STORY_LABEL_NOT_IN_PROJECT_ERROR,
  STORY_PLACEMENT_ANCHOR_NOT_FOUND_ERROR,
  STORY_PLACEMENT_ANCHOR_NOT_IN_BACKLOG_ERROR,
  STORY_REQUESTER_NOT_PROJECT_MEMBER_ERROR,
} from "../../../domain/repositories/story-repository";
import { todayIso } from "../../../shared/date/today-iso";
import { createDb, type DbClient } from "../client";
import { epicsTable } from "../schema/epics";
import { iterationsTable } from "../schema/iterations";
import { projectLabelsTable } from "../schema/project-labels";
import { projectMembersTable } from "../schema/project-members";
import { storyBlockersTable } from "../schema/story-blockers";
import { storyLabelsTable } from "../schema/story-labels";
import { storyReviewUrlsTable } from "../schema/story-review-urls";
import {
  STORY_REVIEW_URL_LIMIT_ERROR,
  STORY_REVIEW_URL_LIMITS,
  type StoryReviewUrl,
  type StoryReviewUrlType,
} from "../../../domain/entities/story-review-url";
import {
  storyOwnersTable,
  storyPriorityHistoryTable,
  storiesTable,
} from "../schema/stories";

type StoryRow = typeof storiesTable.$inferSelect;
type StoryPriorityHistoryRow = typeof storyPriorityHistoryTable.$inferSelect;
type StoryBlockerRow = typeof storyBlockersTable.$inferSelect;

type StoryLabelsByStoryId = ReadonlyMap<string, StoryLabel[]>;
type ReviewUrlsByStoryId = ReadonlyMap<string, StoryReviewUrl[]>;

function toStoryRelation(row: {
  id: string;
  storyNumber: number;
  title: string;
  status: string;
}): StoryRelation {
  return {
    id: row.id,
    storyNumber: row.storyNumber,
    title: row.title,
    status: STORY_STATUSES.includes(row.status as StoryStatus)
      ? (row.status as StoryStatus)
      : "Unstarted",
  };
}

function toStory(
  row: StoryRow,
  ownerIdsByStoryId: ReadonlyMap<string, string[]>,
  labelsByStoryId: StoryLabelsByStoryId,
  reviewUrlsByStoryId: ReviewUrlsByStoryId,
): Story {
  const rawStoryPoint = row.storyPoint;
  const storyPoint =
    typeof rawStoryPoint === "number" && Number.isInteger(rawStoryPoint)
      ? (rawStoryPoint as StoryPoint)
      : null;

  const status = STORY_STATUSES.includes(row.status as StoryStatus)
    ? (row.status as StoryStatus)
    : "Unstarted";

  return {
    __typename: "Story",
    id: row.id,
    storyNumber: row.storyNumber,
    projectId: row.projectId,
    title: row.title,
    description: row.description,
    type: row.type as StoryType,
    status,
    statusChangedAt: row.statusChangedAt,
    completedAt: row.completedAt ?? null,
    archivedAt: row.archivedAt,
    storyPoint,
    labels: labelsByStoryId.get(row.id) ?? [],
    iterationId: row.iterationId ?? null,
    isIcebox: row.isIcebox === 1,
    ownerIds: ownerIdsByStoryId.get(row.id) ?? [],
    requesterId: row.requesterId,
    releaseDate: row.releaseDate ?? null,
    reviewUrls: reviewUrlsByStoryId.get(row.id) ?? [],
    position: row.position,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    isBlocked: false,
    isBlocking: false,
    blockingStories: [],
    blockedStories: [],
  };
}

function toStorySummary(
  row: StoryRow,
  ownerIdsByStoryId: ReadonlyMap<string, string[]>,
  labelsByStoryId: StoryLabelsByStoryId,
  reviewUrlsByStoryId: ReviewUrlsByStoryId,
): Story {
  const rawStoryPoint = row.storyPoint;
  const storyPoint =
    typeof rawStoryPoint === "number" && Number.isInteger(rawStoryPoint)
      ? (rawStoryPoint as StoryPoint)
      : null;

  const status = STORY_STATUSES.includes(row.status as StoryStatus)
    ? (row.status as StoryStatus)
    : "Unstarted";

  return {
    __typename: "Story",
    id: row.id,
    storyNumber: row.storyNumber,
    projectId: row.projectId,
    title: row.title,
    description: "",
    type: row.type as StoryType,
    status,
    statusChangedAt: row.statusChangedAt,
    completedAt: row.completedAt ?? null,
    archivedAt: row.archivedAt,
    storyPoint,
    labels: labelsByStoryId.get(row.id) ?? [],
    iterationId: row.iterationId ?? null,
    isIcebox: row.isIcebox === 1,
    ownerIds: ownerIdsByStoryId.get(row.id) ?? [],
    requesterId: row.requesterId,
    releaseDate: row.releaseDate ?? null,
    reviewUrls: reviewUrlsByStoryId.get(row.id) ?? [],
    position: row.position,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    isBlocked: false,
    isBlocking: false,
    blockingStories: [],
    blockedStories: [],
  };
}

type StoryGuardState = {
  status: string;
  isIcebox: number;
  iterationId: string | null;
  /** Set when the write is only allowed if the status never changed. */
  statusRevision?: number;
  /** Set when the write is computed from the story's position. */
  position?: number;
  /** Set when the write is only allowed while the project lets agents accept. */
  acceptance?: SQL;
};

function storyUnchangedGuard(storyId: string, current: StoryGuardState): SQL {
  return sql`exists (select 1 from ${storiesTable} as target where target.id = ${storyId} and target.status = ${current.status} and target.is_icebox = ${current.isIcebox} and ${
    current.iterationId === null
      ? sql`target.iteration_id is null`
      : sql`target.iteration_id = ${current.iterationId}`
  } and ${
    current.position === undefined
      ? sql`1 = 1`
      : sql`target.position = ${current.position}`
  } and ${
    current.statusRevision === undefined
      ? sql`1 = 1`
      : sql`target.status_revision = ${current.statusRevision}`
  } and target.archived_at is null) and ${current.acceptance ?? sql`1 = 1`}`;
}

/** Old position of a story that is not among the non-Icebox stories yet. */
const NOT_IN_BACKLOG_POSITION = Number.MAX_SAFE_INTEGER;

/**
 * The position a placed story takes, evaluated inside the write itself. A
 * before/after anchor that is archived, in the Icebox or gone yields NULL, which
 * violates NOT NULL on `position` and rolls back the whole batch.
 *
 * Moving down past `oldPosition` takes the slot just before the target, since
 * the stories in between close the gap behind it.
 */
function placementPositionSql(
  projectId: string,
  storyId: string,
  placement: StoryPlacementTarget,
  oldPosition: number,
): SQL {
  let target: SQL;
  if (placement.position === "top") {
    target = sql`(select coalesce(min(p.position), 1) from ${storiesTable} as p where p.project_id = ${projectId} and p.id != ${storyId} and p.is_icebox = 0 and p.archived_at is null)`;
  } else if (placement.position === "end") {
    target = sql`(select coalesce(max(p.position), 0) + 1 from ${storiesTable} as p where p.project_id = ${projectId} and p.id != ${storyId})`;
  } else {
    const offset = placement.position === "after" ? 1 : 0;
    target = sql`(select a.position + ${offset} from ${storiesTable} as a where a.id = ${placement.anchorId} and a.project_id = ${projectId} and a.is_icebox = 0 and a.archived_at is null)`;
  }
  return sql`(case when ${target} > ${oldPosition} then ${target} - 1 else ${target} end)`;
}

/**
 * Moves the non-Icebox stories whose order relative to the placed story
 * changed by one position each, and records them in the priority history. Run
 * after the placed story holds its new position.
 */
function placementShiftStatements(
  db: DbClient,
  projectId: string,
  storyId: string,
  oldPosition: number,
  guard: SQL,
): BatchItem<"sqlite">[] {
  const placedPosition = sql`(select t.position from ${storiesTable} as t where t.id = ${storyId})`;
  const windows = [
    {
      delta: 1,
      range: sql`${storiesTable.position} >= ${placedPosition} and ${storiesTable.position} < ${oldPosition}`,
    },
    ...(oldPosition === NOT_IN_BACKLOG_POSITION
      ? []
      : [
          {
            delta: -1,
            range: sql`${storiesTable.position} > ${oldPosition} and ${storiesTable.position} <= ${placedPosition}`,
          },
        ]),
  ];
  return windows.flatMap(({ delta, range }) => {
    const affected = sql`${storiesTable.projectId} = ${projectId} and ${storiesTable.id} != ${storyId} and ${storiesTable.isIcebox} = 0 and ${storiesTable.archivedAt} is null and ${range}`;
    return [
      // Reads the positions the shift below replaces.
      db
        .insert(storyPriorityHistoryTable)
        .select(
          sql`select lower(hex(randomblob(16))), ${storiesTable.id}, ${storiesTable.position}, ${storiesTable.position} + ${delta}, CURRENT_TIMESTAMP from ${storiesTable} where ${affected} and ${guard}`,
        ),
      db
        .update(storiesTable)
        .set({
          position: sql`${storiesTable.position} + ${delta}`,
          updatedAt: sql`CURRENT_TIMESTAMP`,
        })
        .where(and(affected, guard)),
    ];
  });
}

const REORDER_ATTEMPTS = 3;

interface ReorderMove {
  storyId: string;
  fromPosition: number;
  toPosition: number;
}

/**
 * Puts `orderedIds` into the places they occupy in `stories`, which is sorted by
 * (position, id). Positions only grow where a tie cannot express the new order.
 * Returns null when an ID is not in `stories`.
 */
function planReorder(
  stories: StoryPosition[],
  orderedIds: string[],
): ReorderMove[] | null {
  const byId = new Map(stories.map((story) => [story.id, story]));
  const requested = new Set(orderedIds);
  if (!orderedIds.every((id) => byId.has(id))) return null;

  let next = 0;
  const reordered = stories.map((story) =>
    requested.has(story.id)
      ? (byId.get(orderedIds[next++]) as StoryPosition)
      : story,
  );

  let previous: StoryPosition | undefined;
  return reordered.flatMap((story, index) => {
    const lowest = previous
      ? previous.position + (story.id > previous.id ? 0 : 1)
      : -Infinity;
    const toPosition = Math.max(stories[index].position, lowest);
    previous = { id: story.id, position: toPosition };
    return toPosition === story.position
      ? []
      : [{ storyId: story.id, fromPosition: story.position, toPosition }];
  });
}

function storyHasAnyLabelId(labelIds: string[]): SQL {
  return sql`exists (
    select 1
    from ${storyLabelsTable}
    where ${storyLabelsTable.storyId} = ${storiesTable.id}
      and ${storyLabelsTable.labelId} in (select value from json_each(${JSON.stringify([...new Set(labelIds)])}))
  )`;
}

/** An epic's stories are the stories carrying its label (ADR-0013). */
function belongsToAnyEpic(epicIds: string[]): SQL {
  return sql`exists (
    select 1
    from ${storyLabelsTable}
    join ${epicsTable} on ${epicsTable.labelId} = ${storyLabelsTable.labelId}
    where ${storyLabelsTable.storyId} = ${storiesTable.id}
      and ${inArray(epicsTable.id, epicIds)}
  )`;
}

function buildListFilters(input: ListStoriesInput): SQL[] {
  const filters: SQL[] = [eq(storiesTable.projectId, input.projectId)];
  if (input.archived !== "include") {
    filters.push(
      input.archived === "only"
        ? isNotNull(storiesTable.archivedAt)
        : isNull(storiesTable.archivedAt),
    );
  }
  const normalizedQuery = input.query?.trim().toLowerCase();

  if (input.status !== undefined) {
    filters.push(eq(storiesTable.status, input.status));
  }

  if (Array.isArray(input.statuses) && input.statuses.length > 0) {
    filters.push(inArray(storiesTable.status, input.statuses));
  }

  if (Array.isArray(input.types) && input.types.length > 0) {
    filters.push(inArray(storiesTable.type, input.types));
  }

  if (input.epicId !== undefined) {
    filters.push(belongsToAnyEpic([input.epicId]));
  }

  if (Array.isArray(input.epicIds) && input.epicIds.length > 0) {
    filters.push(belongsToAnyEpic(input.epicIds));
  }

  if (input.requesterId !== undefined) {
    filters.push(eq(storiesTable.requesterId, input.requesterId));
  }

  if (input.isIcebox !== undefined) {
    filters.push(eq(storiesTable.isIcebox, input.isIcebox ? 1 : 0));
  }

  if (input.iterationId !== undefined) {
    filters.push(eq(storiesTable.iterationId, input.iterationId));
  }

  if (input.excludeIterationId !== undefined) {
    filters.push(
      sql`(${storiesTable.iterationId} is null or ${storiesTable.iterationId} <> ${input.excludeIterationId})`,
    );
  }

  if (input.iterationDateScope !== undefined) {
    const today = todayIso();
    const scopeCondition =
      input.iterationDateScope === "past"
        ? sql`${iterationsTable.endDate} <= ${today}`
        : input.iterationDateScope === "current"
          ? sql`${iterationsTable.startDate} <= ${today} and ${iterationsTable.endDate} > ${today}`
          : sql`${iterationsTable.startDate} > ${today}`;
    const inScopeIteration = sql`exists (
      select 1
      from ${iterationsTable}
      where ${iterationsTable.id} = ${storiesTable.iterationId}
        and ${iterationsTable.projectId} = ${input.projectId}
        and ${scopeCondition}
    )`;
    if (input.includeUnassignedIteration === true) {
      filters.push(
        sql`(${storiesTable.iterationId} is null or ${inScopeIteration})`,
      );
    } else {
      filters.push(
        sql`(${storiesTable.iterationId} is not null and ${inScopeIteration})`,
      );
    }
  }

  if (input.ownerId !== undefined) {
    filters.push(
      sql`exists (
        select 1
        from ${storyOwnersTable}
        where ${storyOwnersTable.storyId} = ${storiesTable.id}
          and ${storyOwnersTable.userId} = ${input.ownerId}
      )`,
    );
  }

  if (Array.isArray(input.ownerIds) && input.ownerIds.length > 0) {
    filters.push(
      sql`exists (
        select 1
        from ${storyOwnersTable}
        where ${storyOwnersTable.storyId} = ${storiesTable.id}
          and ${storyOwnersTable.userId} in (${sql.join(
            input.ownerIds.map((id) => sql`${id}`),
            sql`, `,
          )})
      )`,
    );
  }

  if (Array.isArray(input.labelIds) && input.labelIds.length > 0) {
    filters.push(storyHasAnyLabelId(input.labelIds));
  }

  if (normalizedQuery) {
    const escaped = normalizedQuery.replace(/[\\%_]/g, "\\$&");
    const like = `%${escaped}%`;
    filters.push(
      sql`(
        lower(${storiesTable.title}) like ${like} escape '\\'
        or lower(${storiesTable.description}) like ${like} escape '\\'
        or exists (
          select 1
          from ${storyLabelsTable}
          join ${projectLabelsTable}
            on ${projectLabelsTable.id} = ${storyLabelsTable.labelId}
          where ${storyLabelsTable.storyId} = ${storiesTable.id}
            and lower(${projectLabelsTable.name}) like ${like} escape '\\'
        )
      )`,
    );
  }

  return filters;
}

const CURRENT_PANEL_STATUSES: ReadonlySet<StoryStatus> = new Set([
  "Started",
  "Finished",
  "Delivered",
]);

function currentAcceptedFirstOrder(): SQL[] {
  return [
    sql`case when ${storiesTable.status} = 'Accepted' then 0 else 1 end`,
    sql`case when ${storiesTable.status} = 'Accepted' then ${storiesTable.statusChangedAt} end asc`,
    asc(storiesTable.position),
    asc(storiesTable.id),
  ];
}

/** Sections must stay the same as `resolveStorySection`. */
function panelOrder(currentIterationId: string | null): SQL[] {
  const inCurrentIteration = sql`coalesce(${storiesTable.iterationId} = ${currentIterationId}, 0)`;
  const isDone = sql`${storiesTable.status} = 'Accepted' and not ${inCurrentIteration}`;
  const inProgress = and(
    eq(storiesTable.isIcebox, 0),
    inArray(storiesTable.status, [...CURRENT_PANEL_STATUSES]),
  );
  return [
    sql`case
      when ${isDone} then 0
      when ${storiesTable.status} = 'Accepted' or ${inProgress} or ${inCurrentIteration} then 1
      when ${storiesTable.isIcebox} = 0 then 2
      else 3
    end`,
    sql`case when ${isDone} then ${storiesTable.statusChangedAt} end desc`,
    sql`case when ${isDone} then ${storiesTable.id} end desc`,
    ...currentAcceptedFirstOrder(),
  ];
}

function listOrder(order: ListStoriesInput["order"]): SQL[] {
  if (typeof order === "object") {
    return panelOrder(order.panelCurrentIterationId);
  }
  switch (order) {
    case "statusChangedAtAsc":
      return [asc(storiesTable.statusChangedAt), asc(storiesTable.id)];
    case "statusChangedAtDesc":
      return [desc(storiesTable.statusChangedAt), desc(storiesTable.id)];
    case "currentAcceptedFirst":
      return currentAcceptedFirstOrder();
    default:
      return [asc(storiesTable.position), asc(storiesTable.id)];
  }
}

function toStoryPriorityHistory(
  row: StoryPriorityHistoryRow,
): StoryPriorityHistory {
  return {
    __typename: "StoryPriorityHistory",
    id: row.id,
    storyId: row.storyId,
    fromPosition: row.fromPosition,
    toPosition: row.toPosition,
    changedAt: row.changedAt,
  };
}

const BACKLOG_PANEL_STATUSES: ReadonlySet<StoryStatus> = new Set([
  "Unstarted",
  "Rejected",
]);

function isBacklogStoryInput(input: CreateStoryInput): boolean {
  if (input.isIcebox) {
    return false;
  }

  if (input.status === "Accepted") {
    return false;
  }

  return !CURRENT_PANEL_STATUSES.has(input.status);
}

function isIceboxStoryInput(input: CreateStoryInput): boolean {
  return input.isIcebox;
}

export class D1StoryRepository implements StoryRepository {
  private readonly db: DbClient;
  private readonly d1: D1Database;

  constructor(d1: D1Database) {
    this.d1 = d1;
    this.db = createDb(d1);
  }

  private attachStoryRelations(
    stories: Story[],
    blockerRows: StoryBlockerRow[],
    relationByStoryId: Map<string, StoryRelation>,
  ): Story[] {
    const storyById = new Map(
      stories.map((story) => {
        return [story.id, story];
      }),
    );

    const activelyBlockedIds = new Set<string>();
    for (const row of blockerRows) {
      const blocking = storyById.get(row.blockingStoryId);
      const blocked = storyById.get(row.blockedStoryId);
      if (!blocking && !blocked) {
        continue;
      }

      const blockingRelation = relationByStoryId.get(row.blockingStoryId);
      const blockedRelation = relationByStoryId.get(row.blockedStoryId);
      if (!blockingRelation || !blockedRelation) {
        continue;
      }

      if (blocked) {
        blocked.blockingStories = [
          ...(blocked.blockingStories ?? []),
          blockingRelation,
        ];
        if (
          !blocking?.archivedAt &&
          !isResolvedStoryStatus(blockingRelation.status)
        ) {
          activelyBlockedIds.add(blocked.id);
        }
      }

      if (blocking) {
        blocking.blockedStories = [
          ...(blocking.blockedStories ?? []),
          blockedRelation,
        ];
      }
    }

    for (const story of stories) {
      story.blockingStories = (story.blockingStories ?? []).sort((a, b) => {
        return a.title.localeCompare(b.title);
      });
      story.blockedStories = (story.blockedStories ?? []).sort((a, b) => {
        return a.title.localeCompare(b.title);
      });
      story.isBlocked = activelyBlockedIds.has(story.id);
      story.isBlocking =
        !story.archivedAt &&
        !isResolvedStoryStatus(story.status) &&
        (story.blockedStories?.length ?? 0) > 0;
    }

    return stories;
  }

  private async listOwnerIdsByStoryIds(
    storyIds: string[],
  ): Promise<Map<string, string[]>> {
    const ownerIdsByStoryId = new Map<string, string[]>();

    if (storyIds.length === 0) {
      return ownerIdsByStoryId;
    }

    // D1 has a limit of 100 bind parameters per query
    const chunks = chunkArray(storyIds, D1_MAX_BIND_PARAMS);
    const allRows = [];
    for (const chunk of chunks) {
      const rows = await this.db
        .select({
          storyId: storyOwnersTable.storyId,
          userId: storyOwnersTable.userId,
        })
        .from(storyOwnersTable)
        .where(inArray(storyOwnersTable.storyId, chunk))
        .orderBy(asc(storyOwnersTable.storyId), asc(storyOwnersTable.userId))
        .all();
      allRows.push(...rows);
    }

    for (const row of allRows) {
      const current = ownerIdsByStoryId.get(row.storyId) ?? [];
      current.push(row.userId);
      ownerIdsByStoryId.set(row.storyId, current);
    }

    return ownerIdsByStoryId;
  }

  private async listLabelsByStoryIds(
    storyIds: string[],
  ): Promise<Map<string, StoryLabel[]>> {
    const labelsByStoryId = new Map<string, StoryLabel[]>();
    for (const chunk of chunkArray(storyIds, D1_MAX_BIND_PARAMS)) {
      const rows = await this.db
        .select({
          storyId: storyLabelsTable.storyId,
          labelId: projectLabelsTable.id,
          name: projectLabelsTable.name,
        })
        .from(storyLabelsTable)
        .innerJoin(
          projectLabelsTable,
          eq(projectLabelsTable.id, storyLabelsTable.labelId),
        )
        .where(inArray(storyLabelsTable.storyId, chunk))
        .orderBy(asc(storyLabelsTable.storyId), asc(projectLabelsTable.name))
        .all();
      for (const row of rows) {
        const current = labelsByStoryId.get(row.storyId) ?? [];
        current.push({ id: row.labelId, name: row.name });
        labelsByStoryId.set(row.storyId, current);
      }
    }
    return labelsByStoryId;
  }

  private async listReviewUrlsByStoryIds(
    storyIds: string[],
  ): Promise<Map<string, StoryReviewUrl[]>> {
    const reviewUrlsByStoryId = new Map<string, StoryReviewUrl[]>();
    for (const chunk of chunkArray(storyIds, D1_MAX_BIND_PARAMS)) {
      const rows = await this.db
        .select({
          storyId: storyReviewUrlsTable.storyId,
          type: storyReviewUrlsTable.type,
          url: storyReviewUrlsTable.url,
        })
        .from(storyReviewUrlsTable)
        .where(inArray(storyReviewUrlsTable.storyId, chunk))
        .orderBy(asc(storyReviewUrlsTable.storyId), sql`rowid`)
        .all();
      for (const row of rows) {
        const current = reviewUrlsByStoryId.get(row.storyId) ?? [];
        current.push({ type: row.type as StoryReviewUrlType, url: row.url });
        reviewUrlsByStoryId.set(row.storyId, current);
      }
    }
    return reviewUrlsByStoryId;
  }

  /**
   * True while the story would keep within the limit after the change. It reads
   * the same before, during and after the statements that apply the change, so
   * each of them can be guarded by it.
   */
  private reviewUrlLimitGuard(
    storyId: string,
    add: StoryReviewUrl[],
    remove: string[],
  ): SQL {
    if (add.length === 0) return sql`1 = 1`;
    return sql`(select count(*) from (select ${storyReviewUrlsTable.url} from ${storyReviewUrlsTable} where ${storyReviewUrlsTable.storyId} = ${storyId} and ${storyReviewUrlsTable.url} not in (select value from json_each(${JSON.stringify(remove)})) union select json_extract(value, '$.url') from json_each(${JSON.stringify(add)}))) <= ${STORY_REVIEW_URL_LIMITS.perStory}`;
  }

  private async exceedsReviewUrlLimit(
    storyId: string,
    add: StoryReviewUrl[],
    remove: string[],
  ): Promise<boolean> {
    if (add.length === 0) return false;
    const current =
      (await this.listReviewUrlsByStoryIds([storyId])).get(storyId) ?? [];
    const urls = new Set(
      current.map((entry) => entry.url).filter((url) => !remove.includes(url)),
    );
    for (const entry of add) urls.add(entry.url);
    return urls.size > STORY_REVIEW_URL_LIMITS.perStory;
  }

  private buildReviewUrlStatements(
    storyId: string,
    add: StoryReviewUrl[],
    remove: string[],
    createdBy: string | null,
    guard: SQL = sql`1 = 1`,
  ): BatchItem<"sqlite">[] {
    const statements: BatchItem<"sqlite">[] = [];
    if (remove.length > 0) {
      statements.push(
        this.db.delete(storyReviewUrlsTable).where(
          sql`${storyReviewUrlsTable.storyId} = ${storyId}
              and ${storyReviewUrlsTable.url} in (select value from json_each(${JSON.stringify(remove)}))
              and ${guard}`,
        ),
      );
    }
    if (add.length > 0) {
      statements.push(
        this.db
          .insert(storyReviewUrlsTable)
          .select(
            sql`select lower(hex(randomblob(16))), ${storyId}, json_extract(value, '$.type'), json_extract(value, '$.url'), ${createdBy}, CURRENT_TIMESTAMP
              from json_each(${JSON.stringify(add)})
              where ${guard}
              order by key`,
          )
          .onConflictDoNothing(),
      );
    }
    return statements;
  }

  private async assertLabelIdsBelongToProject(
    projectId: string,
    labelIds: string[],
  ): Promise<Result<void, StoryRepositoryError>> {
    const uniqueIds = [...new Set(labelIds)];
    for (const chunk of chunkArray(uniqueIds, D1_MAX_BIND_PARAMS - 1)) {
      const rows = await this.db
        .select({ id: projectLabelsTable.id })
        .from(projectLabelsTable)
        .where(
          and(
            eq(projectLabelsTable.projectId, projectId),
            inArray(projectLabelsTable.id, chunk),
          ),
        )
        .all();
      if (rows.length !== chunk.length) {
        return err(STORY_LABEL_NOT_IN_PROJECT_ERROR);
      }
    }
    return ok(undefined);
  }

  // Label edits are idempotent inserts and deletes keyed by (story, label), so concurrent edits never remove labels they did not name.
  // IDs are bound as one JSON array each so the D1 bind limit does not depend on how many labels a request carries.
  private buildLabelStatements(
    projectId: string,
    storyId: string,
    input: Pick<
      UpdateStoryInput,
      "labelIds" | "addLabelIds" | "removeLabelIds"
    >,
    guard: SQL = sql`1 = 1`,
  ): BatchItem<"sqlite">[] {
    const json = (values: string[]) => JSON.stringify([...new Set(values)]);
    const statements: BatchItem<"sqlite">[] = [];

    if (input.labelIds !== undefined) {
      statements.push(
        this.db.delete(storyLabelsTable).where(
          sql`${storyLabelsTable.storyId} = ${storyId}
              and ${storyLabelsTable.labelId} not in (select value from json_each(${json(input.labelIds)}))
              and ${guard}`,
        ),
      );
    }

    if (input.removeLabelIds && input.removeLabelIds.length > 0) {
      statements.push(
        this.db.delete(storyLabelsTable).where(
          sql`${storyLabelsTable.storyId} = ${storyId}
              and ${storyLabelsTable.labelId} in (select value from json_each(${json(input.removeLabelIds)}))
              and ${guard}`,
        ),
      );
    }

    const addIds = [...(input.labelIds ?? []), ...(input.addLabelIds ?? [])];
    if (addIds.length > 0) {
      statements.push(
        this.db
          .insert(storyLabelsTable)
          .select(
            sql`select ${projectId}, ${storyId}, id, CURRENT_TIMESTAMP
              from project_labels
              where project_id = ${projectId}
                and id in (select value from json_each(${json(addIds)}))
                and ${guard}`,
          )
          .onConflictDoNothing(),
      );
    }

    return statements;
  }

  private async validateLabelInput(
    projectId: string,
    input: Pick<UpdateStoryInput, "labelIds" | "addLabelIds">,
  ): Promise<Result<void, StoryRepositoryError>> {
    return this.assertLabelIdsBelongToProject(projectId, [
      ...(input.labelIds ?? []),
      ...(input.addLabelIds ?? []),
    ]);
  }

  private async listWithRelations(rows: StoryRow[]): Promise<Story[]> {
    if (rows.length === 0) {
      return [];
    }

    const ids = rows.map((story) => {
      return story.id;
    });
    const ownerIdsByStoryId = await this.listOwnerIdsByStoryIds(ids);
    const labelsByStoryId = await this.listLabelsByStoryIds(ids);
    const reviewUrlsByStoryId = await this.listReviewUrlsByStoryIds(ids);
    const stories = rows.map((row) => {
      return toStory(
        row,
        ownerIdsByStoryId,
        labelsByStoryId,
        reviewUrlsByStoryId,
      );
    });

    const relationByStoryId = new Map(
      stories.map((story) => {
        return [story.id, toStoryRelation(story)];
      }),
    );
    // D1 has a limit of 100 bind parameters per query.
    // This query uses 2 IN clauses, so chunk at half the limit.
    const blockerChunks = chunkArray(ids, D1_MAX_BIND_PARAMS_HALF);
    const blockerRows = [];
    for (const chunk of blockerChunks) {
      const rows = await this.db
        .select()
        .from(storyBlockersTable)
        .where(
          or(
            inArray(storyBlockersTable.blockingStoryId, chunk),
            inArray(storyBlockersTable.blockedStoryId, chunk),
          ),
        )
        .all();
      blockerRows.push(...rows);
    }

    await this.markAwaitingDecisions(stories);
    return this.attachStoryRelations(stories, blockerRows, relationByStoryId);
  }

  private async markAwaitingDecisions(stories: Story[]): Promise<void> {
    const byId = new Map(stories.map((story) => [story.id, story]));
    for (const chunk of chunkArray([...byId.keys()], D1_MAX_BIND_PARAMS)) {
      const rows = await this.d1
        .prepare(
          `SELECT DISTINCT story_id FROM story_decisions WHERE status = 'open' AND story_id IN (${chunk.map(() => "?").join(", ")})`,
        )
        .bind(...chunk)
        .all<{ story_id: string }>();
      for (const row of rows.results) {
        const story = byId.get(row.story_id);
        if (story) story.isAwaitingDecision = true;
      }
    }
  }

  private async enrichSummaryBlockFlags(stories: Story[]): Promise<Story[]> {
    if (stories.length === 0) {
      return stories;
    }
    const ids = stories.map((story) => story.id);
    const blockedStoryIds = new Set<string>();
    const blockingStoryIds = new Set<string>();
    const chunks = chunkArray(ids, D1_MAX_BIND_PARAMS);
    for (const chunk of chunks) {
      const [blockedRows, blockingRows] = await Promise.all([
        this.db
          .select({ id: storyBlockersTable.blockedStoryId })
          .from(storyBlockersTable)
          .where(
            and(
              inArray(storyBlockersTable.blockedStoryId, chunk),
              sql`exists (select 1 from stories where id = ${storyBlockersTable.blockingStoryId} and archived_at is null and status not in ('Accepted', 'Rejected'))`,
            ),
          )
          .all(),
        this.db
          .select({ id: storyBlockersTable.blockingStoryId })
          .from(storyBlockersTable)
          .where(
            and(
              inArray(storyBlockersTable.blockingStoryId, chunk),
              sql`exists (select 1 from stories where id = ${storyBlockersTable.blockedStoryId} and archived_at is null)`,
            ),
          )
          .all(),
      ]);
      for (const row of blockedRows) {
        blockedStoryIds.add(row.id);
      }
      for (const row of blockingRows) {
        blockingStoryIds.add(row.id);
      }
    }

    for (const story of stories) {
      story.isBlocked = blockedStoryIds.has(story.id);
      story.isBlocking =
        !story.archivedAt &&
        !isResolvedStoryStatus(story.status) &&
        blockingStoryIds.has(story.id);
    }
    await this.markAwaitingDecisions(stories);
    return stories;
  }

  private async findStoryRelationsByIds(
    projectId: string,
    ids: string[],
  ): Promise<Map<string, StoryRelation>> {
    if (ids.length === 0) {
      return new Map();
    }

    const uniqueIds = Array.from(new Set(ids));
    // D1 has a limit of 100 bind parameters per query (projectId uses 1)
    const chunks = chunkArray(uniqueIds, D1_MAX_BIND_PARAMS - 1);
    const allRows = [];
    for (const chunk of chunks) {
      const rows = await this.db
        .select({
          id: storiesTable.id,
          storyNumber: storiesTable.storyNumber,
          title: storiesTable.title,
          status: storiesTable.status,
        })
        .from(storiesTable)
        .where(
          and(
            eq(storiesTable.projectId, projectId),
            isNull(storiesTable.archivedAt),
            inArray(storiesTable.id, chunk),
          ),
        )
        .all();
      allRows.push(...rows);
    }

    return new Map(
      allRows.map((row) => {
        return [row.id, toStoryRelation(row)];
      }),
    );
  }

  /**
   * Everything one story is made of, as statements so that a read is a single
   * round trip, alone or at the end of the batch that wrote the story.
   * `storyId` may be a subquery, so that no lookup has to come first.
   */
  private storyReadStatements(projectId: string, storyId: string | SQL) {
    const related = sql`(select ${storyBlockersTable.blockingStoryId} from ${storyBlockersTable} where ${storyBlockersTable.blockedStoryId} = ${storyId} union select ${storyBlockersTable.blockedStoryId} from ${storyBlockersTable} where ${storyBlockersTable.blockingStoryId} = ${storyId})`;
    return [
      this.db
        .select()
        .from(storiesTable)
        .where(
          and(
            eq(storiesTable.projectId, projectId),
            eq(storiesTable.id, storyId),
          ),
        ),
      this.db
        .select({
          storyId: storyOwnersTable.storyId,
          userId: storyOwnersTable.userId,
        })
        .from(storyOwnersTable)
        .where(eq(storyOwnersTable.storyId, storyId))
        .orderBy(asc(storyOwnersTable.userId)),
      this.db
        .select({
          storyId: storyLabelsTable.storyId,
          labelId: projectLabelsTable.id,
          name: projectLabelsTable.name,
        })
        .from(storyLabelsTable)
        .innerJoin(
          projectLabelsTable,
          eq(projectLabelsTable.id, storyLabelsTable.labelId),
        )
        .where(eq(storyLabelsTable.storyId, storyId))
        .orderBy(asc(projectLabelsTable.name)),
      this.db
        .select({
          storyId: storyReviewUrlsTable.storyId,
          type: storyReviewUrlsTable.type,
          url: storyReviewUrlsTable.url,
        })
        .from(storyReviewUrlsTable)
        .where(eq(storyReviewUrlsTable.storyId, storyId))
        .orderBy(sql`rowid`),
      this.db
        .select()
        .from(storyBlockersTable)
        .where(
          or(
            eq(storyBlockersTable.blockingStoryId, storyId),
            eq(storyBlockersTable.blockedStoryId, storyId),
          ),
        ),
      this.db
        .select({
          id: storiesTable.id,
          storyNumber: storiesTable.storyNumber,
          title: storiesTable.title,
          status: storiesTable.status,
        })
        .from(storiesTable)
        .where(
          and(
            eq(storiesTable.projectId, projectId),
            isNull(storiesTable.archivedAt),
            or(
              eq(storiesTable.id, storyId),
              sql`${storiesTable.id} in ${related}`,
            ),
          ),
        ),
      this.db
        .select({ storyId: storyDecisionsTable.storyId })
        .from(storyDecisionsTable)
        .where(
          and(
            eq(storyDecisionsTable.storyId, storyId),
            eq(storyDecisionsTable.status, "open"),
          ),
        )
        .limit(1),
    ] as const;
  }

  /** Builds the story from the results of `storyReadStatements`. */
  private toStoryWithRelations(results: readonly unknown[]): Story | null {
    const [rows, owners, labels, reviewUrls, blockers, related, awaiting] =
      results as [
        StoryRow[],
        { storyId: string; userId: string }[],
        { storyId: string; labelId: string; name: string }[],
        { storyId: string; type: string; url: string }[],
        StoryBlockerRow[],
        Parameters<typeof toStoryRelation>[0][],
        { storyId: string }[],
      ];
    const row = rows[0];
    if (!row) {
      return null;
    }

    const story = toStory(
      row,
      new Map([[row.id, owners.map((owner) => owner.userId)]]),
      new Map([
        [
          row.id,
          labels.map((label) => ({ id: label.labelId, name: label.name })),
        ],
      ]),
      new Map([
        [
          row.id,
          reviewUrls.map((entry) => ({
            type: entry.type as StoryReviewUrlType,
            url: entry.url,
          })),
        ],
      ]),
    );
    const relationByStoryId = new Map(
      related.map((relation) => [relation.id, toStoryRelation(relation)]),
    );
    relationByStoryId.set(row.id, toStoryRelation(story));
    if (awaiting.length > 0) story.isAwaitingDecision = true;

    return this.attachStoryRelations([story], blockers, relationByStoryId)[0];
  }

  private async findByIdWithRelations(
    projectId: string,
    storyId: string | SQL,
  ): Promise<Story | null> {
    return this.toStoryWithRelations(
      await this.db.batch(this.storyReadStatements(projectId, storyId)),
    );
  }

  private async assertOwnerIdsAreProjectMembers(
    projectId: string,
    ownerIds: string[],
  ): Promise<Result<void, StoryRepositoryError>> {
    if (ownerIds.length === 0) {
      return ok(undefined);
    }

    const members = await this.db
      .select({ userId: projectMembersTable.userId })
      .from(projectMembersTable)
      .where(
        and(
          eq(projectMembersTable.projectId, projectId),
          inArray(projectMembersTable.userId, ownerIds),
        ),
      )
      .all();

    const memberIds = new Set(
      members.map((member) => {
        return member.userId;
      }),
    );

    const hasUnknownOwner = ownerIds.some((ownerId) => {
      return !memberIds.has(ownerId);
    });

    if (hasUnknownOwner) {
      return err(STORY_OWNER_NOT_PROJECT_MEMBER_ERROR);
    }

    return ok(undefined);
  }

  // 既存 owner は脱退済みでも保持し、新規 owner だけを project member に限る。
  // owner ID は JSON 配列 1 つの bind にまとめ、D1 の bind 数上限に人数が影響しないようにする。
  private buildOwnerReplacementStatements(
    projectId: string,
    storyId: string,
    current: StoryGuardState,
    ownerIds: string[],
  ) {
    const wantedOwnerIds = sql`select value from json_each(${JSON.stringify([...new Set(ownerIds)])})`;
    const storyUnchanged = storyUnchangedGuard(storyId, current);
    const everyOwnerIsCurrentOrMember = sql`not exists (select 1 from (${wantedOwnerIds}) as wanted where wanted.value not in (select ${storyOwnersTable.userId} from ${storyOwnersTable} where ${storyOwnersTable.storyId} = ${storyId}) and wanted.value not in (select ${projectMembersTable.userId} from ${projectMembersTable} where ${projectMembersTable.projectId} = ${projectId}))`;
    const guard = sql`${storyUnchanged} and ${everyOwnerIsCurrentOrMember}`;

    const removeStatement = this.db
      .delete(storyOwnersTable)
      .where(
        and(
          eq(storyOwnersTable.storyId, storyId),
          sql`${storyOwnersTable.userId} not in (${wantedOwnerIds})`,
          guard,
        ),
      );
    if (ownerIds.length === 0) {
      return [removeStatement];
    }
    const addStatement = this.db.insert(storyOwnersTable).select(
      this.db
        .select({
          storyId: sql<string>`${storyId}`.as("story_id"),
          userId: projectMembersTable.userId,
          createdAt: sql<string>`CURRENT_TIMESTAMP`.as("created_at"),
          updatedAt: sql<string>`CURRENT_TIMESTAMP`.as("updated_at"),
        })
        .from(projectMembersTable)
        .where(
          and(
            eq(projectMembersTable.projectId, projectId),
            sql`${projectMembersTable.userId} in (${wantedOwnerIds})`,
            sql`not exists (select 1 from ${storyOwnersTable} where ${storyOwnersTable.storyId} = ${storyId} and ${storyOwnersTable.userId} = ${projectMembersTable.userId})`,
            guard,
          ),
        ),
    );
    return [removeStatement, addStatement];
  }

  private async assertRequesterIsProjectMember(
    projectId: string,
    requesterId: string | null,
  ): Promise<Result<void, StoryRepositoryError>> {
    if (!requesterId) {
      return ok(undefined);
    }

    const requester = await this.db
      .select({ userId: projectMembersTable.userId })
      .from(projectMembersTable)
      .where(
        and(
          eq(projectMembersTable.projectId, projectId),
          eq(projectMembersTable.userId, requesterId),
        ),
      )
      .get();

    if (!requester) {
      return err(STORY_REQUESTER_NOT_PROJECT_MEMBER_ERROR);
    }

    return ok(undefined);
  }

  /** Names why a placement batch was rolled back, or rethrows when the anchor was fine. */
  private async placementAnchorError(
    projectId: string,
    placement: StoryPlacementTarget,
    cause: unknown,
  ): Promise<StoryRepositoryError> {
    if (placement.position === "top" || placement.position === "end") {
      throw cause;
    }
    const anchor = await this.db
      .select({
        archivedAt: storiesTable.archivedAt,
        isIcebox: storiesTable.isIcebox,
      })
      .from(storiesTable)
      .where(
        and(
          eq(storiesTable.projectId, projectId),
          eq(storiesTable.id, placement.anchorId),
        ),
      )
      .get();
    if (!anchor) return STORY_PLACEMENT_ANCHOR_NOT_FOUND_ERROR;
    if (anchor.archivedAt !== null) return STORY_ARCHIVED_ERROR;
    if (anchor.isIcebox === 1)
      return STORY_PLACEMENT_ANCHOR_NOT_IN_BACKLOG_ERROR;
    throw cause;
  }

  async findAcceptancePolicy(
    projectId: string,
  ): Promise<Result<AcceptancePolicy, StoryRepositoryError>> {
    const row = await this.db
      .select({ acceptancePolicy: projectsTable.acceptancePolicy })
      .from(projectsTable)
      .where(eq(projectsTable.id, projectId))
      .get();
    // An unknown value keeps the stricter rule.
    return ok(
      row && row.acceptancePolicy !== "anyone" ? "humans_only" : "anyone",
    );
  }

  async create(
    input: CreateStoryInput,
  ): Promise<Result<Story, StoryRepositoryError>> {
    const labelValidation = await this.validateLabelInput(input.projectId, {
      labelIds: input.labelIds,
    });
    if (labelValidation.isErr()) {
      return err(labelValidation.error);
    }

    const ownerValidation = await this.assertOwnerIdsAreProjectMembers(
      input.projectId,
      input.ownerIds,
    );
    if (ownerValidation.isErr()) {
      return err(ownerValidation.error);
    }

    const requesterValidation = await this.assertRequesterIsProjectMember(
      input.projectId,
      input.requesterId,
    );
    if (requesterValidation.isErr()) {
      return err(requesterValidation.error);
    }

    const storyId = ulid();
    const reviewUrls = input.reviewUrls ?? [];
    if (await this.exceedsReviewUrlLimit(storyId, reviewUrls, [])) {
      return err(STORY_REVIEW_URL_LIMIT_ERROR);
    }
    // Written in the batch that inserts the story.
    const reviewUrlStatements = this.buildReviewUrlStatements(
      storyId,
      reviewUrls,
      [],
      input.reviewUrlCreatedBy ?? null,
    );
    const placement = input.isIcebox ? undefined : input.placement;

    // The number and position are read by the writes themselves, in one batch
    // with the shift, so that concurrent creations cannot take the same ones.
    const nextStoryNumber = sql<number>`(select coalesce(max(s.story_number), 0) + 1 from ${storiesTable} as s where s.project_id = ${input.projectId})`;
    let nextPosition: number | SQL;
    let shiftStories: SQL | undefined;
    if (placement) {
      nextPosition = placementPositionSql(
        input.projectId,
        storyId,
        placement,
        NOT_IN_BACKLOG_POSITION,
      );
    } else if (isBacklogStoryInput(input)) {
      shiftStories = eq(storiesTable.projectId, input.projectId);
      nextPosition = 1;
    } else if (isIceboxStoryInput(input)) {
      shiftStories = and(
        eq(storiesTable.projectId, input.projectId),
        eq(storiesTable.isIcebox, 1),
      );
      nextPosition = 1;
    } else {
      nextPosition = sql`(select coalesce(max(p.position), 0) + 1 from ${storiesTable} as p where p.project_id = ${input.projectId})`;
    }

    const insertStory = this.db.insert(storiesTable).values({
      id: storyId,
      storyNumber: nextStoryNumber,
      projectId: input.projectId,
      title: input.title,
      description: input.description,
      type: input.type,
      status: input.status,
      storyPoint: input.storyPoint,
      requesterId: input.requesterId,
      releaseDate: input.releaseDate ?? null,
      isIcebox: input.isIcebox ? 1 : 0,
      position: nextPosition,
      completedAt: input.status === "Accepted" ? sql`CURRENT_TIMESTAMP` : null,
    });
    if (placement) {
      try {
        await this.db.batch([
          insertStory,
          ...placementShiftStatements(
            this.db,
            input.projectId,
            storyId,
            NOT_IN_BACKLOG_POSITION,
            sql`1 = 1`,
          ),
          ...reviewUrlStatements,
        ] as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
      } catch (cause) {
        return err(
          await this.placementAnchorError(input.projectId, placement, cause),
        );
      }
    } else if (shiftStories) {
      await this.db.batch([
        this.db
          .update(storiesTable)
          .set({
            position: sql`${storiesTable.position} + 1`,
            updatedAt: sql`CURRENT_TIMESTAMP`,
          })
          .where(shiftStories),
        insertStory,
        ...reviewUrlStatements,
      ]);
    } else {
      await this.db.batch([insertStory, ...reviewUrlStatements]);
    }
    const inserted = { id: storyId };

    const labelStatements = this.buildLabelStatements(
      input.projectId,
      inserted.id,
      { labelIds: input.labelIds },
    );
    if (labelStatements.length > 0) {
      await this.db.batch(
        labelStatements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
      );
    }

    if (input.ownerIds.length > 0) {
      await this.db.insert(storyOwnersTable).values(
        input.ownerIds.map((ownerId) => {
          return {
            storyId: inserted.id,
            userId: ownerId,
          };
        }),
      );
    }

    const created = await this.findByIdWithRelations(
      input.projectId,
      inserted.id,
    );

    if (!created) {
      return err(STORY_REPOSITORY_ERROR);
    }

    return ok(created);
  }

  async findById(
    projectId: string,
    id: string,
  ): Promise<Result<Story | null, StoryRepositoryError>> {
    const story = await this.findByIdWithRelations(projectId, id);
    if (!story) {
      return ok(null);
    }

    return ok(story);
  }

  /** For callers that only need to name the story, without reading it. */
  async findIdByStoryNumber(
    projectId: string,
    storyNumber: number,
  ): Promise<string | null> {
    const row = await this.db
      .select({ id: storiesTable.id })
      .from(storiesTable)
      .where(
        and(
          eq(storiesTable.projectId, projectId),
          eq(storiesTable.storyNumber, storyNumber),
        ),
      )
      .get();
    return row?.id ?? null;
  }

  async findByStoryNumber(
    projectId: string,
    storyNumber: number,
  ): Promise<Result<Story | null, StoryRepositoryError>> {
    const storyId = sql`(select ${storiesTable.id} from ${storiesTable} where ${storiesTable.projectId} = ${projectId} and ${storiesTable.storyNumber} = ${storyNumber})`;
    return ok(await this.findByIdWithRelations(projectId, storyId));
  }

  async update(
    input: UpdateStoryInput,
  ): Promise<Result<Story | null, StoryRepositoryError>> {
    const today = todayIso();
    const [[current], currentIterations] = await this.db.batch([
      this.db
        .select()
        .from(storiesTable)
        .where(
          and(
            eq(storiesTable.projectId, input.projectId),
            eq(storiesTable.id, input.id),
          ),
        ),
      this.db
        .select({ id: iterationsTable.id })
        .from(iterationsTable)
        .where(
          and(
            eq(iterationsTable.projectId, input.projectId),
            sql`${iterationsTable.startDate} <= ${today}`,
            sql`${iterationsTable.endDate} > ${today}`,
          ),
        )
        .orderBy(desc(iterationsTable.startDate)),
    ]);

    if (!current) {
      return ok(null);
    }

    if (current.archivedAt !== null) {
      return err(STORY_ARCHIVED_ERROR);
    }

    const labelValidation = await this.validateLabelInput(
      input.projectId,
      input,
    );
    if (labelValidation.isErr()) {
      return err(labelValidation.error);
    }

    const currentOwnerIdSet = new Set(
      input.ownerIds === undefined
        ? []
        : ((await this.listOwnerIdsByStoryIds([input.id])).get(input.id) ?? []),
    );
    if (input.ownerIds !== undefined) {
      // 脱退済みメンバーが owner に残る状態は正常。検証するのは新規に追加される owner のみ。
      const ownerValidation = await this.assertOwnerIdsAreProjectMembers(
        input.projectId,
        input.ownerIds.filter((ownerId) => {
          return !currentOwnerIdSet.has(ownerId);
        }),
      );
      if (ownerValidation.isErr()) {
        return err(ownerValidation.error);
      }
    }

    if (input.requesterId !== undefined) {
      const requesterValidation = await this.assertRequesterIsProjectMember(
        input.projectId,
        input.requesterId,
      );
      if (requesterValidation.isErr()) {
        return err(requesterValidation.error);
      }
    }

    if (
      (input.expectedStatus !== undefined &&
        input.expectedStatus !== current.status) ||
      (input.expectedStatusRevision !== undefined &&
        input.expectedStatusRevision !== current.statusRevision)
    ) {
      return err(STORY_STATUS_CHANGED_CONCURRENTLY_ERROR);
    }

    const addReviewUrls = input.addReviewUrls ?? [];
    const removeReviewUrls = input.removeReviewUrls ?? [];
    if (
      await this.exceedsReviewUrlLimit(
        input.id,
        addReviewUrls,
        removeReviewUrls,
      )
    ) {
      return err(STORY_REVIEW_URL_LIMIT_ERROR);
    }

    const shouldUpdateStatusTimestamp =
      input.status !== undefined && input.status !== current.status;
    const nextStatus = (input.status ?? current.status) as StoryStatus;
    // Re-resolve against the row just read so a concurrent writer cannot make
    // the use case's earlier snapshot produce an invalid Icebox/status pair.
    const resolvedIsIcebox = resolveStoryIsIcebox({
      requested: input.isIcebox,
      current: {
        isIcebox: current.isIcebox === 1,
        iterationId: current.iterationId,
      },
      nextStatus,
    });
    if (resolvedIsIcebox.isErr()) {
      return err(INVALID_STORY_IS_ICEBOX_ERROR);
    }
    const nextIsIcebox = resolvedIsIcebox.value ?? current.isIcebox === 1;

    const prevStatus = current.status as StoryStatus;
    const setCompletedAtNow =
      input.status !== undefined &&
      nextStatus === "Accepted" &&
      prevStatus !== "Accepted";
    const clearCompletedAt =
      input.status !== undefined &&
      nextStatus !== "Accepted" &&
      prevStatus === "Accepted";

    let autoAssignedIterationId: string | null = null;
    if (
      current.iterationId === null &&
      !nextIsIcebox &&
      (CURRENT_PANEL_STATUSES.has(nextStatus) ||
        requiresIterationForStatusChange(prevStatus, nextStatus))
    ) {
      autoAssignedIterationId = currentIterations[0]?.id ?? null;
    }
    let shouldClearIterationId = false;
    if (
      input.status !== undefined &&
      BACKLOG_PANEL_STATUSES.has(nextStatus) &&
      current.iterationId !== null
    ) {
      shouldClearIterationId = !currentIterations.some(
        (iteration) => iteration.id === current.iterationId,
      );
    }

    const placement = nextIsIcebox ? undefined : input.placement;
    // Read inside each statement of the batch, so an owner turning the setting
    // on after the use case looked at it still stops the write.
    const acceptanceOpen = input.requireOpenAcceptance
      ? sql`exists (select 1 from ${projectsTable} where ${projectsTable.id} = ${input.projectId} and ${projectsTable.acceptancePolicy} = 'anyone')`
      : sql`1 = 1`;
    // Every statement of the write checks both, so a refusal leaves nothing.
    const writeAllowed = sql`${acceptanceOpen} and ${this.reviewUrlLimitGuard(input.id, addReviewUrls, removeReviewUrls)}`;
    // A placement is computed from the position read above, so a concurrent
    // reorder of this story must fail the write instead of corrupting the order.
    const guardState: StoryGuardState = {
      status: current.status,
      isIcebox: current.isIcebox,
      iterationId: current.iterationId,
      ...(placement ? { position: current.position } : {}),
      ...(input.expectedStatusRevision !== undefined
        ? { statusRevision: input.expectedStatusRevision }
        : {}),
      acceptance: writeAllowed,
    };
    const ownerStatements =
      input.ownerIds === undefined
        ? []
        : this.buildOwnerReplacementStatements(
            input.projectId,
            input.id,
            guardState,
            input.ownerIds,
          );
    const ownerIdsAreAllCurrentOwners =
      input.ownerIds === undefined || input.ownerIds.length === 0
        ? sql`1 = 1`
        : sql`not exists (select 1 from json_each(${JSON.stringify([...new Set(input.ownerIds)])}) as wanted where wanted.value not in (select ${storyOwnersTable.userId} from ${storyOwnersTable} where ${storyOwnersTable.storyId} = ${input.id}))`;
    const shouldMoveToTop =
      placement === undefined &&
      input.moveToTop === true &&
      current.isIcebox === 1 &&
      !nextIsIcebox;
    const updateQuery = this.db
      .update(storiesTable)
      .set({
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.storyPoint !== undefined
          ? { storyPoint: input.storyPoint }
          : {}),
        ...(input.requesterId !== undefined
          ? { requesterId: input.requesterId }
          : {}),
        ...(input.releaseDate !== undefined
          ? { releaseDate: input.releaseDate }
          : {}),
        ...(resolvedIsIcebox.value !== undefined
          ? { isIcebox: resolvedIsIcebox.value ? 1 : 0 }
          : {}),
        ...(shouldMoveToTop ? { position: 1 } : {}),
        ...(placement
          ? {
              position: placementPositionSql(
                input.projectId,
                input.id,
                placement,
                current.isIcebox === 1
                  ? NOT_IN_BACKLOG_POSITION
                  : current.position,
              ),
            }
          : {}),
        ...(autoAssignedIterationId !== null
          ? { iterationId: autoAssignedIterationId }
          : {}),
        ...(shouldClearIterationId ? { iterationId: null } : {}),
        ...(shouldUpdateStatusTimestamp
          ? { statusChangedAt: sql`CURRENT_TIMESTAMP` }
          : {}),
        ...(setCompletedAtNow ? { completedAt: sql`CURRENT_TIMESTAMP` } : {}),
        ...(clearCompletedAt ? { completedAt: null } : {}),
        updatedAt: sql`CURRENT_TIMESTAMP`,
      })
      .where(
        and(
          eq(storiesTable.projectId, input.projectId),
          eq(storiesTable.id, input.id),
          isNull(storiesTable.archivedAt),
          // Optimistic guard on the columns the Icebox invariant depends on.
          eq(storiesTable.status, current.status),
          ...(input.expectedStatusRevision !== undefined
            ? [eq(storiesTable.statusRevision, input.expectedStatusRevision)]
            : []),
          eq(storiesTable.isIcebox, current.isIcebox),
          current.iterationId === null
            ? isNull(storiesTable.iterationId)
            : eq(storiesTable.iterationId, current.iterationId),
          ...(placement ? [eq(storiesTable.position, current.position)] : []),
          // Owners are replaced before this statement in the same batch; the
          // story only updates when that replacement took effect.
          ownerIdsAreAllCurrentOwners,
          writeAllowed,
        ),
      )
      .returning({ id: storiesTable.id });

    // Owner replacement, the position shift and the story update must commit
    // together, and each step only applies while the optimistic guard on the
    // target still holds.
    const shiftStatement = shouldMoveToTop
      ? [
          this.db
            .update(storiesTable)
            .set({
              position: sql`${storiesTable.position} + 1`,
              updatedAt: sql`CURRENT_TIMESTAMP`,
            })
            .where(
              and(
                eq(storiesTable.projectId, input.projectId),
                ne(storiesTable.id, input.id),
                sql`exists (select 1 from ${storiesTable} as target where target.id = ${input.id} and target.status = ${current.status} and target.is_icebox = ${current.isIcebox} and target.archived_at is null)`,
                ...(input.expectedStatusRevision !== undefined
                  ? [
                      sql`exists (select 1 from ${storiesTable} as target where target.id = ${input.id} and target.status_revision = ${input.expectedStatusRevision})`,
                    ]
                  : []),
                ownerIdsAreAllCurrentOwners,
                writeAllowed,
              ),
            ),
        ]
      : [];
    const labelStatements = this.buildLabelStatements(
      input.projectId,
      input.id,
      input,
      sql`${storyUnchangedGuard(input.id, guardState)} and ${ownerIdsAreAllCurrentOwners}`,
    );
    const reviewUrlStatements = this.buildReviewUrlStatements(
      input.id,
      addReviewUrls,
      removeReviewUrls,
      input.reviewUrlCreatedBy ?? null,
      sql`${storyUnchangedGuard(input.id, guardState)} and ${ownerIdsAreAllCurrentOwners}`,
    );
    // Read in the same transaction as the change, so that the history names
    // only what this write added and removed.
    const readReviewUrls = () =>
      this.db
        .select({ url: storyReviewUrlsTable.url })
        .from(storyReviewUrlsTable)
        .where(eq(storyReviewUrlsTable.storyId, input.id));
    const preStatements: BatchItem<"sqlite">[] = [
      ...ownerStatements,
      ...shiftStatement,
      ...labelStatements,
      ...(reviewUrlStatements.length > 0
        ? [readReviewUrls(), ...reviewUrlStatements, readReviewUrls()]
        : []),
    ];
    const reviewUrlsBeforeIndex =
      ownerStatements.length + shiftStatement.length + labelStatements.length;
    // The placed story's history row doubles as the marker that the update
    // applied; the shifts below read the position it wrote and only run then.
    const placementMarkerId = ulid();
    const placementApplied = sql`exists (select 1 from ${storyPriorityHistoryTable} where ${storyPriorityHistoryTable.id} = ${placementMarkerId})`;
    const placedPosition = sql`(select position from ${storiesTable} where id = ${input.id})`;
    const postStatements: BatchItem<"sqlite">[] = placement
      ? [
          this.db
            .insert(storyPriorityHistoryTable)
            .select(
              sql`select ${placementMarkerId}, ${input.id}, ${current.position}, ${placedPosition}, CURRENT_TIMESTAMP where (select changes()) > 0 and (${current.isIcebox} = 1 or ${current.position} != ${placedPosition})`,
            ),
          ...placementShiftStatements(
            this.db,
            input.projectId,
            input.id,
            current.isIcebox === 1 ? NOT_IN_BACKLOG_POSITION : current.position,
            placementApplied,
          ),
        ]
      : [];
    // The story is read back in the same transaction as the write.
    const batchStatements: BatchItem<"sqlite">[] = [
      ...preStatements,
      updateQuery,
      ...postStatements,
      ...this.storyReadStatements(input.projectId, input.id),
    ];
    let results: unknown[];
    try {
      results = await this.db.batch(
        batchStatements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
      );
    } catch (cause) {
      if (!placement) throw cause;
      return err(
        await this.placementAnchorError(input.projectId, placement, cause),
      );
    }
    const updatedRows = results[preStatements.length] as { id: string }[];
    if (reviewUrlStatements.length > 0 && updatedRows.length > 0) {
      const urlsAt = (index: number) =>
        (results[index] as { url: string }[]).map((row) => row.url);
      input.onReviewUrlsWritten?.({
        before: urlsAt(reviewUrlsBeforeIndex),
        after: urlsAt(preStatements.length - 1),
      });
    }

    if (updatedRows.length === 0) {
      if (input.requireOpenAcceptance) {
        const policy = await this.findAcceptancePolicy(input.projectId);
        if (policy.isOk() && policy.value === "humans_only") {
          return err(ACCEPTANCE_REQUIRES_HUMAN_ERROR);
        }
      }
      if (input.ownerIds !== undefined) {
        const ownerRecheck = await this.assertOwnerIdsAreProjectMembers(
          input.projectId,
          input.ownerIds.filter((ownerId) => {
            return !currentOwnerIdSet.has(ownerId);
          }),
        );
        if (ownerRecheck.isErr()) return err(ownerRecheck.error);
      }
      const latest = await this.db
        .select({ archivedAt: storiesTable.archivedAt })
        .from(storiesTable)
        .where(
          and(
            eq(storiesTable.projectId, input.projectId),
            eq(storiesTable.id, input.id),
          ),
        )
        .get();
      if (latest?.archivedAt) return err(STORY_ARCHIVED_ERROR);
      if (
        await this.exceedsReviewUrlLimit(
          input.id,
          addReviewUrls,
          removeReviewUrls,
        )
      ) {
        return err(STORY_REVIEW_URL_LIMIT_ERROR);
      }
      return err(
        input.expectedStatus !== undefined
          ? STORY_STATUS_CHANGED_CONCURRENTLY_ERROR
          : STORY_REPOSITORY_ERROR,
      );
    }

    const updated = this.toStoryWithRelations(
      results.slice(preStatements.length + 1 + postStatements.length),
    );

    if (!updated) {
      return err(STORY_REPOSITORY_ERROR);
    }

    return ok(updated);
  }

  async delete(
    projectId: string,
    id: string,
  ): Promise<Result<boolean, StoryRepositoryError>> {
    const existing = await this.db
      .select({
        id: storiesTable.id,
        position: storiesTable.position,
        projectId: storiesTable.projectId,
      })
      .from(storiesTable)
      .where(
        and(eq(storiesTable.projectId, projectId), eq(storiesTable.id, id)),
      )
      .get();

    if (!existing) {
      return ok(false);
    }

    await this.db
      .delete(storiesTable)
      .where(
        and(eq(storiesTable.projectId, projectId), eq(storiesTable.id, id)),
      );

    await this.db
      .update(storiesTable)
      .set({ position: sql`${storiesTable.position} - 1` })
      .where(
        and(
          eq(storiesTable.projectId, existing.projectId),
          sql`${storiesTable.position} > ${existing.position}`,
        ),
      );

    return ok(true);
  }

  async list(
    input: ListStoriesInput,
  ): Promise<Result<Story[], StoryRepositoryError>> {
    const filters = buildListFilters(input);

    const sortedQuery = this.db
      .select()
      .from(storiesTable)
      .where(and(...filters))
      .orderBy(...listOrder(input.order));

    const pagedQuery =
      input.limit !== undefined
        ? sortedQuery.limit(input.limit).offset(input.offset ?? 0)
        : sortedQuery;

    const stories = await pagedQuery.all();

    if (input.detailLevel === "summary") {
      const summaryIds = stories.map((story) => story.id);
      const ownerIdsByStoryId = await this.listOwnerIdsByStoryIds(summaryIds);
      const labelsByStoryId = await this.listLabelsByStoryIds(summaryIds);
      const reviewUrlsByStoryId =
        await this.listReviewUrlsByStoryIds(summaryIds);
      return ok(
        await this.enrichSummaryBlockFlags(
          stories.map((row) => {
            return toStorySummary(
              row,
              ownerIdsByStoryId,
              labelsByStoryId,
              reviewUrlsByStoryId,
            );
          }),
        ),
      );
    }

    return ok(await this.listWithRelations(stories));
  }

  async summarize(
    input: ListStoriesInput,
  ): Promise<Result<ListStoriesSummary, StoryRepositoryError>> {
    const filters = buildListFilters(input);
    const whereCondition = and(...filters);
    const [summaryRow] = await this.db
      .select({
        total: sql<number>`count(${storiesTable.id})`,
        totalPoints: sql<number>`coalesce(sum(${storiesTable.storyPoint}), 0)`,
      })
      .from(storiesTable)
      .where(whereCondition)
      .all();
    const pointsByIterationRows = await this.db
      .select({
        iterationId: storiesTable.iterationId,
        totalPoints: sql<number>`coalesce(sum(${storiesTable.storyPoint}), 0)`,
      })
      .from(storiesTable)
      .where(whereCondition)
      .groupBy(storiesTable.iterationId)
      .all();
    const pointsByIterationId: Record<string, number> = {};
    for (const row of pointsByIterationRows) {
      if (!row.iterationId) continue;
      pointsByIterationId[row.iterationId] = row.totalPoints;
    }

    return ok({
      total: summaryRow?.total ?? 0,
      totalPoints: summaryRow?.totalPoints ?? 0,
      pointsByIterationId,
    });
  }

  async reassignStoriesAcrossIterations(
    input: ReassignStoriesAcrossIterationsInput,
  ): Promise<Result<number, StoryRepositoryError>> {
    if (input.statuses.length === 0) {
      return ok(0);
    }

    const updated = await this.db
      .update(storiesTable)
      .set({
        iterationId: input.toIterationId,
        isIcebox: 0,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      })
      .where(
        and(
          eq(storiesTable.projectId, input.projectId),
          eq(storiesTable.iterationId, input.fromIterationId),
          isNull(storiesTable.archivedAt),
          inArray(storiesTable.status, input.statuses),
        ),
      )
      .returning({ id: storiesTable.id });

    return ok(updated.length);
  }

  async placeNextTo({
    projectId,
    storyId,
    anchorStoryId,
    position,
  }: PlaceStoryNextToInput): Promise<
    Result<StoryPosition[], StoryRepositoryError>
  > {
    const comparison = sql.raw(position === "before" ? ">=" : ">");
    const [first, second] =
      position === "before"
        ? [sql.raw("moved"), sql.raw("anchor")]
        : [sql.raw("anchor"), sql.raw("moved")];
    const alreadyPlaced = sql`${first}.position < ${second}.position
      and not exists (
        select 1 from ${storiesTable} as b
        where b.project_id = anchor.project_id and b.is_icebox = anchor.is_icebox
          and b.archived_at is null
          and (b.position, b.id) > (${first}.position, ${first}.id)
          and (b.position, b.id) < (${second}.position, ${second}.id)
      )`;
    // Making room by two leaves a free position even among tied stories.
    const changes = sql`
      select s.id as id, s.position as from_position,
        case when s.id = moved.id then anchor.position + 1 else s.position + 2 end as to_position
      from ${storiesTable} as anchor
      join ${storiesTable} as moved
        on moved.id = ${storyId} and moved.project_id = anchor.project_id
        and moved.is_icebox = anchor.is_icebox and moved.archived_at is null
      join ${storiesTable} as s
        on s.project_id = anchor.project_id and s.is_icebox = anchor.is_icebox
        and s.archived_at is null
        and (s.id = moved.id or (s.position, s.id) ${comparison} (anchor.position, anchor.id))
      where anchor.id = ${anchorStoryId} and anchor.project_id = ${projectId}
        and anchor.archived_at is null and not (${alreadyPlaced})`;
    const [, , positions] = await this.db.batch([
      this.db
        .insert(storyPriorityHistoryTable)
        .select(
          sql`select lower(hex(randomblob(16))), c.id, c.from_position, c.to_position, CURRENT_TIMESTAMP from (${changes}) as c`,
        ),
      this.db
        .update(storiesTable)
        .set({
          position: sql`c.to_position`,
          updatedAt: sql`CURRENT_TIMESTAMP`,
        })
        .from(sql`(${changes}) as c`)
        .where(sql`${storiesTable.id} = c.id`),
      this.db
        .select({ id: storiesTable.id, position: storiesTable.position })
        .from(storiesTable)
        .where(
          and(
            eq(storiesTable.projectId, projectId),
            isNull(storiesTable.archivedAt),
            sql`${storiesTable.isIcebox} = (select a.is_icebox from ${storiesTable} as a where a.id = ${anchorStoryId} and a.project_id = ${projectId} and a.archived_at is null)`,
          ),
        ),
    ]);
    const listed = new Set(positions.map((story) => story.id));
    return listed.has(storyId) && listed.has(anchorStoryId)
      ? ok(positions)
      : err(STORY_PLACEMENT_ANCHOR_NOT_FOUND_ERROR);
  }

  async reorder(
    input: ReorderStoriesInput,
  ): Promise<Result<Story[] | null, StoryRepositoryError>> {
    const active = and(
      eq(storiesTable.projectId, input.projectId),
      isNull(storiesTable.archivedAt),
    );

    // The new positions depend on every active story, so a write computed from
    // a stale read is discarded and computed again.
    for (let attempt = 0; attempt < REORDER_ATTEMPTS; attempt += 1) {
      const stories = await this.db
        .select({ id: storiesTable.id, position: storiesTable.position })
        .from(storiesTable)
        .where(active)
        .orderBy(asc(storiesTable.position), asc(storiesTable.id))
        .all();

      const moves = planReorder(stories, input.orderedIds);
      if (!moves) return ok(null);
      if (
        moves.length === 0 ||
        (await this.applyReorder(input, stories, moves))
      )
        break;

      const archived = await this.db
        .select({ id: storiesTable.id })
        .from(storiesTable)
        .where(
          and(
            eq(storiesTable.projectId, input.projectId),
            isNotNull(storiesTable.archivedAt),
            sql`${storiesTable.id} in (select value from json_each(${JSON.stringify(input.orderedIds)}))`,
          ),
        )
        .limit(1)
        .get();
      if (archived) return err(STORY_ARCHIVED_ERROR);
      if (attempt === REORDER_ATTEMPTS - 1) return err(STORY_REPOSITORY_ERROR);
    }

    const reordered = await this.db
      .select()
      .from(storiesTable)
      .where(active)
      .orderBy(asc(storiesTable.position), asc(storiesTable.id))
      .all();

    return ok(await this.listWithRelations(reordered));
  }

  /** Returns false, writing nothing, when `snapshot` is no longer current. */
  private async applyReorder(
    input: ReorderStoriesInput,
    snapshot: StoryPosition[],
    moves: ReorderMove[],
  ): Promise<boolean> {
    const rows = moves.map((move) => ({ ...move, historyId: ulid() }));
    // One JSON parameter each keeps large projects under the bind limit of D1.
    const rowsJson = JSON.stringify(rows);
    const snapshotJson = JSON.stringify(
      Object.fromEntries(snapshot.map((story) => [story.id, story.position])),
    );
    const unchanged = sql`(select count(*) from ${storiesTable} as c where c.project_id = ${input.projectId} and c.archived_at is null) = ${snapshot.length} and not exists (select 1 from json_each(${snapshotJson}) as e where not exists (select 1 from ${storiesTable} as s where s.id = e.key and s.project_id = ${input.projectId} and s.archived_at is null and s.position = e.value))`;

    // The history is written first because the update changes what `unchanged`
    // reads; its first row then marks that the guard held.
    const [inserted] = await this.db.batch([
      this.db
        .insert(storyPriorityHistoryTable)
        .select(
          sql`select json_extract(m.value, '$.historyId'), json_extract(m.value, '$.storyId'), json_extract(m.value, '$.fromPosition'), json_extract(m.value, '$.toPosition'), CURRENT_TIMESTAMP from json_each(${rowsJson}) as m where ${unchanged}`,
        )
        .returning({ id: storyPriorityHistoryTable.id }),
      this.db
        .update(storiesTable)
        .set({
          position: sql`json_extract(m.value, '$.toPosition')`,
          updatedAt: sql`CURRENT_TIMESTAMP`,
        })
        .from(sql`json_each(${rowsJson}) as m`)
        .where(
          sql`${storiesTable.id} = json_extract(m.value, '$.storyId') and exists (select 1 from ${storyPriorityHistoryTable} where ${storyPriorityHistoryTable.id} = ${rows[0].historyId})`,
        ),
    ]);
    return inserted.length > 0;
  }

  async listPriorityHistory(
    projectId: string,
  ): Promise<Result<StoryPriorityHistory[], StoryRepositoryError>> {
    const history = await this.db
      .select()
      .from(storyPriorityHistoryTable)
      .innerJoin(
        storiesTable,
        eq(storyPriorityHistoryTable.storyId, storiesTable.id),
      )
      .where(eq(storiesTable.projectId, projectId))
      .orderBy(
        desc(storyPriorityHistoryTable.changedAt),
        desc(storyPriorityHistoryTable.id),
      )
      .all();

    return ok(
      history.map((row) => {
        return toStoryPriorityHistory(row.story_priority_history);
      }),
    );
  }

  async addBlocker(
    blockingStoryId: string,
    blockedStoryId: string,
  ): Promise<Result<boolean, StoryRepositoryError>> {
    const inserted = await this.db
      .insert(storyBlockersTable)
      .values({
        id: ulid(),
        blockingStoryId,
        blockedStoryId,
      })
      .onConflictDoNothing()
      .returning({ id: storyBlockersTable.id });

    if (inserted.length > 1) {
      return err(STORY_REPOSITORY_ERROR);
    }

    return ok(inserted.length === 1);
  }

  async listBlockerPairs(
    projectId: string,
  ): Promise<Result<StoryBlockerPair[], StoryRepositoryError>> {
    const rows = await this.db
      .select({
        blockingStoryId: storyBlockersTable.blockingStoryId,
        blockedStoryId: storyBlockersTable.blockedStoryId,
      })
      .from(storyBlockersTable)
      .innerJoin(
        storiesTable,
        eq(storiesTable.id, storyBlockersTable.blockingStoryId),
      )
      .where(eq(storiesTable.projectId, projectId))
      .all();

    return ok(rows);
  }

  async removeBlocker(
    blockingStoryId: string,
    blockedStoryId: string,
  ): Promise<Result<boolean, StoryRepositoryError>> {
    const removed = await this.db
      .delete(storyBlockersTable)
      .where(
        and(
          eq(storyBlockersTable.blockingStoryId, blockingStoryId),
          eq(storyBlockersTable.blockedStoryId, blockedStoryId),
        ),
      )
      .returning({ id: storyBlockersTable.id });

    return ok(removed.length > 0);
  }

  async listByOwnerAcrossProjects(
    userId: string,
    projectIds: string[],
  ): Promise<Result<Story[], StoryRepositoryError>> {
    if (projectIds.length === 0) {
      return ok([]);
    }

    const stories = await this.db
      .select()
      .from(storiesTable)
      .where(
        and(
          inArray(storiesTable.projectId, projectIds),
          isNull(storiesTable.archivedAt),
          sql`exists (
            select 1
            from ${storyOwnersTable}
            where ${storyOwnersTable.storyId} = ${storiesTable.id}
              and ${storyOwnersTable.userId} = ${userId}
          )`,
        ),
      )
      .orderBy(
        asc(storiesTable.projectId),
        asc(storiesTable.position),
        asc(storiesTable.id),
      )
      .all();

    return ok(await this.listWithRelations(stories));
  }

  async listAcceptedForIterationRebuild(
    projectId: string,
  ): Promise<Result<AcceptedStoryIterationAnchor[], StoryRepositoryError>> {
    const rows = await this.db
      .select({
        id: storiesTable.id,
        completedAt: storiesTable.completedAt,
        statusChangedAt: storiesTable.statusChangedAt,
      })
      .from(storiesTable)
      .where(
        and(
          eq(storiesTable.projectId, projectId),
          eq(storiesTable.status, "Accepted"),
        ),
      )
      .all();

    return ok(
      rows.map((row) => {
        return {
          id: row.id,
          completedAt: row.completedAt ?? null,
          statusChangedAt: row.statusChangedAt,
        };
      }),
    );
  }
}

// Cloudflare D1 limit: 100 bind parameters per query
const D1_MAX_BIND_PARAMS = 100;
const D1_MAX_BIND_PARAMS_HALF = 50;

function chunkArray<T>(array: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
}
