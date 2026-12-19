import type { ProviderNotice } from "./project-creation-acquisition";

/** 申込の前に提供者が尋ねること。本体は文言も選択肢の意味も解釈しない。 */
export type AcquisitionChoices = {
  label: string;
  options: { id: string; label: string }[];
  defaultId: string;
};

export type ChosenTerms = { choiceId?: string; locale?: "ja" | "en" };

/** 何も開かれず、理由だけが返る。 */
export type Refusal = { status: "refused"; notice: ProviderNotice };

export type AcquisitionResult = { url: string } | Refusal;

export interface AcquisitionChoicesGateway {
  getChoices(input: {
    locale: "ja" | "en";
    countryCode?: string;
  }): Promise<{ choices: AcquisitionChoices | null }>;
}
