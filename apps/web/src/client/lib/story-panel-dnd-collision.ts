import {
  closestCenter,
  pointerWithin,
  type ClientRect,
  type CollisionDetection,
} from "@dnd-kit/core";

function isShellDropZoneId(id: string | number): boolean {
  const s = String(id);
  return s.startsWith("drop-zone-group:") || s.startsWith("drop-zone-");
}

/** Exported for unit tests: prefer sortable story targets over panel/group shells. */
export function pickPreferredStoryCollisions<T extends { id: string | number }>(
  collisions: T[],
): T[] {
  const preferred = collisions.filter((c) => !isShellDropZoneId(c.id));
  return preferred.length > 0 ? preferred : collisions;
}

function distanceToRow(y: number, rect: ClientRect): number {
  return Math.max(rect.top - y, y - rect.bottom, 0);
}

/**
 * The group header under the pointer. It is sticky, so the rect dnd-kit measured
 * drifts as the panel scrolls and rows hidden behind it would win.
 */
function findGroupHeaderAtPointer({
  droppableContainers,
  pointerCoordinates,
}: Parameters<CollisionDetection>[0]) {
  if (!pointerCoordinates) return null;
  const { x, y } = pointerCoordinates;
  return (
    droppableContainers.find((container) => {
      if (!String(container.id).startsWith("drop-zone-group:")) return false;
      const rect = container.node.current?.getBoundingClientRect();
      return Boolean(
        rect &&
          rect.height > 0 &&
          x >= rect.left &&
          x <= rect.right &&
          y >= rect.top &&
          y <= rect.bottom,
      );
    }) ?? null
  );
}

/**
 * Collision detection for multi-panel story boards: large group/panel droppables
 * must not steal `over` from story rows when the pointer is on a row.
 *
 * Inside a panel but off every row, the panel droppable means "end of the list",
 * so it is reported only below the last row; gaps resolve to the nearest row.
 */
export const storyPanelCollisionDetection: CollisionDetection = (args) => {
  const pointerHits = pointerWithin(args);
  const panelHit = pointerHits.find(
    (hit) =>
      !String(hit.id).startsWith("drop-zone-group:") &&
      isShellDropZoneId(hit.id),
  );
  // A header scrolled out of the panel is clipped but keeps its rect.
  const header = panelHit ? findGroupHeaderAtPointer(args) : null;
  if (header) return [{ id: header.id }];

  if (pointerHits.length === 0) {
    return pickPreferredStoryCollisions(closestCenter(args));
  }

  const rowHits = pointerHits.filter((hit) => !isShellDropZoneId(hit.id));
  if (rowHits.length > 0) return rowHits;

  const pointer = args.pointerCoordinates;
  if (!panelHit || !pointer) return pointerHits;

  const rows = args.droppableContainers.flatMap((container) => {
    if (container.data.current?.sortable?.containerId !== panelHit.id)
      return [];
    const rect = args.droppableRects.get(container.id);
    return rect ? [{ id: container.id, rect }] : [];
  });
  if (rows.every((row) => pointer.y > row.rect.bottom)) return [panelHit];

  const nearest = rows.reduce((best, row) =>
    distanceToRow(pointer.y, row.rect) < distanceToRow(pointer.y, best.rect)
      ? row
      : best,
  );
  return [{ id: nearest.id }];
};
