import { describe, expect, it } from "vitest";

import {
  pickPreferredStoryCollisions,
  storyPanelCollisionDetection,
} from "./story-panel-dnd-collision";

describe("pickPreferredStoryCollisions", () => {
  it("prefers story ids over group and panel drop-zone shells", () => {
    const collisions = [
      { id: "drop-zone-group:CurrentBacklogCombined:iter-1" },
      { id: "story-b" },
      { id: "drop-zone-Backlog" },
    ];
    expect(pickPreferredStoryCollisions(collisions)).toEqual([
      { id: "story-b" },
    ]);
  });

  it("falls back to shell collisions when no story id is present", () => {
    const collisions = [
      { id: "drop-zone-group:CurrentBacklogCombined:x" },
      { id: "drop-zone-Backlog" },
    ];
    expect(pickPreferredStoryCollisions(collisions)).toEqual(collisions);
  });
});

describe("storyPanelCollisionDetection", () => {
  const rect = (top: number, bottom: number) => ({
    top,
    bottom,
    left: 0,
    right: 100,
    width: 100,
    height: bottom - top,
  });
  const container = (id: string, containerId?: string, liveRect?: DOMRect) => ({
    id,
    key: id,
    disabled: false,
    data: { current: containerId ? { sortable: { containerId } } : {} },
    node: {
      current: liveRect
        ? ({ getBoundingClientRect: () => liveRect } as HTMLElement)
        : null,
    },
    rect: { current: null },
  });
  const detect = (
    y: number,
    rows: Array<[string, number, number]> = [
      ["row-1", 40, 80],
      ["row-2", 90, 130],
    ],
    header?: DOMRect,
  ) => {
    const rects = new Map([
      ["drop-zone-Backlog", rect(0, 400)],
      ...rows.map(([id, top, bottom]) => [id, rect(top, bottom)] as const),
    ]);
    const containers = [
      container("drop-zone-Backlog"),
      ...(header
        ? [container("drop-zone-group:Backlog:g", undefined, header)]
        : []),
      ...rows.map(([id]) => container(id, "drop-zone-Backlog")),
    ];
    return storyPanelCollisionDetection({
      active: { id: "moved" },
      collisionRect: rect(y, y + 40),
      droppableRects: rects,
      droppableContainers: containers,
      pointerCoordinates: { x: 50, y },
    } as unknown as Parameters<typeof storyPanelCollisionDetection>[0]).map(
      (hit) => hit.id,
    )[0];
  };

  it("reports the row under the pointer", () => {
    expect(detect(100)).toBe("row-2");
  });

  it("resolves a gap or the space above the rows to the nearest row", () => {
    expect(detect(83)).toBe("row-1");
    expect(detect(88)).toBe("row-2");
    expect(detect(10)).toBe("row-1");
  });

  it("reports the panel below the last row and in an empty panel", () => {
    expect(detect(131)).toBe("drop-zone-Backlog");
    expect(detect(200, [])).toBe("drop-zone-Backlog");
  });

  it("prefers a sticky group header over the rows scrolled behind it", () => {
    const header = rect(40, 70) as DOMRect;
    expect(detect(50, undefined, header)).toBe("drop-zone-group:Backlog:g");
    expect(detect(100, undefined, header)).toBe("row-2");
  });

  it("ignores a header clipped out of the panel", () => {
    const header = rect(-30, 0) as DOMRect;
    expect(detect(-10, undefined, header)).not.toBe(
      "drop-zone-group:Backlog:g",
    );
  });
});
