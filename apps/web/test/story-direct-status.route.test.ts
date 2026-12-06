import { SELF, env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { createAuthHeaders, setupAccessBindings } from "./helpers/access-jwt";
import { issueAccessToken } from "./helpers/cli-auth";
import { resetDatabase } from "./helpers/db";

type Story = {
  storyNumber: number;
  status: string;
  storyPoint: number | null;
  completedAt: string | null;
};

describe("direct status change on the programmatic API", () => {
  let headers: Record<string, string>;
  let storiesUrl: string;

  const call = (path: string, method: string, body?: unknown) =>
    SELF.fetch(`${storiesUrl}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

  const createStory = async (extra: object = {}) => {
    const response = await call("", "POST", {
      title: "Direct status",
      type: "feature",
      description: "",
      ...extra,
    });
    expect(response.status).toBe(201);
    return ((await response.json()) as { story: Story }).story;
  };

  const getStory = async (storyNumber: number) => {
    const response = await call(`/${storyNumber}`, "GET");
    return ((await response.json()) as { story: Story }).story;
  };

  beforeEach(async () => {
    await resetDatabase(env.DB);
    await setupAccessBindings(env);
    const created = await SELF.fetch("https://localhost/api/projects", {
      method: "POST",
      headers: {
        ...(await createAuthHeaders()),
        "content-type": "application/json",
      },
      body: JSON.stringify({ name: "Direct status project" }),
    });
    const projectId = ((await created.json()) as { project: { id: string } })
      .project.id;
    headers = {
      authorization: `Bearer ${await issueAccessToken()}`,
      "content-type": "application/json",
    };
    storiesUrl = `https://localhost/programmatic-api/v1/projects/${projectId}/stories`;
  });

  it("moves an Unstarted story to Accepted in one request through every step", async () => {
    const { storyNumber } = await createStory({ storyPoint: 3 });

    const response = await call(`/${storyNumber}`, "PATCH", {
      status: "Accepted",
    });
    expect(response.status).toBe(200);

    const story = await getStory(storyNumber);
    expect(story.status).toBe("Accepted");
    expect(story.completedAt).not.toBeNull();
  });

  it("does not skip the estimate check and saves nothing when it fails", async () => {
    const { storyNumber } = await createStory();

    const response = await call(`/${storyNumber}`, "PATCH", {
      status: "Accepted",
    });
    expect(response.status).toBe(409);

    const story = await getStory(storyNumber);
    expect(story.status).toBe("Unstarted");
  });

  it("uses a storyPoint sent in the same request for the first step", async () => {
    const { storyNumber } = await createStory();

    const response = await call(`/${storyNumber}`, "PATCH", {
      status: "Delivered",
      storyPoint: 2,
    });
    expect(response.status).toBe(200);

    const story = await getStory(storyNumber);
    expect(story.status).toBe("Delivered");
    expect(story.storyPoint).toBe(2);
  });

  it("walks back from Accepted without passing through Rejected", async () => {
    const { storyNumber } = await createStory({ storyPoint: 3 });
    await call(`/${storyNumber}`, "PATCH", { status: "Accepted" });

    const response = await call(`/${storyNumber}`, "PATCH", {
      status: "Finished",
    });
    expect(response.status).toBe(200);
    expect((await getStory(storyNumber)).status).toBe("Finished");
  });
});
