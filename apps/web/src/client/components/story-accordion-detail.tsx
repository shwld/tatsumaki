import {
  type InfiniteData,
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  type FormEvent,
  type ReactNode,
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useAuthError } from "../contexts/auth-error-context";
import { useToast } from "../contexts/toast-context";
import { storyQueryKeys } from "../hooks/story-query-keys";
import { useStoryArchive } from "../hooks/use-story-archive";
import { useCurrentUser } from "../hooks/use-current-user";
import { userIdsEqual } from "../lib/user-ids-equal";
import { useProjectBootstrap } from "../hooks/use-project-bootstrap";
import { useStoryDetail, useStoryTimeline } from "../hooks/use-story-detail";
import { useStoryPatch } from "../hooks/use-story-patch";
import { isAuthError, isForbiddenError } from "../lib/api-error";
import { parseErrorMessage } from "../lib/parse-error-message";
import { convertLegacyMentionsToMentionLinks } from "../lib/mention-markdown";
import {
  projectStoriesApiPath,
  projectStoryAttachmentContentApiPath,
  projectStoryAttachmentsApiPath,
  projectStoryBlockersApiPath,
  projectStoryCommentApiPath,
  projectStoryCommentsApiPath,
} from "../lib/story-routes";
import {
  getWorkflowActions,
  listSelectableStoryStatuses,
} from "../lib/story-status";
import { shouldShowPointEstimation } from "../lib/story-estimation";
import { groupStoryTimelineEntriesByPostDate } from "../lib/story-timeline-grouping";
import { formatStoryTimelineSummary } from "../lib/story-timeline-ui";
import type { FieldErrors } from "../types/form";
import type {
  Story,
  StoryAttachment,
  StoriesResponse,
  StoryStatus,
  StoryTimelineCommentEntry,
} from "../types/story";
import { DEFAULT_STORY_POINTS as FALLBACK_STORY_POINTS } from "../types/story";
import { EditableMarkdown } from "./editable-markdown";
import { LabelMultiSelect } from "./label-multi-select";
import { Button } from "./ui/button";
import { MarkdownPreview } from "./markdown-preview";
import { RichTextEditor } from "./rich-text-editor";
import { StoryAccordionAttachmentsSection } from "./story-accordion-attachments-section";
import { StoryAccordionBlockersSection } from "./story-accordion-blockers-section";
import { StoryDecisionsSection } from "./story-decisions-section";
import { ReviewUrlsIcon } from "./review-urls-icon";
import { StoryWorkflowActions } from "./story-workflow-actions";
import type { ProjectMemberProfile } from "../types/project";
import { useProjectReadOnly } from "../contexts/project-usage-context";
import { ActorLabel } from "./actor-label";
import { LoadingSkeleton, SkeletonList } from "./loading-skeleton";

const fieldClass =
  "ui-field ui-focus ui-hit-target rounded-md border border-gray-300 px-2 py-1 text-sm text-gray-900 dark:border-slate-600 dark:text-slate-100";

