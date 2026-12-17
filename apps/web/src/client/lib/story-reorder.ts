export function reorderStoriesById<T extends { id: string }>(
  stories: T[],
  activeId: string,
  overId: string,
): T[] | null {
  const activeIndex = stories.findIndex((story) => story.id === activeId);
  const overIndex = stories.findIndex((story) => story.id === overId);

  if (activeIndex < 0 || overIndex < 0 || activeIndex === overIndex) {
    return null;
  }

  const reordered = [...stories];
  const [moved] = reordered.splice(activeIndex, 1);
  reordered.splice(overIndex, 0, moved);
  return reordered;
}

export type StoryMovePlacement = {
  position: "before" | "after";
  anchorStoryId: string;
};

/**
 * Insert a story moved from another panel: after `groupEndStoryId`, otherwise
 * before the hovered row or `groupStartStoryId`, otherwise at the end of the
 * list. `placement` names the neighbour the story has to be saved next to, and
 * is null when the destination list is empty.
 */
export function insertStoryAtDropTarget<T extends { id: string }>(
  stories: T[],
  activeStory: T,
  target: {
    overId: string;
    groupStartStoryId?: string | null;
    groupEndStoryId?: string | null;
  },
): { reordered: T[]; placement: StoryMovePlacement | null } {
  const rest = stories.filter((story) => story.id !== activeStory.id);
  const indexOf = (id: string | null | undefined) =>
    rest.findIndex((story) => story.id === id);
  const groupEndIndex = indexOf(target.groupEndStoryId);
  const beforeIndex = indexOf(target.groupStartStoryId ?? target.overId);
  const insertionIndex =
    groupEndIndex >= 0
      ? groupEndIndex + 1
      : beforeIndex >= 0
        ? beforeIndex
        : rest.length;
  const reordered = [...rest];
  reordered.splice(insertionIndex, 0, activeStory);

  const next = rest[insertionIndex];
  const previous = rest[insertionIndex - 1];
  const placement: StoryMovePlacement | null =
    groupEndIndex < 0 && next
      ? { position: "before", anchorStoryId: next.id }
      : previous
        ? { position: "after", anchorStoryId: previous.id }
        : null;
  return { reordered, placement };
}

/** Returns null when nothing changes. */
export function moveStoryBeforeAnchor<T extends { id: string }>(
  stories: T[],
  activeId: string,
  anchorId: string,
): T[] | null {
  const active = stories.find((story) => story.id === activeId);
  if (!active || activeId === anchorId) return null;
  const withoutActive = stories.filter((story) => story.id !== activeId);
  const anchorIndex = withoutActive.findIndex((story) => story.id === anchorId);
  if (anchorIndex < 0) return null;
  const reordered = [...withoutActive];
  reordered.splice(anchorIndex, 0, active);
  return reordered.every((story, index) => story.id === stories[index]?.id)
    ? null
    : reordered;
}

/**
 * Place a story directly after the last story of the group it was dropped on.
 * Unlike {@link reorderStoriesById}, the result does not depend on whether the
 * story moves up or down. Returns null when nothing changes.
 */
export function moveStoryAfterAnchor<T extends { id: string }>(
  stories: T[],
  activeId: string,
  anchorId: string,
): T[] | null {
  const active = stories.find((story) => story.id === activeId);
  if (!active || activeId === anchorId) return null;
  const withoutActive = stories.filter((story) => story.id !== activeId);
  const anchorIndex = withoutActive.findIndex((story) => story.id === anchorId);
  if (anchorIndex < 0) return null;
  const reordered = [...withoutActive];
  reordered.splice(anchorIndex + 1, 0, active);
  return reordered.every((story, index) => story.id === stories[index]?.id)
    ? null
    : reordered;
}

/** Puts a story where the server saves it, among rows a filter hides too. */
export function insertStoryAtPlacement<T extends { id: string }>(
  stories: T[],
  story: T,
  placement: StoryMovePlacement,
): T[] {
  const rest = stories.filter((item) => item.id !== story.id);
  const anchorIndex = rest.findIndex(
    (item) => item.id === placement.anchorStoryId,
  );
  rest.splice(
    anchorIndex < 0
      ? rest.length
      : anchorIndex + (placement.position === "after" ? 1 : 0),
    0,
    story,
  );
  return rest;
}

/**
 * Reorders the listed stories within the places they already occupy, as the
 * server does with `orderedIds`. Unlisted rows stay where they are.
 */
export function reorderWithinSlots<T extends { id: string }>(
  stories: T[],
  reordered: T[],
): T[] {
  const listed = new Set(reordered.map((story) => story.id));
  let next = 0;
  return stories.map((story) =>
    listed.has(story.id) ? reordered[next++] : story,
  );
}

export function reindexStoriesPosition<T extends { position: number }>(
  stories: T[],
): T[] {
  return stories.map((story, index) => {
    const nextPosition = index + 1;
    if (story.position === nextPosition) {
      return story;
    }
    return { ...story, position: nextPosition };
  });
}
