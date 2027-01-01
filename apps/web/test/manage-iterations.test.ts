import { ok } from "neverthrow";
import { describe, expect, it, vi } from "vitest";
import {
  buildIterationRangesForRebuild,
  calculateVelocity,
  iterationWindowContaining,
  rebuildIterations,
} from "../src/application/usecases/manage-iterations";
import type { Iteration } from "../src/domain/entities/iteration";
import type { Story } from "../src/domain/entities/story";

function makeIteration(overrides: Partial<Iteration> = {}): Iteration {
  return {
    __typename: "Iteration",
    id: "iter-1",
    projectId: "project-1",
    iterationNumber: 1,
    startDate: "2026-01-01",
    endDate: "2026-01-15",
    totalPoints: 0,
    effectiveSprintUtilizationPercent: 100,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("calculateVelocity", () => {
  const todayIso = "2026-04-14";

  it("returns default initial velocity for empty iterations", () => {
    expect(calculateVelocity([], { todayIso })).toBe(10);
  });

  it("returns default initial velocity when no iterations are completed", () => {
    const iterations = [
      makeIteration({ endDate: "2099-12-31", totalPoints: 10 }),
    ];
    expect(calculateVelocity(iterations, { todayIso })).toBe(10);
  });

  /** Completed iterations ending on `todayIso` and before, newest first. */
  function completedIterations(points: number[], lengthDays = 14) {
    return points.map((totalPoints, index) => {
      const day = (offset: number) =>
        new Date(Date.parse(todayIso) - offset * 86_400_000)
          .toISOString()
          .slice(0, 10);
      return makeIteration({
        id: `i${index}`,
        startDate: day((index + 1) * lengthDays),
        endDate: day(index * lengthDays),
        totalPoints,
      });
    });
  }

  it.each([
    { points: [], velocity: 10 },
    { points: [12], velocity: 12 },
    { points: [12, 18], velocity: 15 },
    { points: [12, 18, 9], velocity: 13 },
    { points: [12, 18, 9, 30], velocity: 13 },
    { points: [0, 12, 18], velocity: 10 },
    { points: [0, 0, 12], velocity: 4 },
    { points: [0, 0, 0], velocity: 10 },
    { points: [0, 0, 0, 30], velocity: 10 },
    { points: [1, 0, 0], velocity: 1 },
  ])("gives $velocity for $points at any length", ({ points, velocity }) => {
    for (const lengthDays of [7, 14, 21, 28]) {
      // Oldest first, so the result cannot depend on the input order.
      const iterations = completedIterations(points, lengthDays).reverse();
      expect(calculateVelocity(iterations, { todayIso })).toBe(velocity);
    }
  });

  it("takes today in Japan time by default", () => {
    vi.useFakeTimers();
    // 00:00 on 2026-04-14 in Japan, still the 13th in UTC.
    vi.setSystemTime(new Date("2026-04-13T15:00:00Z"));
    try {
      const iterations = [
        makeIteration({ endDate: "2026-04-14", totalPoints: 12 }),
      ];
      expect(calculateVelocity(iterations)).toBe(12);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not change while the current iteration runs", () => {
    const iterations = [
      makeIteration({
        id: "previous",
        startDate: "2026-02-17",
        endDate: "2026-03-17",
        totalPoints: 21,
      }),
      makeIteration({
        id: "current",
        startDate: "2026-03-17",
        endDate: "2026-04-14",
        totalPoints: 8,
      }),
    ];
    // Days 0, 22 and 27 of a 28-day iteration.
    for (const day of ["2026-03-17", "2026-04-08", "2026-04-13"]) {
      expect(calculateVelocity(iterations, { todayIso: day })).toBe(21);
    }
    expect(calculateVelocity(iterations, { todayIso: "2026-04-14" })).toBe(15);
  });
});

describe("iterationWindowContaining", () => {
  it("returns a Monday-aligned 14-day window containing the anchor date", () => {
    const w = iterationWindowContaining(1, 14, "2026-04-08");
    expect(w.startDate).toBe("2026-04-06");
    expect(w.endDate).toBe("2026-04-20");
  });
});

describe("buildIterationRangesForRebuild", () => {
  it("covers historical completions, today, and one sprint beyond the current window", () => {
    const ranges = buildIterationRangesForRebuild({
      iterationStartDay: 1,
      sprintDurationDays: 14,
      today: "2026-04-08",
      completionDates: ["2026-01-05"],
      oldIterationStartDates: [],
    });
    expect(ranges.length).toBeGreaterThan(0);
    const janWindow = iterationWindowContaining(1, 14, "2026-01-05");
    expect(ranges[0].startDate <= janWindow.startDate).toBe(true);
    const todayWindow = iterationWindowContaining(1, 14, "2026-04-08");
    expect(ranges[ranges.length - 1].endDate >= todayWindow.endDate).toBe(true);
    for (let i = 1; i < ranges.length; i++) {
      expect(ranges[i].startDate).toBe(ranges[i - 1].endDate);
    }
    for (const r of ranges) {
      const start = new Date(`${r.startDate}T00:00:00`);
      const end = new Date(`${r.endDate}T00:00:00`);
      expect((end.getTime() - start.getTime()) / 86400000).toBe(14);
    }
  });
});

describe("rebuildIterations", () => {
  it("keeps non-Accepted stories on mapped iterations", async () => {
    const oldIterations: Iteration[] = [
      makeIteration({
        id: "it-old-1",
        iterationNumber: 1,
        startDate: "2026-04-07",
        endDate: "2026-04-21",
      }),
      makeIteration({
        id: "it-old-2",
        iterationNumber: 2,
        startDate: "2026-04-21",
        endDate: "2026-05-05",
      }),
    ];
    const newIterations: Iteration[] = [
      makeIteration({
        id: "it-new-1",
        iterationNumber: 1,
        startDate: "2026-04-06",
        endDate: "2026-04-13",
      }),
      makeIteration({
        id: "it-new-2",
        iterationNumber: 2,
        startDate: "2026-04-13",
        endDate: "2026-04-20",
      }),
      makeIteration({
        id: "it-new-3",
        iterationNumber: 3,
        startDate: "2026-04-20",
        endDate: "2026-04-27",
      }),
    ];

    const stories: Story[] = [
      {
        __typename: "Story",
        id: "story-started",
        storyNumber: 1,
        projectId: "project-1",
        title: "started",
        description: "",
        type: "feature",
        status: "Started",
        statusChangedAt: "2026-04-10T00:00:00.000Z",
        completedAt: null,
        archivedAt: null,
        storyPoint: 3,
        labels: [],
        iterationId: "it-old-1",
        isIcebox: false,
        ownerIds: [],
        requesterId: null,
        releaseDate: null,
        reviewUrls: [],
        position: 1,
        createdAt: "2026-04-10T00:00:00.000Z",
        updatedAt: "2026-04-10T00:00:00.000Z",
      },
      {
        __typename: "Story",
        id: "story-accepted",
        storyNumber: 2,
        projectId: "project-1",
        title: "accepted",
        description: "",
        type: "feature",
        status: "Accepted",
        statusChangedAt: "2026-04-12T00:00:00.000Z",
        completedAt: "2026-04-12T00:00:00.000Z",
        archivedAt: null,
        storyPoint: 5,
        labels: [],
        iterationId: "it-old-1",
        isIcebox: false,
        ownerIds: [],
        requesterId: null,
        releaseDate: null,
        reviewUrls: [],
        position: 2,
        createdAt: "2026-04-12T00:00:00.000Z",
        updatedAt: "2026-04-12T00:00:00.000Z",
      },
    ];

    const assignStory = vi.fn(async () => ok(true));
    const assignStoryForRebuild = vi.fn(async () => ok(true));
    const list = vi
      .fn()
      .mockResolvedValueOnce(ok(oldIterations))
      .mockResolvedValueOnce(ok(newIterations));

    const iterationRepository = {
      create: vi.fn(async () => ok(newIterations[0])),
      list,
      findById: vi.fn(async () => ok(null)),
      delete: vi.fn(async () => ok(true)),
      findLatest: vi.fn(async () => ok(oldIterations[1])),
      deleteFuture: vi.fn(async () => ok(0)),
      deleteAll: vi.fn(async () => ok(oldIterations.length)),
      assignStory,
      assignStoryForRebuild,
      unassignStory: vi.fn(async () => ok(true)),
      updateUtilization: vi.fn(async () =>
        ok({
          __typename: "IterationOverride" as const,
          id: "ov-1",
          projectId: "project-1",
          iterationNumber: 1,
          sprintUtilizationPercent: 100,
          iterationStartDate: null,
          iterationEndDate: null,
          createdAt: "2026-04-10T00:00:00.000Z",
          updatedAt: "2026-04-10T00:00:00.000Z",
        }),
      ),
      deleteUtilizationOverride: vi.fn(async () => ok(true)),
      listOverrides: vi.fn(async () => ok([])),
    };

    const storyRepository = {
      create: vi.fn(),
      findById: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      list: vi.fn(async () => ok(stories)),
      summarize: vi.fn(),
      reorder: vi.fn(),
      listPriorityHistory: vi.fn(),
      addBlocker: vi.fn(),
      listBlockerPairs: vi.fn(),
      removeBlocker: vi.fn(),
      listByOwnerAcrossProjects: vi.fn(),
      listAcceptedForIterationRebuild: vi.fn(async () =>
        ok([
          {
            id: "story-accepted",
            completedAt: "2026-04-12T00:00:00.000Z",
            statusChangedAt: "2026-04-12T00:00:00.000Z",
          },
        ]),
      ),
    };

    const result = await rebuildIterations(
      iterationRepository as never,
      storyRepository as never,
      {
        projectId: "project-1",
        iterationStartDay: 1,
        sprintDurationDays: 7,
        today: "2026-04-15",
      },
    );

    expect(result.isOk()).toBe(true);
    expect(assignStoryForRebuild).toHaveBeenCalledWith({
      projectId: "project-1",
      iterationId: "it-new-1",
      storyId: "story-accepted",
    });
    expect(assignStoryForRebuild).toHaveBeenCalledWith({
      projectId: "project-1",
      iterationId: "it-new-1",
      storyId: "story-started",
    });
    expect(assignStoryForRebuild).toHaveBeenCalledTimes(2);
    expect(assignStory).not.toHaveBeenCalled();
    expect(storyRepository.list).toHaveBeenCalledWith({
      projectId: "project-1",
      archived: "include",
    });
  });
});
