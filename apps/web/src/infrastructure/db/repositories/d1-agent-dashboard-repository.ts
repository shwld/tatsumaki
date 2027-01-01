import { err, ok, type Result } from "neverthrow";
import type { ProjectMemberRole } from "../../../domain/entities/project-member";
import type { StoryReviewUrl } from "../../../domain/entities/story-review-url";
import type { ActorChannel } from "../../../domain/entities/story-timeline";
import {
  AGENT_DASHBOARD_REPOSITORY_ERROR,
  AGENT_DASHBOARD_STATUSES,
  type AgentDashboardProject,
  type AgentDashboardRepository,
  type AgentDashboardRepositoryError,
  type AgentDashboardStatus,
  type AgentDashboardStory,
} from "../../../domain/repositories/agent-dashboard-repository";

type StoryRow = {
  id: string;
  project_id: string;
  story_number: number;
  title: string;
  status: AgentDashboardStatus;
  status_changed_at: string;
  status_revision: number;
  is_assigned_to_me: number;
  review_urls: string;
  actor_name: string | null;
  agent_name: string | null;
  api_key_name: string | null;
  actor_channel: ActorChannel | null;
  activity_at: string | null;
  member_user_id: string | null;
  member_display_name: string | null;
  member_email: string | null;
};

// The user is bound once per use; membership is joined, so no ID list is needed.
const STORIES = `SELECT s.id, s.project_id, s.story_number, s.title, s.status, s.status_changed_at, s.status_revision,
  EXISTS (SELECT 1 FROM story_owners o WHERE o.story_id = s.id AND o.user_id = ?1) AS is_assigned_to_me,
  (SELECT json_group_array(json_object('type', r.type, 'url', r.url)) FROM (
    SELECT type, url FROM story_review_urls WHERE story_id = s.id ORDER BY rowid) r) AS review_urls,
  t.actor_name, t.agent_name, t.api_key_name, t.actor_channel, t.created_at AS activity_at,
  u.id AS member_user_id, u.display_name AS member_display_name, u.email AS member_email
  FROM project_members me
  JOIN stories s ON s.project_id = me.project_id
  LEFT JOIN story_timeline_entries t ON t.id = (
    SELECT id FROM story_timeline_entries WHERE story_id = s.id
    ORDER BY created_at DESC, id DESC LIMIT 1)
  LEFT JOIN project_members actor ON actor.project_id = s.project_id AND actor.user_id = t.actor_user_id
  LEFT JOIN users u ON u.id = actor.user_id
  WHERE me.user_id = ?1 AND s.archived_at IS NULL
    AND s.status IN (${AGENT_DASHBOARD_STATUSES.map((status) => `'${status}'`).join(", ")})
  ORDER BY datetime(s.status_changed_at) DESC, s.id DESC`;

function toRole(role: string): ProjectMemberRole {
  return role === "owner" || role === "member" ? role : "viewer";
}

function toStory(row: StoryRow): AgentDashboardStory {
  return {
    id: row.id,
    projectId: row.project_id,
    storyNumber: row.story_number,
    title: row.title,
    status: row.status,
    statusChangedAt: row.status_changed_at,
    statusRevision: row.status_revision,
    isAssignedToMe: row.is_assigned_to_me === 1,
    reviewUrls: JSON.parse(row.review_urls) as StoryReviewUrl[],
    lastActivity:
      row.activity_at === null
        ? null
        : {
            actorName: row.actor_name ?? "",
            agentName: row.agent_name,
            apiKeyName: row.api_key_name,
            actorChannel: row.actor_channel,
            createdAt: row.activity_at,
            member:
              row.member_user_id === null || row.member_email === null
                ? null
                : {
                    id: row.member_user_id,
                    displayName: row.member_display_name,
                    email: row.member_email,
                  },
          },
  };
}

export class D1AgentDashboardRepository implements AgentDashboardRepository {
  constructor(private readonly db: D1Database) {}

  async listProjects(
    userId: string,
  ): Promise<Result<AgentDashboardProject[], AgentDashboardRepositoryError>> {
    try {
      const rows = await this.db
        .prepare(
          "SELECT p.id, p.name, m.role FROM project_members m JOIN projects p ON p.id = m.project_id WHERE m.user_id = ? ORDER BY p.name, p.id",
        )
        .bind(userId)
        .all<{ id: string; name: string; role: string }>();
      return ok(
        rows.results.map((row) => ({
          id: row.id,
          name: row.name,
          role: toRole(row.role),
        })),
      );
    } catch {
      return err(AGENT_DASHBOARD_REPOSITORY_ERROR);
    }
  }

  async listStories(
    userId: string,
  ): Promise<Result<AgentDashboardStory[], AgentDashboardRepositoryError>> {
    try {
      const rows = await this.db.prepare(STORIES).bind(userId).all<StoryRow>();
      return ok(rows.results.map(toStory));
    } catch {
      return err(AGENT_DASHBOARD_REPOSITORY_ERROR);
    }
  }
}
