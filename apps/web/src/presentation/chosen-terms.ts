import type { ChosenTerms } from "../application/ports/acquisition-choices";
import { OFFER_ID_PATTERN } from "../application/ports/project-creation-acquisition";

export const isChoiceId = (value: unknown): value is string =>
  typeof value === "string" && OFFER_ID_PATTERN.test(value);

export const chosenTerms = (
  choiceId: string | undefined,
  locale: unknown,
): ChosenTerms =>
  choiceId === undefined
    ? {}
    : { choiceId, locale: locale === "en" ? "en" : "ja" };
