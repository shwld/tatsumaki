import { err, ok, type Result } from "neverthrow";
import { ulid } from "ulid";
import type {
  DecisionAnswer,
  DecisionComponent,
  DecisionStatus,
  StoryDecision,
} from "../../../domain/entities/story-decision";
import type { CreateNotificationInput } from "../../../domain/repositories/notification-repository";
import type { ActorOrigin } from "../../../domain/entities/story-timeline";
import {
  STORY_DECISION_REPOSITORY_ERROR,
  type PendingDecision,
  type StoryDecisionRepository,
  type StoryDecisionRepositoryError,
} from "../../../domain/repositories/story-decision-repository";

type Row = {
  number: number;
  story_id: string;
  story_number: number;
  status: DecisionStatus;
  question: string;
  context: string;
  form_json: string;
  answer_json: string | null;
  answered_by_user_id: string | null;
  answered_by_name: string | null;
  answered_at: string | null;
  answer_revision: number;
  agent_name: string | null;
  acknowledged_at: string | null;
  created_at: string;
  updated_at: string;
};

const SELECT = `SELECT d.number, d.story_id, s.story_number, d.status, d.question, d.context,
  d.form_json, d.answer_json, d.answered_by_user_id, u.display_name AS answered_by_name,
  d.answered_at, d.answer_revision, d.agent_name, d.acknowledged_at, d.created_at, d.updated_at
  FROM story_decisions d
  JOIN stories s ON s.id = d.story_id
  LEFT JOIN users u ON u.id = d.answered_by_user_id`;

const PENDING = `SELECT d.number, d.story_id, s.story_number, d.status, d.question, d.context,
  d.form_json, d.answer_json, d.answered_by_user_id, u.display_name AS answered_by_name,
  d.answered_at, d.answer_revision, d.agent_name, d.acknowledged_at, d.created_at, d.updated_at,
  d.project_id, s.title AS story_title, s.status AS story_status,
  EXISTS (SELECT 1 FROM story_owners o WHERE o.story_id = s.id AND o.user_id = ?1) AS is_assigned_to_me
  FROM project_members me
  JOIN story_decisions d ON d.project_id = me.project_id
  JOIN stories s ON s.id = d.story_id
  LEFT JOIN users u ON u.id = d.answered_by_user_id
  WHERE me.user_id = ?1 AND s.archived_at IS NULL AND d.status IN ('open', 'answered')`;

type PendingRow = Row & {
  project_id: string;
  story_title: string;
  story_status: string;
  is_assigned_to_me: number;
};

// One activity per change; its value names the decision for the history views.
const INSERT_ACTIVITY = `INSERT INTO story_timeline_entries
  (id, project_id, story_id, entry_type, actor_user_id, actor_name, agent_name, actor_channel, api_key_name, action, field_name, new_value, created_at, updated_at)
  SELECT ?, project_id, story_id, 'activity', ?, ?, ?, ?, ?, ?, 'decision', '#' || number || ' ' || question, ?, ?
  FROM story_decisions`;

