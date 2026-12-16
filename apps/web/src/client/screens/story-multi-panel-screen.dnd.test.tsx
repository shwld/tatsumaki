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

describe("StoryMultiPanelScreen drop before the server responds", () => {
  // The dragged story's stored position would put it at the top of Backlog.
  const stories = [
    story("iced", 1, true),
    story("backlog-1", 2, false),
    story("backlog-2", 3, false),
  ];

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

  const renderHeldSaves = async () => {
    const base = createStoryMultiPanelFetchMock({ stories });
    const saves: {
      method: string;
      body: unknown;
      respond: (body: unknown, status?: number) => Promise<void>;
    }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string | URL | Request, init?: RequestInit) => {
        const method = init?.method ?? "GET";
        if (method === "GET") return base(input, init);
        return new Promise<Response>((resolve) => {
          saves.push({
            method,
            body: JSON.parse(String(init?.body)),
            respond: async (body, status = 200) => {
              await act(async () => {
                resolve(Response.json(body, { status }));
              });
            },
          });
        });
      }),
    );
    renderStoryMultiPanel();
    await screen.findByText("backlog-2");
    await screen.findByText("iced");
    return saves;
  };

  const drop = async (activeId: string, overId: string) => {
    await act(async () => {
      dnd.onDragEnd?.({
        active: { id: activeId },
        over: { id: overId, data: { current: {} } },
      } as unknown as DragEndEvent);
    });
  };

  const expectRowOrder = (...ids: string[]) =>
    waitFor(() =>
      expect(
        screen
          .getAllByText(/^(iced|backlog-1|backlog-2)$/)
          .map((element) => element.textContent),
      ).toEqual(ids),
    );

  const movedStory = { ...stories[0], isIcebox: false };
  const savedPositions = {
    positions: [
      { id: "backlog-1", position: 2 },
      { id: "iced", position: 3 },
      { id: "backlog-2", position: 5 },
    ],
  };

  it("keeps the dropped position until and after the responses", async () => {
    const saves = await renderHeldSaves();

    await drop("iced", "backlog-2");
    await expectRowOrder("backlog-1", "iced", "backlog-2");

    await waitFor(() => expect(saves).toHaveLength(1));
    await saves[0].respond({ story: movedStory });
    await waitFor(() => expect(saves).toHaveLength(2));
    await expectRowOrder("backlog-1", "iced", "backlog-2");

    await saves[1].respond(savedPositions);
    await expectRowOrder("backlog-1", "iced", "backlog-2");
  });

  it("restores the order when the move fails", async () => {
    const saves = await renderHeldSaves();

    await drop("iced", "backlog-2");
    await waitFor(() => expect(saves).toHaveLength(1));
    await saves[0].respond({ error: "move failed" }, 500);

    await screen.findByText("move failed");
    await expectRowOrder("backlog-1", "backlog-2", "iced");
    expect(saves).toHaveLength(1);
  });

  it("restores the order when saving the order fails", async () => {
    const saves = await renderHeldSaves();

    await drop("backlog-2", "backlog-1");
    await expectRowOrder("backlog-2", "backlog-1", "iced");
    await waitFor(() => expect(saves).toHaveLength(1));
    await saves[0].respond({ error: "reorder failed" }, 500);

    await screen.findByText("reorder failed");
    await expectRowOrder("backlog-1", "backlog-2", "iced");
  });

  it("saves a second drop after the first and shows it at once", async () => {
    const saves = await renderHeldSaves();

    await drop("iced", "backlog-2");
    await expectRowOrder("backlog-1", "iced", "backlog-2");
    await drop("backlog-2", "backlog-1");
    await expectRowOrder("backlog-2", "backlog-1", "iced");
    expect(saves).toHaveLength(1);

    await saves[0].respond({ story: movedStory });
    await waitFor(() => expect(saves).toHaveLength(2));
    await expectRowOrder("backlog-2", "backlog-1", "iced");
    await saves[1].respond(savedPositions);
    await waitFor(() => expect(saves).toHaveLength(3));
    await expectRowOrder("backlog-2", "backlog-1", "iced");

    expect(saves.map((save) => save.body)).toEqual([
      { isIcebox: false },
      {
        storyId: "iced",
        placement: { position: "before", anchorStoryId: "backlog-2" },
      },
      { orderedIds: ["backlog-2", "backlog-1", "iced"] },
    ]);
  });

  it("drops the queued save when the one before it fails", async () => {
    const saves = await renderHeldSaves();

    await drop("iced", "backlog-2");
    await drop("backlog-2", "backlog-1");
    await waitFor(() => expect(saves).toHaveLength(1));
    await saves[0].respond({ error: "move failed" }, 500);

    await expectRowOrder("backlog-1", "backlog-2", "iced");
    expect(saves).toHaveLength(1);
  });
});
