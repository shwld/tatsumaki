import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { resetDatabase } from "./helpers/db";

type StoryBody = {
  id: string;
  title: string;
  storyNumber: number;
  position: number;
};

const CONCURRENT = 5;
const titles = Array.from({ length: CONCURRENT }, (_, i) => `Story ${i}`);
const numbers = titles.map((_, i) => i + 1);

describe("concurrent story creation", () => {
  let storiesUrl: string;
  let headers: Record<string, string>;

  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
    headers = {
      ...(await createAuthHeaders()),
      "content-type": "application/json",
    };
    const response = await SELF.fetch("https://localhost/api/projects", {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Concurrent project" }),
    });
    const { project } = (await response.json()) as { project: { id: string } };
    storiesUrl = `https://localhost/api/projects/${project.id}/stories`;
  });

  const create = (body: Record<string, unknown>) =>
    SELF.fetch(storiesUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({ description: "", storyPoint: 1, ...body }),
    });

  it.each([
    "backlog",
    "icebox",
    "current",
  ])("creates every %s story with its own number and position", async (panel) => {
    const responses = await Promise.all(
      titles.map((title) => create({ title, panel })),
    );

    expect(responses.map((response) => response.status)).toEqual(
      titles.map(() => 201),
    );
    const stories = await Promise.all(
      responses.map(
        async (response) =>
          ((await response.json()) as { story: StoryBody }).story,
      ),
    );
    expect(stories.map((s) => s.storyNumber).sort()).toEqual(numbers);

    const listed = (await (
      await SELF.fetch(storiesUrl, { headers })
    ).json()) as { stories: StoryBody[] };
    expect(listed.stories.map((s) => s.position).sort()).toEqual(numbers);
  });
});