function toDecision(row: Row): StoryDecision {
  return {
    number: row.number,
    storyId: row.story_id,
    storyNumber: row.story_number,
    status: row.status,
    question: row.question,
    context: row.context,
    components: JSON.parse(row.form_json) as DecisionComponent[],
    answer:
      row.answer_json && row.answered_at
        ? {
            ...(JSON.parse(row.answer_json) as DecisionAnswer),
            answeredBy: {
              userId: row.answered_by_user_id,
              name: row.answered_by_name,
            },
            answeredAt: row.answered_at,
            revision: row.answer_revision,
          }
        : null,
    agentName: row.agent_name,
    acknowledgedAt: row.acknowledged_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class D1StoryDecisionRepository implements StoryDecisionRepository {
  constructor(
    private readonly db: D1Database,
    private readonly origin: ActorOrigin,
  ) {}

  async create(
    input: Parameters<StoryDecisionRepository["create"]>[0],
  ): Promise<Result<number | null, StoryDecisionRepositoryError>> {
    const now = new Date().toISOString();
    try {
      // The batch is one transaction, so concurrent requests cannot share a
      // number. The counter outlives deleted decisions, so none is reused.
      const count = this.db
        .prepare(
          `INSERT INTO story_decision_counters (project_id, last_number)
           SELECT project_id, 1 FROM stories WHERE id = ? AND project_id = ? AND archived_at IS NULL
           ON CONFLICT (project_id) DO UPDATE SET last_number = last_number + 1`,
        )
        .bind(input.storyId, input.projectId);
      const insert = this.db
        .prepare(
          `INSERT INTO story_decisions (id, project_id, story_id, number, question, context, form_json, requested_by_user_id, agent_name, actor_channel, created_at, updated_at)
           SELECT ?, project_id, id,
             (SELECT last_number FROM story_decision_counters WHERE project_id = ?),
             ?, ?, ?, ?, ?, ?, ?, ?
           FROM stories WHERE id = ? AND project_id = ? AND archived_at IS NULL
           RETURNING number`,
        )
        .bind(
          input.id,
          input.projectId,
          input.question,
          input.context,
          JSON.stringify(input.components),
          input.actor.userId,
          this.origin.agentName,
          this.origin.channel,
          now,
          now,
          input.storyId,
          input.projectId,
        );
      const activity = this.activity(
        "decision_requested",
        input.actor,
        now,
        "WHERE id = ?",
        input.id,
      );
      const notifications = input.notifications.map((n) =>
        this.notification(
          n,
          "SELECT 1 FROM story_decisions WHERE id = ?",
          input.id,
        ),
      );
      const [, inserted] = await this.db.batch<{ number: number }>([
        count,
        insert,
        activity,
        ...notifications,
      ]);
      return ok(inserted?.results[0]?.number ?? null);
    } catch {
      return err(STORY_DECISION_REPOSITORY_ERROR);
    }
  }

  async findByNumber(
    projectId: string,
    number: number,
  ): Promise<Result<StoryDecision | null, StoryDecisionRepositoryError>> {
    try {
      const row = await this.db
        .prepare(`${SELECT} WHERE d.project_id = ? AND d.number = ?`)
        .bind(projectId, number)
        .first<Row>();
      return ok(row ? toDecision(row) : null);
    } catch {
      return err(STORY_DECISION_REPOSITORY_ERROR);
    }
  }

  async list(
    projectId: string,
    input: { status?: DecisionStatus; after?: number; limit: number },
  ): Promise<Result<StoryDecision[], StoryDecisionRepositoryError>> {
    try {
      const rows = await this.db
        .prepare(
          `${SELECT} WHERE d.project_id = ? AND d.number > ?${input.status ? " AND d.status = ?" : ""} ORDER BY d.number LIMIT ?`,
        )
        .bind(
          projectId,
          input.after ?? 0,
          ...(input.status ? [input.status] : []),
          input.limit,
        )
        .all<Row>();
      return ok(rows.results.map(toDecision));
    } catch {
      return err(STORY_DECISION_REPOSITORY_ERROR);
    }
  }

  async listPending(input: {
    userId: string;
    projectId?: string;
    storyId?: string;
  }): Promise<Result<PendingDecision[], StoryDecisionRepositoryError>> {
    try {
      const scope =
        input.projectId && input.storyId
          ? " AND d.project_id = ?2 AND d.story_id = ?3"
          : "";
      const rows = await this.db
        .prepare(
          `${PENDING}${scope} ORDER BY datetime(d.created_at), d.project_id, d.number`,
        )
        .bind(input.userId, ...(scope ? [input.projectId, input.storyId] : []))
        .all<PendingRow>();
      return ok(
        rows.results.map((row) => ({
          ...toDecision(row),
          projectId: row.project_id,
          storyTitle: row.story_title,
          storyStatus: row.story_status,
          isAssignedToMe: row.is_assigned_to_me === 1,
        })),
      );
    } catch {
      return err(STORY_DECISION_REPOSITORY_ERROR);
    }
  }

  async answer(
    input: Parameters<StoryDecisionRepository["answer"]>[0],
  ): Promise<Result<boolean, StoryDecisionRepositoryError>> {
    const { comment, actor } = input;
    const now = comment.createdAt;
    try {
      // One transaction. Each insert runs only when the statement before it
      // changed a row.
      const update = this.db
        .prepare(
          `UPDATE story_decisions SET status = 'answered', answer_json = ?, answered_by_user_id = ?, answered_at = ?, updated_at = ?,
             answer_revision = answer_revision + 1
           WHERE project_id = ? AND number = ? AND status IN ('open', 'answered')
             AND EXISTS (SELECT 1 FROM stories s WHERE s.id = story_decisions.story_id AND s.archived_at IS NULL)`,
        )
        .bind(
          JSON.stringify(input.answer),
          actor.userId,
          now,
          now,
          input.projectId,
          input.number,
        );
      const activity = this.activity(
        "decision_answered",
        actor,
        now,
        "WHERE project_id = ? AND number = ? AND changes() = 1",
        input.projectId,
        input.number,
      );
      const insertComment = this.db
        .prepare(
          `INSERT INTO story_timeline_entries (id, project_id, story_id, entry_type, actor_user_id, actor_name, agent_name, actor_channel, api_key_name, body, created_at, updated_at)
           SELECT ?, project_id, story_id, 'comment', ?, ?, ?, ?, ?, ?, ?, ?
           FROM story_decisions WHERE project_id = ? AND number = ? AND changes() = 1`,
        )
        .bind(
          comment.id,
          actor.userId,
          actor.name,
          this.origin.agentName,
          this.origin.channel,
          this.origin.apiKeyName,
          comment.body,
          now,
          now,
          input.projectId,
          input.number,
        );
      const notifications = comment.notifications.map((n) =>
        this.notification(
          n,
          "SELECT 1 FROM story_timeline_entries WHERE id = ?",
          comment.id,
        ),
      );
      const [updated] = await this.db.batch([
        update,
        activity,
        insertComment,
        ...notifications,
      ]);
      return ok(updated?.meta.changes === 1);
    } catch {
      return err(STORY_DECISION_REPOSITORY_ERROR);
    }
  }

  async transition(
    input: Parameters<StoryDecisionRepository["transition"]>[0],
  ): Promise<Result<boolean, StoryDecisionRepositoryError>> {
    const now = new Date().toISOString();
    const revisionGuard =
      input.to !== "acknowledged"
        ? ""
        : input.revision === undefined
          ? " AND answer_revision <= 1"
          : " AND answer_revision = ?";
    try {
      const update = this.db
        .prepare(
          `UPDATE story_decisions SET status = ?, updated_at = ?, acknowledged_at = CASE WHEN ? = 'acknowledged' THEN ? ELSE acknowledged_at END
           WHERE project_id = ? AND number = ? AND status IN (${input.from.map(() => "?").join(", ")})${revisionGuard}`,
        )
        .bind(
          input.to,
          now,
          input.to,
          now,
          input.projectId,
          input.number,
          ...input.from,
          ...(revisionGuard.endsWith("?") ? [input.revision] : []),
        );
      const activity = this.activity(
        `decision_${input.to}`,
        input.actor,
        now,
        "WHERE project_id = ? AND number = ? AND changes() = 1",
        input.projectId,
        input.number,
      );
      const [updated] = await this.db.batch([update, activity]);
      return ok(updated?.meta.changes === 1);
    } catch {
      return err(STORY_DECISION_REPOSITORY_ERROR);
    }
  }

  /** Saves the notification only when the row that caused it was saved. */
  private notification(n: CreateNotificationInput, exists: string, id: string) {
    return this.db
      .prepare(
        `INSERT OR IGNORE INTO notifications (id, project_id, recipient_user_id, actor_user_id, actor_name, story_id, story_title_snapshot, invitation_id, kind, message, source_type, source_id, dedupe_key, created_at, updated_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (${exists})`,
      )
      .bind(
        n.id,
        n.projectId,
        n.recipientUserId,
        n.actorUserId,
        n.actorName,
        n.storyId,
        n.storyTitleSnapshot,
        n.invitationId,
        n.kind,
        n.message,
        n.sourceType,
        n.sourceId,
        n.dedupeKey,
        n.createdAt,
        n.updatedAt,
        id,
      );
  }

  private activity(
    action: string,
    actor: { userId: string; name: string },
    now: string,
    where: string,
    ...params: Array<string | number>
  ) {
    return this.db
      .prepare(`${INSERT_ACTIVITY} ${where}`)
      .bind(
        ulid(),
        actor.userId,
        actor.name,
        this.origin.agentName,
        this.origin.channel,
        this.origin.apiKeyName,
        action,
        now,
        now,
        ...params,
      );
  }
}
