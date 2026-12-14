export type ProjectCreationAcquisitionInput = {
  accountId: string;
  projectId: string;
  requestedAt: string;
  projectName: string;
  requestId: string;
  successUrl: string;
  cancelUrl: string;
};

export interface ProjectCreationAcquisition {
  start(input: ProjectCreationAcquisitionInput): Promise<{ url: string }>;
  /** Null when the trial cannot be given. Nothing that charges instead was opened. */
  startTrial(
    input: ProjectCreationAcquisitionInput,
  ): Promise<{ url: string } | null>;
}

export interface ProjectCreationOfferGateway {
  /** `trialDays` is null when a new project of the account starts with a charge. */
  getOffer(input: { accountId: string }): Promise<{ trialDays: number | null }>;
}
