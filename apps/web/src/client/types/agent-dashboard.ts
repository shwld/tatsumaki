import type { ActorChannel } from "../../domain/entities/story-timeline";
import type {
  AgentDashboardProject,
  AgentDashboardStatus,
} from "../../domain/repositories/agent-dashboard-repository";
import type { PendingDecision } from "../../domain/repositories/story-decision-repository";
import type { ProjectMemberProfile } from "./project";

export type AgentDashboardStory = {
  id: string;
  projectId: string;
  storyNumber: number;
  title: string;
  status: AgentDashboardStatus;
  statusChangedAt: string;
  statusRevision: number;
  isAssignedToMe: boolean;
  lastActivity: {
    actorName: string;
    agentName: string | null;
    apiKeyName: string | null;
    actorChannel: ActorChannel | null;
    createdAt: string;
    member: Pick<
      ProjectMemberProfile,
      "displayName" | "avatarUrl" | "gravatarUrl"
    > | null;
  } | null;
};

export type AgentDashboardResponse = {
  projects: Array<
    AgentDashboardProject & { counts: Record<AgentDashboardStatus, number> }
  >;
  stories: AgentDashboardStory[];
  decisions: PendingDecision[];
};
