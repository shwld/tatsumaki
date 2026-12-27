import { err, ok, type Result } from "neverthrow";
import type { StoryTimelineCommentEntry } from "../../domain/entities/story-timeline";
import type {
  ListStoryTimelinePageInput,
  StoryTimelineReadRepository,
  StoryTimelineReadRepositoryError,
} from "../../domain/repositories/story-timeline-read-repository";

export const DEFAULT_STORY_COMMENT_LIMIT = 30;
export const MAX_STORY_COMMENT_LIMIT = 100;

export type AgentStoryComment = {
  id: string;
  body: string;
  actorName: string;
  agentName: string | null;
  createdAt: string;
};

export type StoryCommentsPage = {
  comments: AgentStoryComment[];
  hasMore: boolean;
  nextBefore: { createdAt: string; id: string } | null;
};

/** Comments of a story in the requested order, for agents to read replies. */
export async function listStoryComments(
  readRepository: StoryTimelineReadRepository,
  input: {
    projectId: string;
    storyId: string;
    order: "newest" | "oldest";
    limit?: number;
    cursor?: ListStoryTimelinePageInput["before"];
  },
): Promise<Result<StoryCommentsPage, StoryTimelineReadRepositoryError>> {
  const page = await readRepository.listByStoryPage(
    input.projectId,
    input.storyId,
    {
      limit: Math.min(
        input.limit ?? DEFAULT_STORY_COMMENT_LIMIT,
        MAX_STORY_COMMENT_LIMIT,
      ),
      before: input.cursor,
      order: input.order,
      entryType: "comment",
    },
  );
  if (page.isErr()) return err(page.error);

  const entries = page.value.entries.filter(
    (entry): entry is StoryTimelineCommentEntry =>
      entry.entryType === "comment",
  );
  const ordered = input.order === "newest" ? [...entries].reverse() : entries;
  return ok({
    comments: ordered.map((entry) => ({
      id: entry.id,
      body: entry.body,
      actorName: entry.actorName,
      agentName: entry.agentName,
      createdAt: entry.createdAt,
    })),
    hasMore: page.value.hasMore,
    nextBefore: page.value.nextBefore,
  });
}
