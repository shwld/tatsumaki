import type { Result } from "neverthrow";
import type { ProjectMemberRole } from "../entities/project-member";
import type { ActorChannel } from "../entities/story-timeline";
import type { StoryReviewUrl } from "../entities/story-review-url";

export const AGENT_DASHBOARD_STATUSES = [
  "Started",
  "Finished",
  "Delivered",
  "Rejected",
] as const;
export type AgentDashboardStatus = (typeof AGENT_DASHBOARD_STATUSES)[number];

export const AGENT_DASHBOARD_REPOSITORY_ERROR =
  "AGENT_DASHBOARD_REPOSITORY_ERROR" as const;
export type AgentDashboardRepositoryError =
  typeof AGENT_DASHBOARD_REPOSITORY_ERROR;

export type AgentDashboardProject = {
  id: string;
  name: string;
  role: ProjectMemberRole;
};

export type AgentDashboardStory = {
  id: string;
  projectId: string;
  storyNumber: number;
  title: string;
  status: AgentDashboardStatus;
  statusChangedAt: string;
  statusRevision: number;
  isAssignedToMe: boolean;
  /** In the order they were added. */
  reviewUrls: StoryReviewUrl[];
  /** The newest history entry; null for a story without any. */
  lastActivity: {
    actorName: string;
    agentName: string | null;
    apiKeyName: string | null;
    actorChannel: ActorChannel | null;
    createdAt: string;
    /** Set while the actor is still a member of the story's project. */
    member: { id: string; displayName: string | null; email: string } | null;
  } | null;
};

export interface AgentDashboardRepository {
  /** The projects the user is a member of, by name. */
  listProjects(
    userId: string,
  ): Promise<Result<AgentDashboardProject[], AgentDashboardRepositoryError>>;

  /**
   * Unarchived stories under way or waiting for acceptance in those projects,
   * the latest status change first.
   */
  listStories(
    userId: string,
  ): Promise<Result<AgentDashboardStory[], AgentDashboardRepositoryError>>;
}
