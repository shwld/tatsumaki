import { type DragEvent, useRef } from "react";

import type { PanelType } from "../lib/panel-visibility";

export type PanelHeaderDragProps = ReturnType<
  ReturnType<typeof usePanelHeaderDrag>
>;

export function usePanelHeaderDrag(
  placePanels: (
    moving: readonly PanelType[],
    target: readonly PanelType[],
  ) => void,
) {
  const draggingRef = useRef<readonly PanelType[] | null>(null);

  return (members: readonly PanelType[]) => ({
    header: {
      draggable: true,
      onDragStart: (event: DragEvent<HTMLElement>) => {
        // ポータル内の入力欄などで始まったドラッグも React 上はここに届く。
        if (event.target !== event.currentTarget) return;
        draggingRef.current = members;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", members.join(" "));
      },
      onDragEnd: () => {
        draggingRef.current = null;
      },
    },
    panel: {
      onDragOver: (event: DragEvent<HTMLElement>) => {
        if (draggingRef.current) event.preventDefault();
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        if (!draggingRef.current) return;
        event.preventDefault();
        placePanels(draggingRef.current, members);
        draggingRef.current = null;
      },
    },
  });
}
