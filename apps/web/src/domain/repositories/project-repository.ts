import type { Result } from "neverthrow";
import type {
  IterationStartDay,
  AcceptancePolicy,
  PointScaleType,
  Project,
  SprintDuration,
} from "../entities/project";
import type {
  ProjectInvitation,
  ProjectMember,
  ProjectMemberRole,
} from "../entities/project-member";
import type { OwnershipTransfer } from "./project-ownership-transfer-repository";

export type CreateProjectInput = {
  name: string;
  ownerUserId: string;
};

export type UpdateProjectSettingsInput = {
  projectId: string;
  name?: string;
  description?: string;
  isPublic?: boolean;
  timezone?: string;
  estimateBugs?: boolean;
  estimateChores?: boolean;
  sprintDurationDays?: SprintDuration;
  iterationStartDay?: IterationStartDay;
  acceptancePolicy?: AcceptancePolicy;
};

export type CreateProjectInvitationInput = {
  projectId: string;
  inviterUserId: string;
  targetUserId: string | null;
  targetEmail: string | null;
  role: ProjectMemberRole;
  expiresAt: string;
};

export type CreateSingleUseInvitationInput = {
  projectId: string;
  inviterUserId: string;
  tokenHash: string;
  role: ProjectMemberRole;
  expiresAt: string;
};

export const PROJECT_REPOSITORY_ERROR = "PROJECT_REPOSITORY_ERROR" as const;

export type ProjectRepositoryError = typeof PROJECT_REPOSITORY_ERROR;

export const LAST_PROJECT_OWNER_ERROR = "LAST_PROJECT_OWNER_ERROR" as const;

export type UpdateMemberRoleError =
  | ProjectRepositoryError
  | typeof LAST_PROJECT_OWNER_ERROR;

export type MemberRoleChange = {
  member: ProjectMember;
  /** このロール変更で当事者が資格を失い、同じトランザクションで cancelled にした譲渡申請。 */
  voidedTransfers: OwnershipTransfer[];
};

export interface ProjectRepository {
  listSoleOwnerProjectIds(
    userId: string,
  ): Promise<Result<string[], ProjectRepositoryError>>;
  listSoleOwnerProjects(
    userId: string,
  ): Promise<Result<{ id: string; name: string }[], ProjectRepositoryError>>;
  create(
    input: CreateProjectInput,
  ): Promise<Result<Project, ProjectRepositoryError>>;
  listAll(): Promise<Result<Project[], ProjectRepositoryError>>;
  listByMember(
    userId: string,
  ): Promise<Result<Project[], ProjectRepositoryError>>;
  findMember(
    projectId: string,
    userId: string,
  ): Promise<Result<ProjectMember | null, ProjectRepositoryError>>;
  listMembers(
    projectId: string,
  ): Promise<Result<ProjectMember[], ProjectRepositoryError>>;
  listInvitations(
    projectId: string,
  ): Promise<Result<ProjectInvitation[], ProjectRepositoryError>>;
  findInvitation(
    projectId: string,
    invitationId: string,
  ): Promise<Result<ProjectInvitation | null, ProjectRepositoryError>>;
  findActiveSingleUseInvitationByTokenHash(
    tokenHash: string,
  ): Promise<Result<ProjectInvitation | null, ProjectRepositoryError>>;
  findPendingInvitationByTarget(input: {
    projectId: string;
    targetUserId: string | null;
    targetEmail: string | null;
  }): Promise<Result<ProjectInvitation | null, ProjectRepositoryError>>;
  createInvitation(
    input: CreateProjectInvitationInput,
  ): Promise<Result<ProjectInvitation, ProjectRepositoryError>>;
  createSingleUseInvitation(
    input: CreateSingleUseInvitationInput,
  ): Promise<Result<ProjectInvitation, ProjectRepositoryError>>;
  revokeInvitation(
    projectId: string,
    invitationId: string,
  ): Promise<Result<ProjectInvitation | null, ProjectRepositoryError>>;
  acceptSingleUseInvitation(input: {
    tokenHash: string;
    userId: string;
    email: string;
    displayName: string;
  }): Promise<
    Result<
      { invitation: ProjectInvitation; member: ProjectMember } | null,
      ProjectRepositoryError
    >
  >;
  acceptInvitation(
    invitationId: string,
    acceptedByUserId: string,
  ): Promise<Result<ProjectInvitation | null, ProjectRepositoryError>>;
  upsertMember(input: {
    projectId: string;
    userId: string;
    role: ProjectMemberRole;
  }): Promise<Result<ProjectMember, ProjectRepositoryError>>;
  updateMemberRole(input: {
    projectId: string;
    userId: string;
    role: ProjectMemberRole;
    now: Date;
  }): Promise<Result<MemberRoleChange | null, UpdateMemberRoleError>>;
  findById(
    projectId: string,
  ): Promise<Result<Project | null, ProjectRepositoryError>>;
  updateSettings(
    input: UpdateProjectSettingsInput,
  ): Promise<Result<Project | null, ProjectRepositoryError>>;
  updatePointScale(input: {
    projectId: string;
    pointScaleType: PointScaleType;
    customPointScale: number[] | null;
  }): Promise<Result<Project | null, ProjectRepositoryError>>;
  delete(projectId: string): Promise<Result<boolean, ProjectRepositoryError>>;
}
