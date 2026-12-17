import { describe, expect, it } from "vitest";
import {
  insertStoryAtPlacement,
  reorderWithinSlots,
  insertStoryAtDropTarget,
  moveStoryAfterAnchor,
  moveStoryBeforeAnchor,
  reindexStoriesPosition,
  reorderStoriesById,
} from "./story-reorder";

const items = [
  { id: "a", name: "A" },
  { id: "b", name: "B" },
  { id: "c", name: "C" },
];

describe("reorderStoriesById", () => {
  it("moves item forward", () => {
    const result = reorderStoriesById(items, "a", "c");
    expect(result?.map((i) => i.id)).toEqual(["b", "c", "a"]);
  });

  it("moves item backward", () => {
    const result = reorderStoriesById(items, "c", "a");
    expect(result?.map((i) => i.id)).toEqual(["c", "a", "b"]);
  });

  it("returns null when activeId not found", () => {
    expect(reorderStoriesById(items, "x", "a")).toBeNull();
  });

  it("returns null when overId not found", () => {
    expect(reorderStoriesById(items, "a", "x")).toBeNull();
  });

  it("returns null when same id", () => {
    expect(reorderStoriesById(items, "a", "a")).toBeNull();
  });

  it("does not mutate original array", () => {
    const original = [...items];
    reorderStoriesById(items, "a", "c");
    expect(items).toEqual(original);
  });
});

describe("insertStoryAtDropTarget", () => {
  const list = ["a", "b", "c"].map((id) => ({ id }));
  const moved = { id: "moved" };
  const drop = (
    target: Parameters<typeof insertStoryAtDropTarget>[2],
    stories = list,
  ) => {
    const result = insertStoryAtDropTarget(stories, moved, target);
    return {
      ids: result.reordered.map((story) => story.id),
      placement: result.placement,
    };
  };

  it("inserts before the hovered row", () => {
    expect(drop({ overId: "b" })).toEqual({
      ids: ["a", "moved", "b", "c"],
      placement: { position: "before", anchorStoryId: "b" },
    });
  });

  it("appends when dropped on the panel below the last row", () => {
    expect(drop({ overId: "drop-zone-Backlog" })).toEqual({
      ids: ["a", "b", "c", "moved"],
      placement: { position: "after", anchorStoryId: "c" },
    });
  });

  it("inserts before the first story of a split-view group header", () => {
    expect(
      drop({
        overId: "drop-zone-group:Backlog:iter-2",
        groupStartStoryId: "c",
      }),
    ).toEqual({
      ids: ["a", "b", "moved", "c"],
      placement: { position: "before", anchorStoryId: "c" },
    });
  });

  it("saves a group-end drop next to the group's last story", () => {
    expect(
      drop({
        overId: "drop-zone-group:CurrentBacklogCombined:iter-1",
        groupEndStoryId: "a",
      }),
    ).toEqual({
      ids: ["a", "moved", "b", "c"],
      placement: { position: "after", anchorStoryId: "a" },
    });
  });

  it("needs no placement in an empty destination", () => {
    expect(drop({ overId: "drop-zone-Current" }, [])).toEqual({
      ids: ["moved"],
      placement: null,
    });
  });
});

describe("moveStoryBeforeAnchor", () => {
  const list = ["a", "b", "c"].map((id) => ({ id }));

  it("lands before the anchor when moving down", () => {
    expect(moveStoryBeforeAnchor(list, "a", "c")?.map((s) => s.id)).toEqual([
      "b",
      "a",
      "c",
    ]);
  });

  it("returns null when nothing changes", () => {
    expect(moveStoryBeforeAnchor(list, "a", "b")).toBeNull();
    expect(moveStoryBeforeAnchor(list, "a", "a")).toBeNull();
  });
});

describe("moveStoryAfterAnchor", () => {
  const ids = (list: { id: string }[] | null) => list?.map((s) => s.id);
  const list = ["a", "b", "c", "d"].map((id) => ({ id }));

  it("lands after the anchor when moving down", () => {
    expect(ids(moveStoryAfterAnchor(list, "a", "c"))).toEqual([
      "b",
      "c",
      "a",
      "d",
    ]);
  });

  it("lands after the anchor when moving up", () => {
    expect(ids(moveStoryAfterAnchor(list, "d", "b"))).toEqual([
      "a",
      "b",
      "d",
      "c",
    ]);
  });

  it("returns null when the order is unchanged or the anchor is missing", () => {
    expect(moveStoryAfterAnchor(list, "b", "a")).toBeNull();
    expect(moveStoryAfterAnchor(list, "a", "zzz")).toBeNull();
    expect(moveStoryAfterAnchor(list, "a", "a")).toBeNull();
  });
});

describe("reindexStoriesPosition", () => {
  it("reindexes stories to sequential positions", () => {
    const stories = [
      { id: "a", position: 10 },
      { id: "b", position: 20 },
      { id: "c", position: 30 },
    ];

    const result = reindexStoriesPosition(stories);

    expect(result.map((story) => story.position)).toEqual([1, 2, 3]);
  });

  it("reuses references when positions are already sequential", () => {
    const stories = [
      { id: "a", position: 1 },
      { id: "b", position: 2 },
      { id: "c", position: 3 },
    ];

    const result = reindexStoriesPosition(stories);

    expect(result[0]).toBe(stories[0]);
    expect(result[1]).toBe(stories[1]);
    expect(result[2]).toBe(stories[2]);
  });
});

describe("insertStoryAtPlacement", () => {
  const rows = [{ id: "a" }, { id: "hidden" }, { id: "b" }];

  it.each([
    ["before", "b", ["a", "hidden", "moved", "b"]],
    ["after", "a", ["a", "moved", "hidden", "b"]],
  ] as const)("inserts %s the anchor", (position, anchorStoryId, expected) => {
    expect(
      insertStoryAtPlacement(
        rows,
        { id: "moved" },
        {
          position,
          anchorStoryId,
        },
      ).map((row) => row.id),
    ).toEqual(expected);
  });
});

describe("reorderWithinSlots", () => {
  it("leaves unlisted rows in place", () => {
    const rows = [{ id: "a" }, { id: "hidden" }, { id: "b" }];

    expect(
      reorderWithinSlots(rows, [rows[2], rows[0]]).map((row) => row.id),
    ).toEqual(["b", "hidden", "a"]);
  });
});