function sameStringArray(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

type StoryAccordionDetailProps = {
  story: Story;
  mentionCandidates?: ProjectMemberProfile[];
  onStoryUpdated?: (story: Story) => void;
  /** Called once the server has kept a change to the story or its history. */
  onStoryChanged?: () => void;
  /** Statuses that cannot be chosen here. */
  unavailableStatuses?: readonly StoryStatus[];
  /**
   * Puts the status buttons and review links on top. For where no story card
   * header above already shows them.
   */
  showHeaderActions?: boolean;
};

type PanelStoriesPage = {
  stories: Story[];
  pagination: StoriesResponse["pagination"];
};

function StoryAccordionDetailComponent({
  story,
  mentionCandidates = [],
  onStoryUpdated,
  onStoryChanged,
  unavailableStatuses,
  showHeaderActions = false,
}: StoryAccordionDetailProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === "en" ? "en-US" : "ja-JP";
  const queryClient = useQueryClient();
  const { notifySessionExpired } = useAuthError();
  const { showToast } = useToast();
  const [metadataFieldErrors, setMetadataFieldErrors] = useState<FieldErrors>(
    {},
  );
  const {
    patchStory,
    isSaving: isPatchSaving,
    syncStoryUpdate,
  } = useStoryPatch(
    story.projectId,
    String(story.storyNumber),
    onStoryUpdated,
    {
      getOptimisticBaseStory: () => story,
      onSaved: onStoryChanged,
      onValidationError: ({ fieldErrors }) => {
        setMetadataFieldErrors((prev) => ({ ...prev, ...fieldErrors }));
      },
    },
  );
  const restoreStory = useStoryArchive(story, (restored) => {
    syncStoryUpdate(restored);
    onStoryUpdated?.(restored);
    onStoryChanged?.();
  });
  const { data: bootstrap } = useProjectBootstrap(story.projectId);
  const projectLabels = bootstrap?.projectLabels ?? [];
  const { user: viewer } = useCurrentUser();
  const memberOptionsResolved = useMemo(() => {
    const byId = new Map<string, ProjectMemberProfile>();
    for (const m of mentionCandidates) {
      if (!byId.has(m.id)) {
        byId.set(m.id, m);
      }
    }
    for (const m of bootstrap?.memberOptions ?? []) {
      byId.set(m.id, m);
    }
    return Array.from(byId.values());
  }, [mentionCandidates, bootstrap?.memberOptions]);

  const { story: detailedStory, isLoading: isStoryDetailLoading } =
    useStoryDetail(story.projectId, String(story.storyNumber));
  const resolvedStory = detailedStory ?? story;

  const {
    timeline,
    isLoading: isTimelineLoading,
    error: timelineError,
    refresh: refreshTimeline,
    loadMore: loadMoreTimeline,
    hasMore: hasMoreTimeline,
    isLoadingMore: isTimelineLoadingMore,
  } = useStoryTimeline(story.projectId, String(story.storyNumber));

  const [blockerStorySearch, setBlockerStorySearch] = useState("");
  const deferredBlockerSearch = useDeferredValue(blockerStorySearch.trim());

  const { data: pickerStories = [] } = useQuery({
    queryKey: storyQueryKeys.projectStoriesBlockerPicker(
      story.projectId,
      deferredBlockerSearch,
    ),
    queryFn: async (): Promise<Story[]> => {
      const response = await fetch(
        projectStoriesApiPath(story.projectId, {
          detail: "summary",
          limit: 200,
          order: "positionAsc",
          ...(deferredBlockerSearch ? { q: deferredBlockerSearch } : {}),
        }),
      );
      if (!response.ok) {
        throw new Error(await parseErrorMessage(response));
      }
      const data = (await response.json()) as { stories?: Story[] };
      return Array.isArray(data.stories) ? data.stories : [];
    },
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });

  const [commentBody, setCommentBody] = useState("");
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(
    null,
  );
  const readOnly = useProjectReadOnly();
  const isSaving = isPatchSaving;
  const locked = isPatchSaving || readOnly;
  const [selectedLabelIds, setSelectedLabelIds] = useState<string[]>([]);
  const [titleDraft, setTitleDraft] = useState(story.title);
  const [releaseDateDraft, setReleaseDateDraft] = useState(
    story.releaseDate ?? "",
  );

  const [selectedAttachmentFile, setSelectedAttachmentFile] =
    useState<File | null>(null);
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [deletingAttachmentId, setDeletingAttachmentId] = useState<
    string | null
  >(null);

  const [isUpdatingBlockers, setIsUpdatingBlockers] = useState(false);
  const [selectedBlockingStoryId, setSelectedBlockingStoryId] = useState("");
  const [selectedBlockedStoryId, setSelectedBlockedStoryId] = useState("");

  const selectableStatuses = listSelectableStoryStatuses();
  const pointScale =
    bootstrap?.project?.pointScale && bootstrap.project.pointScale.length > 0
      ? bootstrap.project.pointScale
      : [...FALLBACK_STORY_POINTS];
  const showPointEstimation = shouldShowPointEstimation(
    resolvedStory.type,
    bootstrap?.project?.estimateBugs ?? true,
    bootstrap?.project?.estimateChores ?? true,
  );

  const handleLabelsChange = useCallback(
    (labelIds: string[]) => {
      setSelectedLabelIds(labelIds);
      if (
        sameStringArray(
          labelIds,
          resolvedStory.labels.map((label) => label.id),
        )
      )
        return;
      void patchStory({ labelIds });
    },
    [patchStory, resolvedStory.labels],
  );

  const timelineGroups = useMemo(
    () => groupStoryTimelineEntriesByPostDate(timeline, locale),
    [timeline, locale],
  );

  const appliedDetailLabelIdsKey = useRef<string | undefined>(undefined);
  useEffect(() => {
    appliedDetailLabelIdsKey.current = undefined;
    setSelectedLabelIds(resolvedStory.labels.map((label) => label.id));
    setTitleDraft(resolvedStory.title);
    setMetadataFieldErrors({});
  }, [resolvedStory.id]);

  useEffect(() => {
    setReleaseDateDraft(resolvedStory.releaseDate ?? "");
  }, [resolvedStory.releaseDate]);

  const commitReleaseDate = () => {
    if (!releaseDateDraft) {
      setReleaseDateDraft(resolvedStory.releaseDate ?? "");
      return;
    }
    if (releaseDateDraft === resolvedStory.releaseDate) return;
    void patchStory({ releaseDate: releaseDateDraft });
  };

  // 一覧の summary は labelIds を持たないため、詳細取得後に届いた値を選択状態へ反映する。
  // 保存中に届いた値は、保存の完了後に反映する。
  const detailedLabelIdsKey = detailedStory?.labels
    .map((label) => label.id)
    .join(",");
  useEffect(() => {
    if (!detailedStory || isSaving) return;
    if (appliedDetailLabelIdsKey.current === detailedLabelIdsKey) return;
    appliedDetailLabelIdsKey.current = detailedLabelIdsKey;
    setSelectedLabelIds(detailedStory.labels.map((label) => label.id));
  }, [detailedLabelIdsKey, isSaving]);

  const attachmentsQuery = useQuery({
    queryKey: storyQueryKeys.storyAttachments(story.projectId, story.id),
    queryFn: async (): Promise<StoryAttachment[]> => {
      const response = await fetch(
        projectStoryAttachmentsApiPath(
          story.projectId,
          String(story.storyNumber),
        ),
      );
      if (isAuthError(response.status)) {
        notifySessionExpired();
        throw new Error(t("storyAccordion.detail.sessionExpired"));
      }
      if (isForbiddenError(response.status)) {
        throw new Error(await parseErrorMessage(response));
      }
      if (!response.ok) {
        throw new Error(await parseErrorMessage(response));
      }
      const data = (await response.json()) as {
        attachments?: StoryAttachment[];
      };
      return Array.isArray(data.attachments) ? data.attachments : [];
    },
    staleTime: 60_000,
  });

  const attachments = attachmentsQuery.data ?? [];
  const attachmentsError =
    attachmentsQuery.error instanceof Error
      ? attachmentsQuery.error.message
      : null;
  const isAttachmentsLoading =
    attachmentsQuery.isPending ||
    (attachmentsQuery.isFetching && !attachmentsQuery.data);

  const invalidateAttachments = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: storyQueryKeys.storyAttachments(story.projectId, story.id),
    });
  }, [queryClient, story.id, story.projectId]);

  const handleSaveDescription = useCallback(
    (value: string) => {
      void patchStory({ description: value });
    },
    [patchStory],
  );

  const uploadPastedImageToStory = useCallback(
    async (file: File): Promise<string | null> => {
      try {
        const formData = new FormData();
        formData.set("file", file);
        const response = await fetch(
          projectStoryAttachmentsApiPath(
            story.projectId,
            String(story.storyNumber),
          ),
          {
            method: "POST",
            body: formData,
          },
        );
        if (isAuthError(response.status)) {
          notifySessionExpired();
          return null;
        }
        if (!response.ok) {
          const message = await parseErrorMessage(response);
          showToast(
            "error",
            message || t("storyAccordion.attachments.imageUploadFailed"),
          );
          return null;
        }
        const data = (await response.json()) as {
          attachment?: StoryAttachment;
        };
        const attachmentId = data.attachment?.id;
        if (!attachmentId) {
          showToast("error", t("storyAccordion.attachments.imageUploadFailed"));
          return null;
        }
        showToast(
          "success",
          t("storyAccordion.attachments.imageUploadSuccess"),
        );
        invalidateAttachments();
        void refreshTimeline();
        onStoryChanged?.();
        return projectStoryAttachmentContentApiPath(
          story.projectId,
          String(story.storyNumber),
          attachmentId,
        );
      } catch {
        showToast("error", t("storyAccordion.attachments.imageUploadFailed"));
        return null;
      }
    },
    [
      story.projectId,
      story.id,
      notifySessionExpired,
      showToast,
      invalidateAttachments,
      refreshTimeline,
      onStoryChanged,
      t,
    ],
  );

  const handleUploadAttachment = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!selectedAttachmentFile) {
        return;
      }

      setIsUploadingAttachment(true);
      try {
        const formData = new FormData();
        formData.set("file", selectedAttachmentFile);

        const response = await fetch(
          projectStoryAttachmentsApiPath(
            story.projectId,
            String(story.storyNumber),
          ),
          {
            method: "POST",
            body: formData,
          },
        );

        if (isAuthError(response.status)) {
          notifySessionExpired();
          return;
        }
        if (isForbiddenError(response.status)) {
          showToast("error", await parseErrorMessage(response));
          return;
        }
        if (!response.ok) {
          showToast("error", await parseErrorMessage(response));
          return;
        }

        setSelectedAttachmentFile(null);
        showToast("success", t("storyAccordion.attachments.uploadSuccess"));
        invalidateAttachments();
        void refreshTimeline();
        onStoryChanged?.();
      } catch {
        showToast("error", t("storyAccordion.attachments.uploadFailed"));
      } finally {
        setIsUploadingAttachment(false);
      }
    },
    [
      notifySessionExpired,
      invalidateAttachments,
      refreshTimeline,
      selectedAttachmentFile,
      showToast,
      story.id,
      story.projectId,
      onStoryChanged,
      t,
    ],
  );

  const handleDeleteAttachment = useCallback(
    async (attachmentId: string) => {
      setDeletingAttachmentId(attachmentId);
      try {
        const response = await fetch(
          `${projectStoryAttachmentsApiPath(story.projectId, String(story.storyNumber))}/${attachmentId}`,
          {
            method: "DELETE",
          },
        );

        if (isAuthError(response.status)) {
          notifySessionExpired();
          return;
        }
        if (isForbiddenError(response.status)) {
          showToast("error", await parseErrorMessage(response));
          return;
        }
        if (!response.ok) {
          showToast("error", await parseErrorMessage(response));
          return;
        }

        showToast("success", t("storyAccordion.attachments.deleteSuccess"));
        invalidateAttachments();
        void refreshTimeline();
        onStoryChanged?.();
      } catch {
        showToast("error", t("storyAccordion.attachments.deleteFailed"));
      } finally {
        setDeletingAttachmentId(null);
      }
    },
    [
      notifySessionExpired,
      invalidateAttachments,
      refreshTimeline,
      showToast,
      story.id,
      story.projectId,
      onStoryChanged,
      t,
    ],
  );

  const updateBlocker = useCallback(
    async (
      method: "POST" | "DELETE",
      relation: "blockedBy" | "blocks",
      targetStoryId: string,
    ) => {
      if (!targetStoryId) {
        return;
      }

      setIsUpdatingBlockers(true);

      try {
        const response = await fetch(
          projectStoryBlockersApiPath(
            story.projectId,
            String(story.storyNumber),
          ),
          {
            method,
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              relation,
              targetStoryId,
            }),
          },
        );

        if (!response.ok) {
          if (isAuthError(response.status)) {
            notifySessionExpired();
            return;
          }
          showToast("error", await parseErrorMessage(response));
          return;
        }

        const data = (await response.json()) as {
          story: Story;
          relatedStory?: Story;
        };
        syncStoryUpdate(data.story);
        onStoryChanged?.();
        if (data.relatedStory) {
          queryClient.setQueryData(
            storyQueryKeys.storyDetail(
              data.relatedStory.projectId,
              String(data.relatedStory.storyNumber),
            ),
            data.relatedStory,
          );
          queryClient.setQueriesData<
            InfiniteData<PanelStoriesPage, number> | undefined
          >(
            {
              queryKey: storyQueryKeys.panelStoriesRoot(story.projectId),
            },
            (currentData) => {
              if (!currentData) {
                return currentData;
              }
              let changed = false;
              const nextPages = currentData.pages.map((page) => {
                let pageChanged = false;
                const nextStories = page.stories.map((candidate) => {
                  if (candidate.id === data.story.id) {
                    pageChanged = true;
                    changed = true;
                    return data.story;
                  }
                  if (candidate.id === data.relatedStory?.id) {
                    pageChanged = true;
                    changed = true;
                    return data.relatedStory;
                  }
                  return candidate;
                });
                if (!pageChanged) {
                  return page;
                }
                return {
                  ...page,
                  stories: nextStories,
                };
              });
              if (!changed) {
                return currentData;
              }
              return {
                ...currentData,
                pages: nextPages,
              };
            },
          );
        }
        void queryClient.invalidateQueries({
          queryKey: storyQueryKeys.panelStoriesRoot(story.projectId),
          refetchType: "active",
        });
        void refreshTimeline();
      } catch {
        showToast("error", t("storyAccordion.blockers.updateFailed"));
      } finally {
        setIsUpdatingBlockers(false);
      }
    },
    [
      notifySessionExpired,
      refreshTimeline,
      showToast,
      story.id,
      story.projectId,
      syncStoryUpdate,
      queryClient,
      onStoryChanged,
      t,
    ],
  );

  const availableStories = useMemo(() => {
    return pickerStories.filter((s) => s.id !== story.id);
  }, [pickerStories, story.id]);

  const availableBlockingStories = useMemo(() => {
    return availableStories.filter((s) => {
      return !resolvedStory.blockingStories?.some((rel) => rel.id === s.id);
    });
  }, [availableStories, resolvedStory.blockingStories]);

  const availableBlockedStories = useMemo(() => {
    return availableStories.filter((s) => {
      return !resolvedStory.blockedStories?.some((rel) => rel.id === s.id);
    });
  }, [availableStories, resolvedStory.blockedStories]);

  const handleSubmitComment = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!commentBody.trim()) return;
      const normalizedBody = convertLegacyMentionsToMentionLinks(
        commentBody,
        memberOptionsResolved,
      );

      setIsSubmittingComment(true);
      try {
        const response = await fetch(
          projectStoryCommentsApiPath(
            story.projectId,
            String(story.storyNumber),
          ),
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ body: normalizedBody }),
          },
        );
        if (isAuthError(response.status)) {
          notifySessionExpired();
          return;
        }
        if (!response.ok) {
          showToast("error", t("storyAccordion.timeline.postFailed"));
          return;
        }
        setCommentBody("");
        refreshTimeline();
        onStoryChanged?.();
      } catch {
        showToast("error", t("storyAccordion.timeline.postFailed"));
      } finally {
        setIsSubmittingComment(false);
      }
    },
    [
      commentBody,
      memberOptionsResolved,
      story.projectId,
      story.id,
      refreshTimeline,
      notifySessionExpired,
      showToast,
      onStoryChanged,
      t,
    ],
  );

  const handleUpdateComment = useCallback(
    async (commentId: string, body: string) => {
      const normalizedBody = convertLegacyMentionsToMentionLinks(
        body,
        memberOptionsResolved,
      );
      try {
        const response = await fetch(
          projectStoryCommentApiPath(
            story.projectId,
            String(story.storyNumber),
            commentId,
          ),
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ body: normalizedBody }),
          },
        );
        if (isAuthError(response.status)) {
          notifySessionExpired();
          return;
        }
        if (!response.ok) {
          showToast("error", t("storyAccordion.timeline.updateFailed"));
          return;
        }
        refreshTimeline();
        onStoryChanged?.();
      } catch {
        showToast("error", t("storyAccordion.timeline.updateFailed"));
      }
    },
    [
      story.projectId,
      story.id,
      memberOptionsResolved,
      refreshTimeline,
      notifySessionExpired,
      showToast,
      onStoryChanged,
      t,
    ],
  );

  const handleDeleteComment = useCallback(
    async (commentId: string) => {
      setDeletingCommentId(commentId);
      try {
        const response = await fetch(
          projectStoryCommentApiPath(
            story.projectId,
            String(story.storyNumber),
            commentId,
          ),
          {
            method: "DELETE",
          },
        );
        if (isAuthError(response.status)) {
          notifySessionExpired();
          return;
        }
        if (!response.ok) {
          showToast("error", t("storyAccordion.timeline.deleteFailed"));
          return;
        }
        refreshTimeline();
        onStoryChanged?.();
      } catch {
        showToast("error", t("storyAccordion.timeline.deleteFailed"));
      } finally {
        setDeletingCommentId((currentId) => {
          return currentId === commentId ? null : currentId;
        });
      }
    },
    [
      story.projectId,
      story.id,
      refreshTimeline,
      notifySessionExpired,
      showToast,
      onStoryChanged,
      t,
    ],
  );

  if (timelineError) {
    return (
      <div className="px-3 py-4 text-center text-xs text-red-700 dark:text-red-300">
        {timelineError}
      </div>
    );
  }

  const labelsError = metadataFieldErrors.labels ?? null;
  const storyPointError = metadataFieldErrors.storyPoint ?? null;
  const titleError = metadataFieldErrors.title ?? null;
  const reviewUrls = resolvedStory.reviewUrls ?? [];
  const workflowActions =
    showHeaderActions && !resolvedStory.archivedAt
      ? getWorkflowActions(
          resolvedStory.status,
          resolvedStory.storyPoint,
          resolvedStory.type,
          t("storyPanel.estimateRequired"),
        ).filter((action) => !unavailableStatuses?.includes(action.target))
      : [];
  const headerActions =
    showHeaderActions &&
    (workflowActions.length > 0 || reviewUrls.length > 0) ? (
      <div
        className="flex flex-wrap items-center gap-3"
        data-testid="story-detail-header-actions"
      >
        <StoryWorkflowActions
          story={resolvedStory}
          workflowActions={workflowActions}
          saving={isSaving}
          onStatusChange={(_, status) => void patchStory({ status })}
        />
        <ReviewUrlsIcon reviewUrls={reviewUrls} />
      </div>
    ) : null;

  if (resolvedStory.archivedAt) {
    return (
      <div className="space-y-3 px-3 pb-3 pt-2">
        {headerActions}
        <div className="flex items-center justify-between rounded border bg-gray-50 p-2 text-sm">
          <span>{t("storyAccordion.detail.archived")}</span>
          <Button
            variant="secondary"
            size="compact"
            type="button"
            disabled={readOnly}
            onClick={() => {
              void restoreStory(false).catch(() =>
                showToast("error", t("storyAccordion.detail.restoreFailed")),
              );
            }}
          >
            {t("storyAccordion.detail.restore")}
          </Button>
        </div>
        <p className="font-medium">{resolvedStory.title}</p>
        <p className="text-sm">
          {t("storyAccordion.detail.status")}:{" "}
          {t(`storyAccordion.status.options.${resolvedStory.status}`)}
        </p>
        <p className="text-sm">
          {t("storyAccordion.detail.points")}:{" "}
          {resolvedStory.storyPoint ?? t("storyAccordion.detail.unset")}
        </p>
        <p className="text-sm">
          {t("storyAccordion.detail.labels")}:{" "}
          {resolvedStory.labels.map((label) => label.name).join(", ") || "—"}
        </p>
        <p className="text-sm">
          {t("storyAccordion.subHeader.owners")}:{" "}
          {resolvedStory.ownerIds.length === 0
            ? "—"
            : resolvedStory.ownerIds.map((id) => (
                <ActorLabel
                  key={id}
                  member={memberOptionsResolved.find(
                    (member) => member.id === id,
                  )}
                  actorName={id}
                />
              ))}
        </p>
        <p className="text-sm">
          {t("storyAccordion.subHeader.requester")}:{" "}
          {resolvedStory.requesterId ? (
            <ActorLabel
              member={memberOptionsResolved.find(
                (member) => member.id === resolvedStory.requesterId,
              )}
              actorName={resolvedStory.requesterId}
            />
          ) : (
            "—"
          )}
        </p>
        <MarkdownPreview content={resolvedStory.description} />
        <h4 className="text-base font-semibold">
          {t("storyAccordion.attachments.title")}
        </h4>
        <ul>
          {attachments.map((attachment) => (
            <li key={attachment.id}>
              <a
                className="ui-link ui-focus ui-hit-target inline-flex items-center"
                href={projectStoryAttachmentContentApiPath(
                  story.projectId,
                  String(story.storyNumber),
                  attachment.id,
                )}
              >
                {attachment.fileName}
              </a>
            </li>
          ))}
        </ul>
        <h4 className="text-base font-semibold">
          {t("storyAccordion.blockers.title")}
        </h4>
        <p className="text-sm">
          {t("storyAccordion.blockers.blockingThisStory")}:{" "}
          {(resolvedStory.blockingStories ?? [])
            .map((item) => `#${item.storyNumber} ${item.title}`)
            .join(", ") || "—"}
        </p>
        <p className="text-sm">
          {t("storyAccordion.blockers.blockedByThisStory")}:{" "}
          {(resolvedStory.blockedStories ?? [])
            .map((item) => `#${item.storyNumber} ${item.title}`)
            .join(", ") || "—"}
        </p>
        <h4 className="text-base font-semibold">
          {t("storyAccordion.timeline.title")}
        </h4>
        <ul>
          {timeline.map((entry) => (
            <li key={entry.id}>
              <ActorLabel
                member={memberOptionsResolved.find((member) =>
                  userIdsEqual(member.id, entry.actorUserId),
                )}
                actorName={entry.actorName}
                agentName={entry.agentName}
                apiKeyName={entry.apiKeyName}
                actorChannel={entry.actorChannel}
              />
              <MarkdownPreview
                content={
                  entry.entryType === "comment"
                    ? entry.body
                    : formatStoryTimelineSummary(entry, locale)
                }
              />
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="space-y-3 px-3 pb-3 pt-2">
      {headerActions}
      <StoryDecisionsSection
        projectId={story.projectId}
        storyNumber={story.storyNumber}
      />

      <form
        className="space-y-1"
        onSubmit={(event) => {
          event.preventDefault();
          const trimmedTitle = titleDraft.trim();
          if (!trimmedTitle || trimmedTitle === resolvedStory.title) {
            setTitleDraft(resolvedStory.title);
            return;
          }
          void patchStory({ title: trimmedTitle });
        }}
      >
        <label
          htmlFor={`story-title-${story.id}`}
          className="text-xs font-medium text-gray-500 dark:text-slate-300"
        >
          {t("storyAccordion.detail.title")}
        </label>
        <div className="flex items-center gap-2">
          <input
            id={`story-title-${story.id}`}
            value={titleDraft}
            disabled={locked}
            onChange={(event) => setTitleDraft(event.target.value)}
            className={`min-w-0 flex-1 ${fieldClass}`}
          />
          <Button
            size="compact"
            type="submit"
            disabled={
              locked ||
              titleDraft.trim().length === 0 ||
              titleDraft.trim() === resolvedStory.title
            }
          >
            {t("storyAccordion.detail.save")}
          </Button>
        </div>
        {titleError ? (
          <p className="text-xs text-red-700 dark:text-red-300" role="alert">
            {titleError}
          </p>
        ) : null}
      </form>

      <div className="flex min-w-0 items-center gap-2">
        <label
          htmlFor={`story-status-${story.id}`}
          className="shrink-0 text-xs font-medium text-gray-500 dark:text-slate-300"
        >
          {t("storyAccordion.detail.status")}
        </label>
        <select
          id={`story-status-${story.id}`}
          className={`min-w-0 flex-1 ${fieldClass}`}
          value={resolvedStory.status}
          disabled={locked}
          onChange={(event) => {
            void patchStory({
              status: event.target.value as StoryStatus,
            });
          }}
        >
          {selectableStatuses.map((status) => (
            <option
              key={status}
              value={status}
              disabled={unavailableStatuses?.includes(status)}
            >
              {t(`storyAccordion.status.options.${status}`)}
            </option>
          ))}
        </select>
      </div>

      {resolvedStory.type === "release" ? (
        <div
          className="flex min-w-0 items-center gap-2 text-xs"
          onBlur={(event) => {
            if (
              event.currentTarget.contains(event.relatedTarget as Node | null)
            )
              return;
            commitReleaseDate();
          }}
        >
          <label
            htmlFor={`story-release-date-${story.id}`}
            className="shrink-0 font-medium text-gray-500 dark:text-slate-300"
          >
            {t("storyAccordion.detail.releaseDate")}
          </label>
          <input
            id={`story-release-date-${story.id}`}
            type="date"
            className={`min-w-0 ${fieldClass}`}
            value={releaseDateDraft}
            disabled={locked}
            onChange={(event) => setReleaseDateDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") commitReleaseDate();
            }}
          />
          <Button
            variant="secondary"
            size="compact"
            type="button"
            disabled={locked || !resolvedStory.releaseDate}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setReleaseDateDraft("");
              void patchStory({ releaseDate: null });
            }}
          >
            {t("storyAccordion.detail.clearReleaseDate")}
          </Button>
        </div>
      ) : null}

      <div className="flex min-w-0 items-center gap-2 text-xs">
        <span className="shrink-0 font-medium text-gray-500 dark:text-slate-300">
          {t("storyAccordion.detail.labels")}
        </span>
        <LabelMultiSelect
          projectId={story.projectId}
          selectedLabelIds={selectedLabelIds}
          projectLabels={projectLabels}
          disabled={locked}
          onSelectedLabelIdsChange={handleLabelsChange}
        />
      </div>

      {labelsError ? (
        <p className="text-xs text-red-700 dark:text-red-300" role="alert">
          {labelsError}
        </p>
      ) : null}

      {showPointEstimation ? (
        <div className="flex min-w-0 items-center gap-2">
          <label
            htmlFor={`story-point-${story.id}`}
            className="shrink-0 text-xs font-medium text-gray-500 dark:text-slate-300"
          >
            {t("storyAccordion.detail.points")}
          </label>
          <select
            id={`story-point-${story.id}`}
            className={`min-w-0 flex-1 ${fieldClass}`}
            value={
              resolvedStory.storyPoint == null ? "" : resolvedStory.storyPoint
            }
            disabled={locked}
            onChange={(event) => {
              const next =
                event.target.value === "" ? null : Number(event.target.value);
              if (next === resolvedStory.storyPoint) return;
              void patchStory({ storyPoint: next });
            }}
          >
            <option value="">{t("storyAccordion.detail.unset")}</option>
            {pointScale.map((point) => (
              <option key={point} value={point}>
                {point}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {storyPointError ? (
        <p className="text-xs text-red-700 dark:text-red-300" role="alert">
          {storyPointError}
        </p>
      ) : null}

      <div>
        <h4 className="text-xs font-medium text-gray-500 dark:text-slate-300">
          {t("storyAccordion.detail.description")}
        </h4>
        <EditableMarkdown
          value={resolvedStory.description}
          onSave={handleSaveDescription}
          mentionCandidates={memberOptionsResolved}
          placeholder={t("storyAccordion.detail.descriptionPlaceholder")}
          uploadPastedImage={uploadPastedImageToStory}
          disabled={readOnly}
        />
        {isStoryDetailLoading ? (
          <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">
            {t("storyAccordion.detail.detailLoading")}
          </p>
        ) : null}
      </div>

      <StoryAccordionAttachmentsSection
        storyId={story.id}
        projectId={story.projectId}
        attachments={attachments}
        attachmentsError={attachmentsError}
        isAttachmentsLoading={isAttachmentsLoading}
        selectedAttachmentFile={selectedAttachmentFile}
        onAttachmentFileChange={setSelectedAttachmentFile}
        isUploadingAttachment={isUploadingAttachment}
        readOnly={readOnly}
        onUploadSubmit={handleUploadAttachment}
        deletingAttachmentId={deletingAttachmentId}
        onDeleteAttachment={handleDeleteAttachment}
      />

      <StoryAccordionBlockersSection
        storyId={story.id}
        resolvedStory={resolvedStory}
        blockerStorySearch={blockerStorySearch}
        onBlockerStorySearchChange={setBlockerStorySearch}
        isUpdatingBlockers={isUpdatingBlockers || readOnly}
        selectedBlockingStoryId={selectedBlockingStoryId}
        onSelectedBlockingStoryIdChange={setSelectedBlockingStoryId}
        selectedBlockedStoryId={selectedBlockedStoryId}
        onSelectedBlockedStoryIdChange={setSelectedBlockedStoryId}
        availableBlockingStories={availableBlockingStories}
        availableBlockedStories={availableBlockedStories}
        onUpdateBlocker={updateBlocker}
      />

      <section className="mt-6" aria-labelledby={`story-timeline-${story.id}`}>
        <div className="flex items-center justify-between gap-2">
          <h4
            id={`story-timeline-${story.id}`}
            className="text-base font-semibold text-gray-700 dark:text-slate-200"
          >
            {t("storyAccordion.timeline.title")}
          </h4>
        </div>
        {hasMoreTimeline ? (
          <div className="mt-1">
            <Button
              variant="secondary"
              size="compact"
              type="button"
              disabled={isTimelineLoadingMore}
              onClick={() => {
                loadMoreTimeline();
              }}
            >
              {isTimelineLoadingMore
                ? t("storyAccordion.timeline.loading")
                : t("storyAccordion.timeline.loadMore")}
            </Button>
          </div>
        ) : null}
        {isTimelineLoading ? (
          <LoadingSkeleton
            label={t("storyAccordion.timeline.loading")}
            className="mt-2"
          >
            <SkeletonList rows={2} />
          </LoadingSkeleton>
        ) : null}
        {timeline.length === 0 && !isTimelineLoading ? (
          <p className="mt-1 text-xs text-gray-500">
            {t("storyAccordion.timeline.empty")}
          </p>
        ) : null}
        {timelineGroups.length > 0 ? (
          <div className="mt-2 space-y-4">
            {timelineGroups.map((group) => (
              <div key={group.dateKey}>
                <h5 className="mb-2 border-b border-gray-100 pb-1 text-xs font-semibold text-gray-600 dark:border-slate-700 dark:text-slate-300">
                  {group.dateLabel}
                </h5>
                <ul className="space-y-2">
                  {group.entries.map((entry) =>
                    entry.entryType === "activity" ? (
                      <li
                        key={`${entry.entryType}-${entry.id}`}
                        className="rounded border border-gray-100 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-slate-900"
                      >
                        <div className="mb-1 flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1 text-xs font-medium text-gray-600 dark:text-slate-300">
                            <ActorLabel
                              member={memberOptionsResolved.find((m) =>
                                userIdsEqual(m.id, entry.actorUserId),
                              )}
                              actorName={entry.actorName}
                              agentName={entry.agentName}
                              apiKeyName={entry.apiKeyName}
                              actorChannel={entry.actorChannel}
                            />
                          </span>
                          <span className="shrink-0 text-xs text-gray-500 dark:text-slate-400">
                            {new Date(entry.createdAt).toLocaleTimeString(
                              locale,
                              { hour: "2-digit", minute: "2-digit" },
                            )}
                          </span>
                        </div>
                        <CollapsibleTimelineContent>
                          <MarkdownPreview
                            content={formatStoryTimelineSummary(entry, locale)}
                            className="prose-p:my-1 prose-headings:my-1"
                          />
                        </CollapsibleTimelineContent>
                      </li>
                    ) : (
                      <li key={`${entry.entryType}-${entry.id}`}>
                        <CommentItem
                          comment={entry}
                          actorProfile={memberOptionsResolved.find((m) =>
                            userIdsEqual(m.id, entry.actorUserId),
                          )}
                          mentionCandidates={memberOptionsResolved}
                          uploadPastedImage={uploadPastedImageToStory}
                          canMutateComment={
                            !readOnly &&
                            userIdsEqual(viewer?.id, entry.actorUserId)
                          }
                          onSave={(body) => {
                            void handleUpdateComment(entry.id, body);
                          }}
                          onDelete={() => {
                            void handleDeleteComment(entry.id);
                          }}
                          isDeleting={deletingCommentId === entry.id}
                        />
                      </li>
                    ),
                  )}
                </ul>
              </div>
            ))}
          </div>
        ) : null}

        <form
          onSubmit={(e) => {
            void handleSubmitComment(e);
          }}
          className="mt-3"
        >
          <RichTextEditor
            value={commentBody}
            mentionCandidates={memberOptionsResolved}
            placeholder={t("storyAccordion.timeline.commentPlaceholder")}
            minHeightClassName="min-h-20"
            disabled={readOnly}
            onChange={setCommentBody}
            uploadPastedImage={uploadPastedImageToStory}
          />
          <div className="mt-1 flex justify-end">
            <Button
              size="compact"
              type="submit"
              disabled={!commentBody.trim() || isSubmittingComment || readOnly}
            >
              {isSubmittingComment
                ? t("storyAccordion.timeline.posting")
                : t("storyAccordion.timeline.post")}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}

function CollapsibleTimelineContent({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  return (
    <div>
      <div className={`relative ${expanded ? "" : "max-h-24 overflow-hidden"}`}>
        {children}
        {!expanded && (
          <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-8 bg-gradient-to-t from-[var(--color-surface)] to-transparent" />
        )}
      </div>
      <Button
        variant="ghost"
        size="compact"
        className="mt-1"
        type="button"
        onClick={() => setExpanded((v) => !v)}
      >
        {expanded
          ? t("storyAccordion.timeline.collapse")
          : t("storyAccordion.timeline.expand")}
      </Button>
    </div>
  );
}

type CommentItemProps = {
  comment: StoryTimelineCommentEntry;
  actorProfile?: ProjectMemberProfile;
  mentionCandidates: ProjectMemberProfile[];
  uploadPastedImage?: (file: File) => Promise<string | null>;
  canMutateComment: boolean;
  onSave: (body: string) => void;
  onDelete: () => void;
  isDeleting: boolean;
};

const CommentItem = memo(function CommentItem({
  comment,
  actorProfile,
  mentionCandidates,
  uploadPastedImage,
  canMutateComment,
  onSave,
  onDelete,
  isDeleting,
}: CommentItemProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === "en" ? "en-US" : "ja-JP";
  const [editing, setEditing] = useState(false);
  return (
    <div className="rounded border border-gray-100 p-2 dark:border-slate-700">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1 text-xs font-medium text-gray-600 dark:text-slate-300">
          <ActorLabel
            member={actorProfile}
            actorName={comment.actorName}
            agentName={comment.agentName}
            apiKeyName={comment.apiKeyName}
            actorChannel={comment.actorChannel}
          />
        </span>
        <span className="shrink-0 text-xs text-gray-500 dark:text-slate-400">
          {new Date(comment.createdAt).toLocaleTimeString(locale, {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </span>
      </div>
      {editing ? (
        <EditableMarkdown
          value={comment.body}
          onSave={(body) => {
            onSave(body);
            setEditing(false);
          }}
          mentionCandidates={mentionCandidates}
          uploadPastedImage={uploadPastedImage}
          placeholder={t("storyAccordion.timeline.commentPlaceholder")}
          disabled={!canMutateComment}
        />
      ) : (
        <MarkdownPreview
          content={convertLegacyMentionsToMentionLinks(
            comment.body,
            mentionCandidates,
          )}
          className="prose-p:my-1 prose-headings:my-1"
        />
      )}
      {canMutateComment ? (
        <div className="mt-2 flex justify-end gap-2">
          {editing ? (
            <Button
              variant="ghost"
              size="compact"
              type="button"
              onClick={() => setEditing(false)}
            >
              {t("storyAccordion.timeline.close")}
            </Button>
          ) : (
            <Button
              variant="secondary"
              size="compact"
              type="button"
              onClick={() => setEditing(true)}
            >
              {t("storyAccordion.timeline.edit")}
            </Button>
          )}
          <Button
            variant="danger"
            size="compact"
            type="button"
            onClick={onDelete}
            disabled={isDeleting}
          >
            {isDeleting
              ? t("storyAccordion.timeline.deleting")
              : t("storyAccordion.timeline.delete")}
          </Button>
        </div>
      ) : null}
    </div>
  );
});

export const StoryAccordionDetail = memo(StoryAccordionDetailComponent);
