import { isAuthError } from "./api-error";
import { parseErrorMessage } from "./parse-error-message";
import { projectStoriesApiPath } from "./story-routes";
import type { PanelType } from "./panel-visibility";
import type { StoryMovePlacement } from "./story-reorder";
import type { StoriesResponse, Story } from "../types/story";

type PersistStoryReorderInput = {
  projectId: string;
  sourcePanel: PanelType;
  optimisticReordered: Story[];
  /**
   * Required for a story arriving from another panel: reordering by ids only
   * swaps the listed positions, which would push neighbours past unloaded pages.
   */
  move?: { storyId: string; placement: StoryMovePlacement };
  rollbackStories: Story[];
  isLatestRequest: () => boolean;
  replacePanelStories: (panel: PanelType, stories: Story[]) => void;
  applyExistingStoriesInPanel: (panel: PanelType, stories: Story[]) => void;
  applyStoryPositions: (
    positions: Array<{ id: string; position: number }>,
  ) => void;
  invalidatePanel: (panel: PanelType) => Promise<void> | void;
  setError: (message: string) => void;
  notifySessionExpired: () => void;
  showSuccessToast: () => void;
  showErrorToast: () => void;
  fetchImpl?: typeof fetch;
};

export async function persistStoryReorder({
  projectId,
  sourcePanel,
  optimisticReordered,
  move,
  rollbackStories,
  isLatestRequest,
  replacePanelStories,
  applyExistingStoriesInPanel,
  applyStoryPositions,
  invalidatePanel,
  setError,
  notifySessionExpired,
  showSuccessToast,
  showErrorToast,
  fetchImpl = fetch,
}: PersistStoryReorderInput): Promise<void> {
  try {
    const response = await fetchImpl(
      `${projectStoriesApiPath(projectId)}/reorder`,
      {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          move ?? {
            orderedIds: optimisticReordered.map((story) => story.id),
          },
        ),
      },
    );

    if (!isLatestRequest()) {
      return;
    }

    if (!response.ok) {
      if (isAuthError(response.status)) {
        notifySessionExpired();
        return;
      }
      replacePanelStories(sourcePanel, rollbackStories);
      setError(await parseErrorMessage(response));
      return;
    }

    const data = (await response.json()) as Partial<StoriesResponse> & {
      positions?: Array<{ id: string; position: number }>;
    };
    if (!isLatestRequest()) {
      return;
    }
    if (Array.isArray(data.stories)) {
      // Reorder response can include off-screen stories; only sync already visible rows.
      applyExistingStoriesInPanel(sourcePanel, data.stories);
    }
    // Breaking a tie can move stories that other panels show.
    const positions = data.positions ?? data.stories;
    if (positions) {
      applyStoryPositions(positions);
    }
    showSuccessToast();
    await invalidatePanel(sourcePanel);
  } catch {
    if (!isLatestRequest()) {
      return;
    }
    replacePanelStories(sourcePanel, rollbackStories);
    showErrorToast();
  }
}
