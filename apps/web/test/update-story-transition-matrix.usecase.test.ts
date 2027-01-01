import { ok } from "neverthrow";
import { describe, expect, it, vi } from "vitest";
import { updateStory } from "../src/application/usecases/update-story";
import {
  STORY_STATUSES,
  type Story,
  type StoryStatus,
} from "../src/domain/entities/story";

function buildStory(overrides: Partial<Story>): Story {
  return {
    __typename: "Story",
    id: "story-1",
    storyNumber: 1,
    projectId: "project-1",
    title: "Story",
    description: "",
    type: "feature",
    status: "Unstarted",
    statusChangedAt: "2026-03-27T00:00:00.000Z",
    completedAt: null,
    storyPoint: 3,
    labels: [],
    labelIds: [],
    iterationId: "iter-1",
    isIcebox: false,
    ownerIds: [],
    requesterId: null,
    releaseDate: null,
    reviewUrls: [],
    position: 1,
    createdAt: "2026-03-27T00:00:00.000Z",
    updatedAt: "2026-03-27T00:00:00.000Z",
    ...overrides,
  } as Story;
}

const EXPECTED_PATHS: Record<
  StoryStatus,
  Record<StoryStatus, StoryStatus[]>
> = {
  Unstarted: {
    Unstarted: [],
    Started: ["Started"],
    Finished: ["Started", "Finished"],
    Delivered: ["Started", "Finished", "Delivered"],
    Accepted: ["Started", "Finished", "Delivered", "Accepted"],
    Rejected: ["Started", "Finished", "Delivered", "Rejected"],
  },
  Started: {
    Unstarted: ["Unstarted"],
    Started: [],
    Finished: ["Finished"],
    Delivered: ["Finished", "Delivered"],
    Accepted: ["Finished", "Delivered", "Accepted"],
    Rejected: ["Finished", "Delivered", "Rejected"],
  },
  Finished: {
    Unstarted: ["Started", "Unstarted"],
    Started: ["Started"],
    Finished: [],
    Delivered: ["Delivered"],
    Accepted: ["Delivered", "Accepted"],
    Rejected: ["Delivered", "Rejected"],
  },
  Delivered: {
    Unstarted: ["Finished", "Started", "Unstarted"],
    Started: ["Finished", "Started"],
    Finished: ["Finished"],
    Delivered: [],
    Accepted: ["Accepted"],
    Rejected: ["Rejected"],
  },
  Accepted: {
    Unstarted: ["Unstarted"],
    Started: ["Started"],
    Finished: ["Started", "Finished"],
    Delivered: ["Started", "Finished", "Delivered"],
    Accepted: [],
    Rejected: ["Started", "Finished", "Delivered", "Rejected"],
  },
  Rejected: {
    Unstarted: ["Started", "Unstarted"],
    Started: ["Started"],
    Finished: ["Started", "Finished"],
    Delivered: ["Started", "Finished", "Delivered"],
    Accepted: ["Started", "Finished", "Delivered", "Accepted"],
    Rejected: [],
  },
};

const cases = STORY_STATUSES.flatMap((from) =>
  STORY_STATUSES.map((to) => ({ from, to, path: EXPECTED_PATHS[from][to] })),
);

describe("updateStory status transition matrix", () => {
  it.each(cases)("$from -> $to applies $path in order", async ({
    from,
    to,
    path,
  }) => {
    let current = buildStory({ status: from });
    const applied: StoryStatus[] = [];
    const repository = {
      findById: vi.fn().mockImplementation(async () => ok(current)),
      findAcceptancePolicy: vi.fn().mockResolvedValue(ok("anyone")),
      update: vi
        .fn()
        .mockImplementation(async (input: { status?: StoryStatus }) => {
          if (input.status) {
            applied.push(input.status);
            current = buildStory({ status: input.status });
          }
          return ok(current);
        }),
    };
    const activityRepository = {
      recordMany: vi.fn().mockResolvedValue(ok(undefined)),
    };

    const result = await updateStory(
      repository as never,
      activityRepository as never,
      {
        projectId: "project-1",
        id: "story-1",
        status: to,
        actor: { id: "github|member-1", name: "member@example.com" },
      },
      { ensureCurrentIteration: vi.fn().mockResolvedValue(ok(undefined)) },
    );

    expect(result.isOk()).toBe(true);
    expect(applied).toEqual(path.length === 0 ? [to] : path);
  });
});
