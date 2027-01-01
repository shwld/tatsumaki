import { err, ok, type Result } from "neverthrow";

export const STORY_REVIEW_URL_TYPES = ["github"] as const;
export type StoryReviewUrlType = (typeof STORY_REVIEW_URL_TYPES)[number];

export type StoryReviewUrl = { type: StoryReviewUrlType; url: string };
/** A review URL as a client sends it, before validation. */
export type StoryReviewUrlInput = { type: string; url: string };

export const STORY_REVIEW_URL_LIMITS = {
  perStory: 10,
  urlLength: 2000,
} as const;

/** Keeps the icon of a type and the place its URL really goes in step. */
const URL_PREFIXES: Record<StoryReviewUrlType, string> = {
  github: "https://github.com/",
};

export const INVALID_STORY_REVIEW_URL_TYPE_ERROR =
  "INVALID_STORY_REVIEW_URL_TYPE_ERROR" as const;
export const INVALID_STORY_REVIEW_URL_ERROR =
  "INVALID_STORY_REVIEW_URL_ERROR" as const;
export const STORY_REVIEW_URL_LIMIT_ERROR =
  "STORY_REVIEW_URL_LIMIT_ERROR" as const;

export type StoryReviewUrlError =
  | typeof INVALID_STORY_REVIEW_URL_TYPE_ERROR
  | typeof INVALID_STORY_REVIEW_URL_ERROR
  | typeof STORY_REVIEW_URL_LIMIT_ERROR;

/** The spelling URLs are stored and compared in. Unparseable input is kept. */
export function canonicalReviewUrl(url: string): string {
  const trimmed = url.trim();
  return URL.canParse(trimmed) ? new URL(trimmed).href : trimmed;
}

/** Validates the URLs to add and drops repeats, keeping the order given. */
export function normalizeStoryReviewUrls(
  inputs: StoryReviewUrlInput[],
): Result<StoryReviewUrl[], StoryReviewUrlError> {
  const byUrl = new Map<string, StoryReviewUrl>();
  for (const input of inputs) {
    const type = STORY_REVIEW_URL_TYPES.find((known) => known === input.type);
    if (!type) return err(INVALID_STORY_REVIEW_URL_TYPE_ERROR);
    const url = canonicalReviewUrl(input.url);
    if (
      !url.startsWith(URL_PREFIXES[type]) ||
      url.length > STORY_REVIEW_URL_LIMITS.urlLength
    ) {
      return err(INVALID_STORY_REVIEW_URL_ERROR);
    }
    if (!byUrl.has(url)) byUrl.set(url, { type, url });
  }
  return ok([...byUrl.values()]);
}
