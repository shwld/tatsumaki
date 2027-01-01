import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { DndContextProps, DragOverlayProps } from "@dnd-kit/core";
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MOTION } from "../lib/motion";
import { createStoryMultiPanelFetchMock } from "../test/story-multi-panel/fetch-mock-builder";
import { BASE_STORIES } from "../test/story-multi-panel/fixtures";
import { renderStoryMultiPanel } from "../test/story-multi-panel/render-harness";

const seen = vi.hoisted(() => ({
  dropAnimation: undefined as DragOverlayProps["dropAnimation"] | undefined,
  rowTransition: undefined as unknown,
}));

vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>();
  return {
    ...actual,
    DndContext: (props: DndContextProps) => <actual.DndContext {...props} />,
    DragOverlay: (props: DragOverlayProps) => {
      seen.dropAnimation = props.dropAnimation;
      return <actual.DragOverlay {...props} />;
    },
  };
});

vi.mock("@dnd-kit/sortable", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/sortable")>();
  return {
    ...actual,
    useSortable: (args: Parameters<typeof actual.useSortable>[0]) => {
      seen.rowTransition = args.transition;
      return actual.useSortable(args);
    },
  };
});

const renderBoard = async (reducedMotion: boolean) => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reducedMotion && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn(createStoryMultiPanelFetchMock({ stories: [BASE_STORIES[0]] })),
  );
  renderStoryMultiPanel();
  await screen.findByText(BASE_STORIES[0].title);
};

describe("StoryMultiPanelScreen drop motion", () => {
  beforeEach(() => {
    localStorage.clear();
    seen.dropAnimation = undefined;
    seen.rowTransition = undefined;
  });

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("animates the drop and moves rows with the shared motion values", async () => {
    await renderBoard(false);

    expect(seen.dropAnimation).toBeTypeOf("function");
    expect(seen.rowTransition).toEqual({
      duration: MOTION.standardMs,
      easing: MOTION.easeOut,
    });
  });

  it("keeps drops and rows instant when motion is reduced", async () => {
    await renderBoard(true);

    expect(seen.dropAnimation).toBeNull();
    expect(seen.rowTransition).toBeNull();
  });

  it("uses the same values as the CSS variables", () => {
    const css = readFileSync(
      resolve(process.cwd(), "src/client/index.css"),
      "utf8",
    );

    expect(css).toContain(`--motion-fast: ${MOTION.fastMs}ms;`);
    expect(css).toContain(`--motion-standard: ${MOTION.standardMs}ms;`);
    expect(css).toContain(`--ease-out: ${MOTION.easeOut};`);
    expect(css).toContain(`--ease-in: ${MOTION.easeIn};`);
  });
});
