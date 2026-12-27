/** The web page of a story, so that clients can link to the stories they show. */
export function storyUrl(
  origin: string,
  projectId: string,
  storyNumber: number,
): string {
  return `${origin}/projects/${encodeURIComponent(projectId)}/stories/${storyNumber}`;
}

type StoryReference = { projectId: string; storyNumber: number };

export function withStoryUrl<T extends StoryReference>(
  origin: string,
  story: T,
): T & { url: string } {
  return {
    ...story,
    url: storyUrl(origin, story.projectId, story.storyNumber),
  };
}

export function withStoryUrls<T extends StoryReference>(
  origin: string,
  stories: T[],
): (T & { url: string })[] {
  return stories.map((story) => withStoryUrl(origin, story));
}

/** Adds `url` to a story map command result that names a story it created. */
export function withCreatedStoryUrl(
  origin: string,
  projectId: string,
  result: unknown,
): unknown {
  if (
    typeof result !== "object" ||
    result === null ||
    !("storyNumber" in result) ||
    typeof result.storyNumber !== "number"
  ) {
    return result;
  }
  return { ...result, url: storyUrl(origin, projectId, result.storyNumber) };
}
