import type {
  AcquisitionResult,
  ChosenTerms,
  Refusal,
} from "./acquisition-choices";

export type ProjectCreationAcquisitionInput = {
  accountId: string;
  projectId: string;
  requestedAt: string;
  projectName: string;
  requestId: string;
  successUrl: string;
  cancelUrl: string;
} & ChosenTerms;

/** The provider's ids are kept to what a request body may carry back. */
export const OFFER_ID_PATTERN = /^[A-Za-z0-9_:.-]{1,64}$/;

/** Written by the provider and shown as it is. */
export type ProviderNotice = { text: string; url: string };

/** What the user was shown before creating, identified in a way only the provider reads. */
export type ShownOffer = { offerId: string; locale: "ja" | "en" };

export interface ProjectCreationAcquisition {
  start(input: ProjectCreationAcquisitionInput): Promise<AcquisitionResult>;
  /** `unavailable`: nothing was opened on terms other than the ones shown. */
  startOffered(
    input: ProjectCreationAcquisitionInput & ShownOffer,
  ): Promise<
    | { status: "redirect"; url: string }
    | { status: "unavailable"; notice: ProviderNotice }
    | Refusal
  >;
}

export interface ProjectCreationOfferGateway {
  getOffer(input: {
    accountId: string;
    locale: "ja" | "en";
  }): Promise<{ offer: (ProviderNotice & { id: string }) | null }>;
}
