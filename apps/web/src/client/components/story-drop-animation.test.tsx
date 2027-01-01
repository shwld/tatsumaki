import { afterEach, describe, expect, it, vi } from "vitest";

import { MOTION } from "../lib/motion";
import {
  createStoryDropAnimation,
  type StoryDropKind,
} from "../lib/story-drop-animation";

const drop = async (kind: StoryDropKind, { attached = true } = {}) => {
  const original = document.createElement("li");
  if (attached) document.body.appendChild(original);
  const overlay = document.createElement("div");
  const animate = vi.fn(() => ({ finished: Promise.resolve() }));
  overlay.animate = animate as unknown as HTMLElement["animate"];

  await createStoryDropAnimation(() => ({ kind, restoreScroll: () => {} }))({
    active: { id: "a", node: original },
    dragOverlay: { node: overlay, rect: { left: 100, top: 200 } },
    transform: { x: 30, y: 40, scaleX: 1, scaleY: 1 },
    measuringConfiguration: {
      draggable: { measure: () => ({ left: 80, top: 150 }) },
    },
  } as unknown as Parameters<ReturnType<typeof createStoryDropAnimation>>[0]);

  return { animate, original };
};

describe("createStoryDropAnimation", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("slides the overlay to where the card is now", async () => {
    const { animate, original } = await drop("land");

    expect(animate).toHaveBeenCalledWith(
      [
        { transform: "translate3d(30px, 40px, 0) scaleX(1) scaleY(1)" },
        { transform: "translate3d(10px, -10px, 0) scaleX(1) scaleY(1)" },
      ],
      expect.objectContaining({
        duration: MOTION.standardMs,
        easing: MOTION.easeOut,
      }),
    );
    expect(original.style.opacity).toBe("");
  });

  it.each([
    ["a move to another panel", "fade" as const, true],
    ["a card that is gone", "land" as const, false],
  ])("only fades the overlay for %s", async (_label, kind, attached) => {
    const { animate } = await drop(kind, { attached });

    expect(animate).toHaveBeenCalledTimes(1);
    expect(animate).toHaveBeenCalledWith(
      [{ opacity: 1 }, { opacity: 0 }],
      expect.objectContaining({ duration: MOTION.fastMs }),
    );
  });
});
