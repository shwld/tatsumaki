import {
  defaultDropAnimationSideEffects,
  type DropAnimation,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import { MOTION } from "./motion";

/** `land`: 元のカードの位置へ滑らせる。`fade`: 別のパネルへ移るので、その場で消す。 */
export type StoryDropKind = "land" | "fade";

type DropAnimationFunction = Extract<
  DropAnimation,
  (...args: never[]) => unknown
>;

const keepOriginalDimmed = defaultDropAnimationSideEffects({
  styles: { active: { opacity: "0.5" } },
});

/**
 * 並べ替え結果は React Query の通知を挟んで 1 tick 遅れて描画されるので、
 * 行き先の計測は 2 フレーム待ってから行う。
 */
function afterRepaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

export function createStoryDropAnimation(
  getKind: () => StoryDropKind,
): DropAnimationFunction {
  return async (args) => {
    const { active, dragOverlay, transform, measuringConfiguration } = args;
    const overlay = dragOverlay.node;
    if (typeof overlay.animate !== "function") return;

    const fade = () =>
      overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: MOTION.fastMs,
        easing: MOTION.easeIn,
        fill: "forwards",
      }).finished;

    if (getKind() === "fade") {
      await fade();
      return;
    }

    const restore = keepOriginalDimmed(args);
    try {
      await afterRepaint();
      if (!active.node.isConnected) {
        await fade();
        return;
      }
      const landing = measuringConfiguration.draggable.measure(active.node);
      await overlay.animate(
        [
          { transform: CSS.Transform.toString(transform) },
          {
            transform: CSS.Transform.toString({
              ...transform,
              x: transform.x - (dragOverlay.rect.left - landing.left),
              y: transform.y - (dragOverlay.rect.top - landing.top),
            }),
          },
        ],
        {
          duration: MOTION.standardMs,
          easing: MOTION.easeOut,
          fill: "forwards",
        },
      ).finished;
    } finally {
      restore?.();
    }
  };
}
