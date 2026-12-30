import { useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import {
  planStoryMoveToPanel,
  type PanelMovePlan,
} from "../lib/story-panel-transition";
import { isAuthError, isForbiddenError } from "../lib/api-error";
import { parseErrorMessage } from "../lib/parse-error-message";
import {
  projectBulkStoryLabelsApiPath,
  projectBulkStoryStatusApiPath,
  projectIterationStoriesApiPath,
  projectIterationStoryApiPath,
  projectStoriesApiPath,
} from "../lib/story-routes";
import type { PanelType } from "../lib/panel-visibility";
import type { Story, StoryStatus } from "../types/story";
import type {
  PanelRollbackSnapshot,
  usePanelStoriesQuery,
} from "./use-panel-stories-query";

const ALL_PANELS: PanelType[] = ["Done", "Current", "Backlog", "Icebox"];
const IN_PROGRESS_STATUSES: Set<StoryStatus> = new Set([
  "Started",
  "Finished",
  "Delivered",
]);
const BACKLOG_STATUSES: Set<StoryStatus> = new Set(["Unstarted", "Rejected"]);

/** Icebox 上のストーリーが進行中系へ遷移するとき、Current 相当へ揃えるため Icebox から外す。 */
function shouldClearIceboxForStatus(
  story: Story,
  nextStatus: StoryStatus,
): boolean {
  return story.isIcebox && IN_PROGRESS_STATUSES.has(nextStatus);
}

type StoryMutationErrorCode = "AUTH" | "FORBIDDEN" | "REQUEST" | "CONFLICT";

class StoryMutationError extends Error {
  constructor(
    readonly code: StoryMutationErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "StoryMutationError";
  }
}

export type StatusMutationVariables = {
  story: Story;
  nextStatus: StoryStatus;
  currentIterationId: string | null;
  hasNewerPendingStatus?: () => boolean;
};

export type MovePanelMutationVariables = {
  story: Story;
  targetPanel: PanelType;
  plan: Extract<PanelMovePlan, { ok: true }>;
  /** Returned by `showPanelMove`. */
  snapshot: PanelRollbackSnapshot;
  dropPosition: number;
  isSuperseded: () => boolean;
};

export type DeleteStoryMutationVariables = {
  story: Story;
};

export type BulkStatusMutationVariables = {
  storyIds: string[];
  stories: Story[];
  status: StoryStatus;
  currentIterationId: string | null;
};

export type BulkLabelMutationVariables = {
  storyIds: string[];
  stories: Story[];
  labelId: string;
  /** Shown in the optimistic story and the toast; the server stores the ID only. */
  labelName: string;
};

type MutationContext = {
  snapshot: PanelRollbackSnapshot;
};

type UseStoryMutationsInput = {
  projectId: string | undefined;
  panelQueries: ReturnType<typeof usePanelStoriesQuery>;
  notifySessionExpired: () => void;
  setForbidden: (message: string) => void;
  setError: (message: string | null) => void;
  showToast: (kind: "success" | "error", message: string) => void;
};

async function parseResponseError(response: Response): Promise<string> {
  return parseErrorMessage(response);
}

export function useStoryMutations({
  projectId,
  panelQueries,
  notifySessionExpired,
  setForbidden,
  setError,
  showToast,
}: UseStoryMutationsInput) {
  const { t } = useTranslation();
  const statusLabel = (status: StoryStatus) =>
    t(`storyMultiPanelScreen.status.${status}`);
  const ensureProjectId = (): string => {
    if (!projectId) {
      throw new StoryMutationError(
        "REQUEST",
        t("storyMultiPanelScreen.mutation.projectMissing"),
      );
    }
    return projectId;
  };

  const handleErrorResponse = async (response: Response) => {
    if (isAuthError(response.status)) {
      notifySessionExpired();
      throw new StoryMutationError("AUTH", "Unauthorized");
    }

    if (isForbiddenError(response.status)) {
      const message = await parseResponseError(response);
      setForbidden(message);
      throw new StoryMutationError("FORBIDDEN", message);
    }

    if (response.status === 409) {
      throw new StoryMutationError(
        "CONFLICT",
        await parseResponseError(response),
      );
    }

    throw new StoryMutationError("REQUEST", await parseResponseError(response));
  };

  const patchStory = async (
    safeProjectId: string,
    storyNumber: string,
    body: Record<string, unknown>,
  ): Promise<Story> => {
    const response = await fetch(
      `${projectStoriesApiPath(safeProjectId)}/${storyNumber}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) {
      await handleErrorResponse(response);
    }
    const data = (await response.json()) as { story: Story };
    return data.story;
  };

  const rollbackOnError = (
    error: Error,
    context: MutationContext | undefined,
    fallbackMessage: string,
  ) => {
    if (context?.snapshot) {
      panelQueries.restorePanelsSnapshot(context.snapshot);
    }

    if (error instanceof StoryMutationError) {
      if (error.code === "CONFLICT") {
        setError(null);
        showToast("error", error.message);
        return;
      }
      if (error.code === "REQUEST") {
        setError(error.message);
        showToast("error", fallbackMessage);
      }
      return;
    }

    setError(fallbackMessage);
    showToast("error", fallbackMessage);
  };

  const pendingStatusSavesRef = useRef(0);
  const settleStatusSave = () => {
    pendingStatusSavesRef.current -= 1;
    if (pendingStatusSavesRef.current === 0) {
      void panelQueries.resumeInterruptedPages();
    }
  };

  const statusMutation = useMutation<
    Story,
    Error,
    StatusMutationVariables,
    MutationContext
  >({
    mutationFn: async ({ story, nextStatus, currentIterationId }) => {
      const safeProjectId = ensureProjectId();
      const shouldAssignCurrentIteration =
        IN_PROGRESS_STATUSES.has(nextStatus) && story.iterationId === null;

      if (shouldAssignCurrentIteration) {
        if (!currentIterationId) {
          throw new StoryMutationError(
            "REQUEST",
            t("storyMultiPanelScreen.mutation.currentMissing"),
          );
        }

        const assignResponse = await fetch(
          projectIterationStoriesApiPath(safeProjectId, currentIterationId),
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ storyId: story.id }),
          },
        );
        if (!assignResponse.ok) {
          await handleErrorResponse(assignResponse);
        }
      }

      const clearIcebox = shouldClearIceboxForStatus(story, nextStatus);
      return patchStory(safeProjectId, String(story.storyNumber), {
        status: nextStatus,
        ...(clearIcebox ? { isIcebox: false } : {}),
      });
    },
    onMutate: async ({
      story,
      nextStatus,
      currentIterationId,
      hasNewerPendingStatus,
    }) => {
      const shouldAssignCurrentIteration =
        IN_PROGRESS_STATUSES.has(nextStatus) &&
        story.iterationId === null &&
        currentIterationId !== null;
      const shouldClearIteration =
        BACKLOG_STATUSES.has(nextStatus) &&
        story.iterationId !== null &&
        (currentIterationId === null ||
          story.iterationId !== currentIterationId);
      const clearIcebox = shouldClearIceboxForStatus(story, nextStatus);

      pendingStatusSavesRef.current += 1;
      await panelQueries.cancelPanels({ panels: ALL_PANELS });
      const snapshot = panelQueries.snapshotPanels({ panels: ALL_PANELS });
      if (!hasNewerPendingStatus?.()) {
        panelQueries.applyStoryUpdate({
          ...story,
          status: nextStatus,
          iterationId: shouldAssignCurrentIteration
            ? currentIterationId
            : shouldClearIteration
              ? null
              : story.iterationId,
          isIcebox: clearIcebox ? false : story.isIcebox,
        });
      }
      return { snapshot };
    },
    onError: (error, _variables, context) => {
      rollbackOnError(
        error,
        context,
        t("storyMultiPanelScreen.mutation.statusFailed"),
      );
    },
    onSuccess: (story, variables) => {
      setError(null);
      if (variables.hasNewerPendingStatus?.()) return;
      panelQueries.applyStoryUpdate(story);
      showToast(
        "success",
        t("storyMultiPanelScreen.mutation.statusChanged", {
          title: variables.story.title,
          status: statusLabel(variables.nextStatus),
        }),
      );
    },
    onSettled: () => {
      settleStatusSave();
      void panelQueries.invalidatePanels({
        panels: ALL_PANELS,
        refetchType: "none",
      });
    },
  });

  /**
   * Shows a drop before anything is saved: saves run in order, so this one may
   * still be waiting for an earlier one.
   */
  const showPanelMove = async ({
    movedStory,
    targetPanel,
    dropOrder,
  }: {
    movedStory: Story;
    targetPanel: PanelType;
    /** Absent when the drop saves no order. */
    dropOrder?: Story[];
  }): Promise<PanelRollbackSnapshot> => {
    await panelQueries.cancelPanels({ panels: ALL_PANELS });
    const snapshot = panelQueries.snapshotPanels({ panels: ALL_PANELS });
    panelQueries.applyStoryUpdate(movedStory);
    if (dropOrder) {
      panelQueries.replacePanelStories(targetPanel, dropOrder);
    }
    return snapshot;
  };

  const movePanelMutation = useMutation<
    Story,
    Error,
    MovePanelMutationVariables,
    MutationContext
  >({
    mutationFn: async ({ story, plan }) => {
      const safeProjectId = ensureProjectId();
      let latestStory = story;

      for (const status of plan.statusPath) {
        latestStory = await patchStory(
          safeProjectId,
          String(story.storyNumber),
          { status },
        );
      }

      if (plan.targetIterationId !== latestStory.iterationId) {
        if (plan.targetIterationId) {
          const assignResponse = await fetch(
            projectIterationStoriesApiPath(
              safeProjectId,
              plan.targetIterationId,
            ),
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ storyId: story.id }),
            },
          );
          if (!assignResponse.ok) {
            await handleErrorResponse(assignResponse);
          }
          latestStory = { ...latestStory, iterationId: plan.targetIterationId };
        } else if (latestStory.iterationId) {
          const unassignResponse = await fetch(
            projectIterationStoryApiPath(
              safeProjectId,
              latestStory.iterationId,
              story.id,
            ),
            { method: "DELETE" },
          );
          if (!unassignResponse.ok) {
            await handleErrorResponse(unassignResponse);
          }
          latestStory = { ...latestStory, iterationId: null };
        }
      }

      if (plan.targetIsIcebox !== latestStory.isIcebox) {
        latestStory = await patchStory(
          safeProjectId,
          String(story.storyNumber),
          {
            isIcebox: plan.targetIsIcebox,
          },
        );
      }

      return latestStory;
    },
    onMutate: async ({ snapshot }) => {
      await panelQueries.cancelPanels({ panels: ALL_PANELS });
      return { snapshot };
    },
    onError: (error, _variables, context) => {
      // Not `rollbackOnError`: its screen error replaces the board, which has to
      // stay to show the restored order, and its retry cannot repeat a drop.
      if (context?.snapshot) {
        panelQueries.restorePanelsSnapshot(context.snapshot);
      }
      if (!(error instanceof StoryMutationError)) {
        showToast("error", t("storyMultiPanelScreen.mutation.moveFailed"));
        return;
      }
      // Session expiry and missing permission have their own screens.
      if (error.code === "REQUEST" || error.code === "CONFLICT") {
        showToast("error", error.message);
      }
    },
    onSuccess: (story, variables) => {
      // The stored position is the old one until the drop order is saved.
      if (!variables.isSuperseded()) {
        panelQueries.applyStoryUpdate({
          ...story,
          position: variables.dropPosition,
        });
      }
      setError(null);
      const message = t("storyMultiPanelScreen.mutation.moved", {
        panel: variables.targetPanel,
      });
      showToast("success", message);
    },
    onSettled: () => {
      void panelQueries.invalidatePanels({
        panels: ALL_PANELS,
        refetchType: "none",
      });
    },
  });

  const deleteStoryMutation = useMutation<
    void,
    Error,
    DeleteStoryMutationVariables,
    MutationContext
  >({
    mutationFn: async ({ story }) => {
      const safeProjectId = ensureProjectId();
      const response = await fetch(
        `${projectStoriesApiPath(safeProjectId)}/${String(story.storyNumber)}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        await handleErrorResponse(response);
      }
    },
    onMutate: async ({ story }) => {
      await panelQueries.cancelPanels({ panels: ALL_PANELS });
      const snapshot = panelQueries.snapshotPanels({ panels: ALL_PANELS });
      panelQueries.removeStory(story.id);
      return { snapshot };
    },
    onError: (error, _variables, context) => {
      rollbackOnError(
        error,
        context,
        t("storyMultiPanelScreen.mutation.deleteFailed"),
      );
    },
    onSuccess: (_data, variables) => {
      setError(null);
      showToast(
        "success",
        t("storyMultiPanelScreen.mutation.deleted", {
          title: variables.story.title,
        }),
      );
    },
    onSettled: () => {
      void panelQueries.invalidatePanels({
        panels: ALL_PANELS,
        refetchType: "none",
      });
    },
  });

  // 一括 PATCH は API 側の挙動に依存。Icebox+進行中系のイテレーション/icebox 整合は別経路要確認 (follow-up 可)
  const bulkStatusMutation = useMutation<
    Story[],
    Error,
    BulkStatusMutationVariables,
    MutationContext
  >({
    mutationFn: async ({ storyIds, status }) => {
      const safeProjectId = ensureProjectId();
      const response = await fetch(
        projectBulkStoryStatusApiPath(safeProjectId),
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            storyIds,
            status,
          }),
        },
      );
      if (!response.ok) {
        await handleErrorResponse(response);
      }
      const data = (await response.json()) as { stories: Story[] };
      return Array.isArray(data.stories) ? data.stories : [];
    },
    onMutate: async ({ stories, status, currentIterationId }) => {
      pendingStatusSavesRef.current += 1;
      await panelQueries.cancelPanels({ panels: ALL_PANELS });
      const snapshot = panelQueries.snapshotPanels({ panels: ALL_PANELS });
      panelQueries.applyStoriesUpdate(
        stories.map((story) => ({
          ...story,
          status,
          iterationId:
            BACKLOG_STATUSES.has(status) &&
            story.iterationId !== null &&
            (currentIterationId === null ||
              story.iterationId !== currentIterationId)
              ? null
              : story.iterationId,
        })),
      );
      return { snapshot };
    },
    onError: (error, _variables, context) => {
      rollbackOnError(
        error,
        context,
        t("storyMultiPanelScreen.mutation.bulkStatusFailed"),
      );
    },
    onSuccess: (stories, variables) => {
      panelQueries.applyStoriesUpdate(stories);
      setError(null);
      showToast(
        "success",
        t("storyMultiPanelScreen.mutation.bulkStatusChanged", {
          count: variables.storyIds.length,
          status: statusLabel(variables.status),
        }),
      );
    },
    onSettled: () => {
      settleStatusSave();
      void panelQueries.invalidatePanels({
        panels: ALL_PANELS,
        refetchType: "none",
      });
    },
  });

  const bulkLabelMutation = useMutation<
    Story[],
    Error,
    BulkLabelMutationVariables,
    MutationContext
  >({
    mutationFn: async ({ storyIds, labelId }) => {
      const safeProjectId = ensureProjectId();
      const response = await fetch(
        projectBulkStoryLabelsApiPath(safeProjectId),
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            storyIds,
            labelIds: [labelId],
          }),
        },
      );
      if (!response.ok) {
        await handleErrorResponse(response);
      }
      const data = (await response.json()) as { stories: Story[] };
      return Array.isArray(data.stories) ? data.stories : [];
    },
    onMutate: async ({ stories, labelId, labelName }) => {
      await panelQueries.cancelPanels({ panels: ALL_PANELS });
      const snapshot = panelQueries.snapshotPanels({ panels: ALL_PANELS });
      panelQueries.applyStoriesUpdate(
        stories.map((story) => ({
          ...story,
          labels: story.labels.some((label) => label.id === labelId)
            ? story.labels
            : [...story.labels, { id: labelId, name: labelName }],
        })),
      );
      return { snapshot };
    },
    onError: (error, _variables, context) => {
      rollbackOnError(
        error,
        context,
        t("storyMultiPanelScreen.mutation.bulkLabelFailed"),
      );
    },
    onSuccess: (stories, variables) => {
      panelQueries.applyStoriesUpdate(stories);
      setError(null);
      showToast(
        "success",
        t("storyMultiPanelScreen.mutation.bulkLabelAdded", {
          count: variables.storyIds.length,
          label: variables.labelName,
        }),
      );
    },
    onSettled: () => {
      void panelQueries.invalidatePanels({
        panels: ALL_PANELS,
        refetchType: "none",
      });
    },
  });

  return {
    statusMutation,
    showPanelMove,
    movePanelMutation,
    deleteStoryMutation,
    bulkStatusMutation,
    bulkLabelMutation,
    planStoryMoveToPanel,
  };
}
