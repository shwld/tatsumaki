export type ProjectCreationEligibility =
  | { status: "allowed" }
  | { status: "pending"; deadline: string }
  | { status: "denied" };

export interface ProjectCreationEligibilityGateway {
  getEligibility(input: {
    projectId: string;
    accountId: string;
    requestedAt: string;
  }): Promise<ProjectCreationEligibility>;
}

export interface ProjectCreationInvitationGateway {
  startInvitation(input: {
    token: string;
    creationRequestId: string;
    accountId: string;
    projectId: string;
    projectName: string;
    requestedAt: string;
  }): Promise<ProjectCreationEligibility>;
}

export interface ProjectCreationOutcomeGateway {
  recordOutcome(
    input: import("../../domain/repositories/project-creation-request-repository").ProjectCreationOutcome,
  ): Promise<void>;
}
