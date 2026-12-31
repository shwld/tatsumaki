import type { QueryClient } from "@tanstack/react-query";
import type { Story, StoryStatus } from "../types/story";

type PendingStatus = {
  status: StoryStatus;
  currentIterationId: string | null;
};

export type StatusSaveHandlers = {
  save: (input: {
    story: Story;
    nextStatus: StoryStatus;
    currentIterationId: string | null;
    hasNewerPendingStatus: () => boolean;
  }) => Promise<Story>;
  apply: (story: Story) => void;
  refetchAll: () => unknown;
  onFailure: (
    story: Story,
    status: StoryStatus,
    error: unknown,
    /** The save was started by a screen that has been left since. */
    fromEarlierScreen: boolean,
  ) => void;
};

const busyQueues = new Set<StatusSaveQueue>();

// Leaving the page drops requests in flight and statuses that are not sent yet.
function warnBeforeUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

/** For tests that end while a save is still unanswered. */
export function resetStatusSaveWarning() {
  busyQueues.clear();
  window.removeEventListener("beforeunload", warnBeforeUnload);
}

/**
 * The status changes of one project that are not saved yet. It outlives the
 * board, so that saving goes on after the screen is left.
 */
export class StatusSaveQueue {
  private pending = new Map<string, PendingStatus>();
  private optimistic = new Map<string, Story>();
  private savingIds: ReadonlySet<string> = new Set();
  private listeners = new Set<() => void>();
  private needsResync = false;
  private screen = 0;
  private handlers: StatusSaveHandlers | null = null;

  /** Called by a board that appears. What it reads now may be out of date. */
  attachScreen() {
    this.screen += 1;
    if (this.savingIds.size > 0) this.needsResync = true;
  }

  setHandlers(handlers: StatusSaveHandlers) {
    this.handlers = handlers;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSavingIds = () => this.savingIds;

  getOptimisticStory(storyId: string) {
    return this.optimistic.get(storyId);
  }

  getOptimisticStories() {
    return Array.from(this.optimistic.values());
  }

  /**
   * Saves of one story are serialized; operations made during a save collapse
   * into the last one.
   */
  enqueue(
    story: Story,
    optimisticStory: Story,
    status: StoryStatus,
    currentIterationId: string | null,
  ) {
    this.optimistic.set(story.id, optimisticStory);
    this.pending.set(story.id, { status, currentIterationId });
    if (!this.savingIds.has(story.id)) {
      void this.send(story);
    }
  }

  private setSaving(storyId: string, saving: boolean) {
    const next = new Set(this.savingIds);
    if (saving) next.add(storyId);
    else next.delete(storyId);
    this.savingIds = next;

    if (next.size > 0) busyQueues.add(this);
    else busyQueues.delete(this);
    if (busyQueues.size > 0) {
      window.addEventListener("beforeunload", warnBeforeUnload);
    } else {
      window.removeEventListener("beforeunload", warnBeforeUnload);
    }

    for (const listener of this.listeners) listener();
  }

  private async send(baseStory: Story) {
    const storyId = baseStory.id;
    this.setSaving(storyId, true);
    let serverStory = baseStory;

    try {
      while (true) {
        const queued = this.pending.get(storyId);
        const handlers = this.handlers;
        if (!queued || !handlers) break;
        this.pending.delete(storyId);
        const screen = this.screen;

        try {
          serverStory = await handlers.save({
            story: serverStory,
            nextStatus: queued.status,
            currentIterationId: queued.currentIterationId,
            hasNewerPendingStatus: () => this.pending.has(storyId),
          });
          const latest = this.optimistic.get(storyId);
          if (latest && latest.status !== serverStory.status) {
            this.handlers?.apply(latest);
          } else {
            this.optimistic.set(storyId, serverStory);
          }
        } catch (error) {
          this.pending.delete(storyId);
          this.handlers?.onFailure(
            serverStory,
            queued.status,
            error,
            screen !== this.screen,
          );
          this.handlers?.apply(serverStory);
          // The rollback restored whole panels, taking other stories' unsaved
          // statuses with it.
          for (const [otherId, otherStory] of this.optimistic) {
            if (otherId !== storyId) this.handlers?.apply(otherStory);
          }
          this.needsResync = true;
          break;
        }
      }
    } finally {
      this.pending.delete(storyId);
      this.optimistic.delete(storyId);
      this.setSaving(storyId, false);
      // A failed save may have been applied in part. Refetching while another
      // story is still saving would show its old status.
      if (this.needsResync && this.savingIds.size === 0) {
        this.needsResync = false;
        void this.handlers?.refetchAll();
      }
    }
  }
}

const queues = new WeakMap<QueryClient, Map<string, StatusSaveQueue>>();

export function getStatusSaveQueue(
  queryClient: QueryClient,
  projectId: string,
): StatusSaveQueue {
  let byProject = queues.get(queryClient);
  if (!byProject) {
    byProject = new Map();
    queues.set(queryClient, byProject);
  }
  let queue = byProject.get(projectId);
  if (!queue) {
    queue = new StatusSaveQueue();
    byProject.set(projectId, queue);
  }
  return queue;
}
