import { useCallback, useMemo, useState } from "react";

export const PANEL_TYPES = ["Done", "Current", "Backlog", "Icebox"] as const;
export type PanelType = (typeof PANEL_TYPES)[number];

export const PANEL_LABELS: Record<PanelType, string> = {
  Done: "Done",
  Current: "Current",
  Backlog: "Backlog",
  Icebox: "Icebox",
};

const STORAGE_KEY = "tatsumaki:panel-visibility";

const DEFAULT_VISIBILITY: Record<PanelType, boolean> = {
  Done: false,
  Current: true,
  Backlog: true,
  Icebox: false,
};

function loadVisibility(): Record<PanelType, boolean> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, boolean>;
      return {
        Done:
          typeof parsed.Done === "boolean"
            ? parsed.Done
            : DEFAULT_VISIBILITY.Done,
        Current:
          typeof parsed.Current === "boolean"
            ? parsed.Current
            : DEFAULT_VISIBILITY.Current,
        Backlog:
          typeof parsed.Backlog === "boolean"
            ? parsed.Backlog
            : DEFAULT_VISIBILITY.Backlog,
        Icebox:
          typeof parsed.Icebox === "boolean"
            ? parsed.Icebox
            : DEFAULT_VISIBILITY.Icebox,
      };
    }
  } catch {
    // ignore parse errors
  }
  return { ...DEFAULT_VISIBILITY };
}

function saveVisibility(visibility: Record<PanelType, boolean>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(visibility));
  } catch {
    // ignore storage errors
  }
}

const ORDER_STORAGE_KEY = "tatsumaki:panel-order";

function loadOrder(): PanelType[] {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(ORDER_STORAGE_KEY) ?? "null",
    );
    if (
      Array.isArray(parsed) &&
      parsed.length === PANEL_TYPES.length &&
      PANEL_TYPES.every((panel) => parsed.includes(panel))
    ) {
      return parsed as PanelType[];
    }
  } catch {
    // ignore parse errors
  }
  return [...PANEL_TYPES];
}

function saveOrder(order: PanelType[]): void {
  try {
    localStorage.setItem(ORDER_STORAGE_KEY, JSON.stringify(order));
  } catch {
    // ignore storage errors
  }
}

function shiftInOrder(
  order: PanelType[],
  panel: PanelType,
  offset: -1 | 1,
): PanelType[] {
  const from = order.indexOf(panel);
  const to = from + offset;
  const neighbor = order[to];
  if (!neighbor) return order;
  const next = [...order];
  next[from] = neighbor;
  next[to] = panel;
  return next;
}

function placeInOrder(
  order: PanelType[],
  moving: readonly PanelType[],
  target: readonly PanelType[],
): PanelType[] {
  const block = order.filter((panel) => moving.includes(panel));
  // 結合パネルは先に現れる方の位置に表示されるので、そこを基準にする。
  const anchor = order.find((panel) => target.includes(panel));
  const first = block[0];
  if (!anchor || !first || block.includes(anchor)) return order;
  const forward = order.indexOf(first) < order.indexOf(anchor);
  const next = order.filter((panel) => !block.includes(panel));
  next.splice(next.indexOf(anchor) + (forward ? 1 : 0), 0, ...block);
  return next;
}

const SHOW_LABELS_STORAGE_KEY = "tatsumaki:show-story-labels";

function loadShowLabels(): boolean {
  try {
    return localStorage.getItem(SHOW_LABELS_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function useShowStoryLabels() {
  const [showLabels, setShowLabels] = useState<boolean>(loadShowLabels);

  const toggleShowLabels = useCallback(() => {
    setShowLabels((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SHOW_LABELS_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  return { showLabels, toggleShowLabels };
}

export function usePanelVisibility() {
  const [visibility, setVisibility] =
    useState<Record<PanelType, boolean>>(loadVisibility);

  const togglePanel = useCallback((panel: PanelType) => {
    setVisibility((prev) => {
      const next = { ...prev, [panel]: !prev[panel] };
      saveVisibility(next);
      return next;
    });
  }, []);

  const [panelOrder, setPanelOrder] = useState<PanelType[]>(loadOrder);

  const updateOrder = useCallback(
    (update: (order: PanelType[]) => PanelType[]) => {
      setPanelOrder((prev) => {
        const next = update(prev);
        if (next !== prev) saveOrder(next);
        return next;
      });
    },
    [],
  );
  const shiftPanel = useCallback(
    (panel: PanelType, offset: -1 | 1) =>
      updateOrder((order) => shiftInOrder(order, panel, offset)),
    [updateOrder],
  );
  const placePanels = useCallback(
    (moving: readonly PanelType[], target: readonly PanelType[]) =>
      updateOrder((order) => placeInOrder(order, moving, target)),
    [updateOrder],
  );

  const visiblePanels = useMemo(() => {
    return panelOrder.filter((panel) => visibility[panel]);
  }, [panelOrder, visibility]);

  return {
    visibility,
    togglePanel,
    visiblePanels,
    panelOrder,
    shiftPanel,
    placePanels,
  };
}
