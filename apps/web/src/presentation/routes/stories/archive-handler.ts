import { actorOriginOf } from "../../middleware/actor-origin";
import type { Context } from "hono";
import { setStoryArchived } from "../../../application/usecases/set-story-archived";
import { D1StoryArchiveRepository } from "../../../infrastructure/db/repositories/d1-story-archive-repository";
import { D1StoryRepository } from "../../../infrastructure/db/repositories/d1-story-repository";
import type { ProjectMember } from "../../../domain/entities/project-member";
import type { Env } from "../../../index";
import { resolveActorName } from "../../lib/actor-name";
import { parseStoryNumberReference } from "../../lib/story-number-reference";
import { toStoryArchiveErrorResponse } from "./error-responses";
import { withStoryUrl } from "../../lib/story-url";
import { requireProjectMembership } from "../project-membership";

export async function handleStoryArchive(
  c: Context<Env>,
  archived: boolean,
  options?: {
    member?: ProjectMember;
    /** Adds the story's web URL to the response. */
    storyUrlOrigin?: string;
  },
): Promise<Response> {
  const projectId = c.req.param("projectId") ?? "";
  if (!options?.member) {
    const membership = await requireProjectMembership(c, projectId);
    if (!membership.ok) return membership.response;
    if (membership.member.role === "viewer")
      return c.json({ error: "Viewers cannot archive stories" }, 403);
  }
  const number = parseStoryNumberReference(c.req.param("storyNumber") ?? "");
  if (number === null) return c.json({ error: "Story not found" }, 404);
  const stories = new D1StoryRepository(c.env.DB);
  const found = await stories.findByStoryNumber(projectId, number);
  if (found.isErr()) return c.json({ error: "Failed to fetch story" }, 500);
  if (!found.value) return c.json({ error: "Story not found" }, 404);
  const user = c.get("currentUser");
  const result = await setStoryArchived(
    stories,
    new D1StoryArchiveRepository(c.env.DB, actorOriginOf(c)),
    {
      projectId,
      storyId: found.value.id,
      archived,
      actorId: user.id,
      actorName: resolveActorName(c),
    },
  );
  if (result.isErr()) {
    const response = toStoryArchiveErrorResponse(result.error);
    return c.json({ error: response.message }, response.status);
  }
  return c.json({
    story: options?.storyUrlOrigin
      ? withStoryUrl(options.storyUrlOrigin, result.value)
      : result.value,
  });
}
