import type { DndContextProps, DragEndEvent } from "@dnd-kit/core";
import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStoryMultiPanelFetchMock } from "../test/story-multi-panel/fetch-mock-builder";
import { BASE_STORIES } from "../test/story-multi-panel/fixtures";
import { renderStoryMultiPanel } from "../test/story-multi-panel/render-harness";
import type { Story } from "../types/story";

const dnd = vi.hoisted(() => ({
  onDragEnd: null as DndContextProps["onDragEnd"] | null,
}));

vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>();
  return {
    ...actual,
    DndContext: (props: DndContextProps) => {
      dnd.onDragEnd = props.onDragEnd;
      return <actual.DndContext {...props} />;
    },
  };
});

const story = (id: string, position: number, isIcebox: boolean): Story => ({
  ...BASE_STORIES[0],
  id,
  storyNumber: position,
  title: id,
  status: "Unstarted",
  iterationId: null,
  isIcebox,
  position,
});

const STORIES = [
  story("backlog-1", 1, false),
  story("backlog-2", 2, false),
  story("iced", 3, true),
];

describe("StoryMultiPanelScreen cross-panel drop", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(
      "tatsumaki:panel-visibility",
      JSON.stringify({
        Done: false,
        Current: false,
        Backlog: true,
        Icebox: true,
      }),
    );
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  const dropIcedStoryOn = async (
    overId: string,
    data: Record<string, unknown> = {},
  ) => {
    const base = createStoryMultiPanelFetchMock({ stories: STORIES });
    const reorderBodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/stories/reorder")) {
          reorderBodies.push(JSON.parse(String(init?.body)));
          return Response.json({
            positions: [
              { id: "backlog-1", position: 1 },
              { id: "backlog-2", position: 2 },
              { id: "iced", position: 3 },
            ],
          });
        }
        if (init?.method && init.method !== "GET") {
          return Response.json({ story: { ...STORIES[2], isIcebox: false } });
        }
        return base(input, init);
      }),
    );
    renderStoryMultiPanel();
    await screen.findByText("backlog-2");
    await screen.findByText("iced");

    await act(async () => {
      dnd.onDragEnd?.({
        active: { id: "iced" },
        over: { id: overId, data: { current: data } },
      } as unknown as DragEndEvent);
    });
    await waitFor(() => expect(reorderBodies).toHaveLength(1));
    return reorderBodies[0];
  };

  it.each([
    ["below the last row", "drop-zone-Backlog", {}, "after", "backlog-2"],
    ["on a row", "backlog-2", {}, "before", "backlog-2"],
    [
      "on a group header",
      "drop-zone-group:Backlog:group",
      { groupStartStoryId: "backlog-1" },
      "before",
      "backlog-1",
    ],
  ])("saves a drop %s where it was shown", async (_label, overId, data, position, anchorStoryId) => {
    expect(await dropIcedStoryOn(overId, data)).toEqual({
      storyId: "iced",
      placement: { position, anchorStoryId },
    });
  });
});
