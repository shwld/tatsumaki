import { Button } from "./ui/button";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  BookOpen,
  Bug,
  ChevronDown,
  ChevronUp,
  Link2,
  Link2Off,
  Settings,
  Tag,
  Loader2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { ReviewUrlsIcon } from "./review-urls-icon";
import { useDroppable } from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import { PANEL_LABELS, type PanelType } from "../lib/panel-visibility";
import {
  calculateTotalPoints,
  groupStoriesByIteration,
} from "../lib/story-panel-grouping";
import { useProjectReadOnly } from "../contexts/project-usage-context";
import { projectStoryDetailPath } from "../lib/story-routes";
import { useToast } from "../contexts/toast-context";
import type { PanelHeaderDragProps } from "../hooks/use-panel-header-drag";
import { useIsStorySaving } from "../contexts/saving-stories-context";
import { useStoryDragState } from "../contexts/story-drag-context";
import { MOTION, usePrefersReducedMotion } from "../lib/motion";
import { useStoryPatch } from "../hooks/use-story-patch";
import { shouldShowPointEstimation } from "../lib/story-estimation";
import { getWorkflowActions } from "../lib/story-status";
import type { Iteration } from "../types/iteration";
import type { IterationStartDay, SprintDuration } from "../types/project";
import type { ProjectLabel } from "../types/project-label";
import {
  DEFAULT_STORY_POINTS,
  STORY_TYPES,
  type Story,
  type StoryPoint,
  type StoryStatus,
  type StoryType,
} from "../types/story";
import { StoryLabelChips } from "./story-label-chips";
import { StoryTitleEditPopoverFields } from "./story-title-edit-popover-fields";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { LoadingSkeleton, SkeletonStoryRows } from "./loading-skeleton";

export type StoryInlineEditContext = {
  onStoryUpdated: (story: Story) => void;
  pointScale: StoryPoint[];
  estimateBugs: boolean;
  estimateChores: boolean;
};

const CARD_EDIT_TYPES = STORY_TYPES.filter((t) => t !== "release");

function StorySavingMark({ storyId }: { storyId: string }) {
  const { t } = useTranslation();
  if (!useIsStorySaving(storyId)) return null;
  return (
    <span
      className="inline-flex shrink-0 align-middle text-gray-500"
      title={t("storyPanel.saving")}
      data-testid={`story-saving-${storyId}`}
    >
      <Loader2
        className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none"
        aria-hidden
      />
      <span className="sr-only">{t("storyPanel.saving")}</span>
    </span>
  );
}

const StoryCardWorkflowActions = memo(function StoryCardWorkflowActions({
  story,
  workflowActions,
  onStatusChange,
}: {
  story: Story;
  workflowActions: ReturnType<typeof getWorkflowActions>;
  onStatusChange: (story: Story, status: StoryStatus) => void;
}) {
  const readOnly = useProjectReadOnly();
  return (
    <>
      {workflowActions.map((action) => (
        <Button
          key={action.target}
          size="compact"
          variant={action.variant}
          className="max-w-full shrink-0 wrap-anywhere"
          disabled={action.disabled || readOnly}
          title={action.disabledReason ?? undefined}
          onClick={() => onStatusChange(story, action.target)}
        >
          {action.label}
        </Button>
      ))}
    </>
  );
});

type StoryCardStatusTone = {
  card: string;
  cardBorder: string;
  cardBorderExpanded: string;
};

const PENDING_ACCEPTANCE_STORY_CARD_TONE: StoryCardStatusTone = {
  card: "bg-amber-50 story-tone-pending-acceptance",
  cardBorder: "border-amber-200",
  cardBorderExpanded: "border-amber-400",
};

const STORY_CARD_STATUS_TONES: Partial<
  Record<StoryStatus, StoryCardStatusTone>
> = {
  Started: {
    card: "bg-sky-50 story-tone-started",
    cardBorder: "border-sky-200",
    cardBorderExpanded: "border-sky-400",
  },
  Finished: PENDING_ACCEPTANCE_STORY_CARD_TONE,
  Delivered: PENDING_ACCEPTANCE_STORY_CARD_TONE,
  Rejected: PENDING_ACCEPTANCE_STORY_CARD_TONE,
  Accepted: {
    card: "bg-emerald-50",
    cardBorder: "border-emerald-200",
    cardBorderExpanded: "border-emerald-400",
  },
};

const DEFAULT_STORY_CARD_STATUS_TONE: StoryCardStatusTone = {
  card: "bg-white",
  cardBorder: "border-gray-200",
  cardBorderExpanded: "border-blue-400",
};

function getStoryCardStatusTone(status: StoryStatus) {
  return STORY_CARD_STATUS_TONES[status] ?? DEFAULT_STORY_CARD_STATUS_TONE;
}

function shouldIgnoreHeaderToggleClick(target: EventTarget | null): boolean {
  /** Lucide icons render as SVG (`SVGElement`); clicks must still resolve `closest("button")`. */
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest("a, button, input, select, textarea, label"));
}

type StoryCardProps = {
  story: Story;
  isExpanded?: boolean;
  onToggleExpand?: (storyId: string) => void;
  selectedStoryIds?: Set<string>;
  onStatusChange?: (story: Story, targetStatus: StoryStatus) => void;
  onSelect?: (storyId: string, selected: boolean) => void;
  dragHandleProps?: Record<string, unknown>;
  expandedContent?: ReactNode;
  subHeaderContent?: ReactNode;
  storyInlineEdit?: StoryInlineEditContext | null;
  projectLabels?: ProjectLabel[];
  showLabels?: boolean;
  /** Tailwind `top-*` when not using `--story-sticky-offset` (Icebox uses `top-0`). */
  stickyHeaderTopClassName?: string;
  /** When true, sticky header uses `style={{ top: "var(--story-sticky-offset)" }}` from the parent iteration `<section>`. */
  stickyHeaderTopUsesIterationCssVar?: boolean;
};

const STORY_TYPE_ICONS = {
  feature: <BookOpen className="h-3.5 w-3.5" />,
  bug: <Bug className="h-3.5 w-3.5" />,
  chore: <Settings className="h-3.5 w-3.5" />,
  release: <Tag className="h-3.5 w-3.5" />,
} as const;

/** Sticky z-order inside panel: panel chrome → sprint row → story accordion (only the latter two share one scroll body). */
const Z_PANEL_HEADER_STICKY = "z-30";
const Z_ITERATION_ROW_STICKY = "z-20";
const Z_STORY_CARD_HEADER_STICKY = "z-10";
const Z_DROP_INSERT_LINE = "z-[15]";

const StoryBlockStateBadges = memo(function StoryBlockStateBadges({
  story,
}: {
  story: Story;
}) {
  const { t } = useTranslation();
  if (!story.isBlocked && !story.isBlocking && !story.isAwaitingDecision) {
    return null;
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      {story.isAwaitingDecision ? (
        <span className="rounded border border-amber-600 px-1 text-[10px] leading-4 font-medium whitespace-nowrap text-amber-700 dark:text-amber-300">
          {t("decisionCard.awaiting")}
        </span>
      ) : null}
      {story.isBlocked ? (
        <span
          className="inline-flex text-red-500"
          title={t("storyPanel.blocked")}
          aria-label={t("storyPanel.blocked")}
        >
          <Link2Off className="h-3.5 w-3.5" />
        </span>
      ) : null}
      {story.isBlocking ? (
        <span
          className="inline-flex text-amber-500"
          title={t("storyPanel.blocking")}
          aria-label={t("storyPanel.blocking")}
        >
          <Link2 className="h-3.5 w-3.5" />
        </span>
      ) : null}
    </span>
  );
});

async function copyStoryUrlToClipboard(story: {
  projectId: string;
  storyNumber: number;
}) {
  if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
    throw new Error("Clipboard API is unavailable");
  }
  await navigator.clipboard.writeText(
    `${window.location.origin}${projectStoryDetailPath(
      story.projectId,
      String(story.storyNumber),
    )}`,
  );
}

const StoryCardRelease = memo(function StoryCardRelease({
  story,
  onToggleExpand,
  dragHandleProps,
  expandedContent,
}: Pick<
  StoryCardProps,
  "story" | "onToggleExpand" | "dragHandleProps" | "expandedContent"
>) {
  const { t } = useTranslation();
  return (
    <div
      className="rounded border border-purple-300 bg-purple-50 px-3 py-1.5 dark:border-purple-700 dark:bg-purple-950/30"
      data-testid={`panel-story-${story.id}`}
    >
      <div className="flex items-center gap-2">
        {dragHandleProps ? (
          <button
            type="button"
            aria-label={`Reorder ${story.title}`}
            className="ui-focus ui-hit-target inline-flex h-5 w-5 shrink-0 cursor-grab touch-none select-none items-center justify-center text-purple-400 hover:text-purple-600 active:cursor-grabbing dark:text-purple-300 dark:hover:text-purple-200"
            {...dragHandleProps}
          >
            :::
          </button>
        ) : null}
        <span className="flex items-center gap-1 text-sm font-medium text-purple-700 dark:text-purple-200">
          <Tag className="h-3.5 w-3.5 shrink-0" />
          {story.title}
        </span>
        {story.releaseDate ? (
          <span className="text-xs text-purple-500 dark:text-purple-300">
            ({story.releaseDate})
          </span>
        ) : null}
        <ReviewUrlsIcon reviewUrls={story.reviewUrls} />
        <button
          type="button"
          className="ui-focus ui-hit-target ml-auto rounded border border-purple-300 bg-white px-2 py-0.5 text-xs text-purple-700 hover:bg-purple-50 dark:border-purple-500 dark:bg-slate-900 dark:text-purple-200 dark:hover:bg-purple-900/40"
          onClick={() => onToggleExpand?.(story.id)}
          aria-label={t("storyPanel.editReleaseMarker")}
        >
          {t("storyPanel.details")}
        </button>
      </div>
      {expandedContent ? (
        <div className="mt-1 border-t border-purple-200 pt-1 dark:border-purple-800">
          {expandedContent}
        </div>
      ) : null}
    </div>
  );
});

const StoryCardAccepted = memo(function StoryCardAccepted({
  story,
  isExpanded = false,
  onToggleExpand,
  expandedContent,
  subHeaderContent,
  projectLabels,
  showLabels = false,
  stickyHeaderTopClassName = "top-0",
  stickyHeaderTopUsesIterationCssVar = false,
}: Omit<
  StoryCardProps,
  | "storyInlineEdit"
  | "selectedStoryIds"
  | "onStatusChange"
  | "onSelect"
  | "dragHandleProps"
>) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const handleHeaderClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      if (shouldIgnoreHeaderToggleClick(e.target)) return;
      onToggleExpand?.(story.id);
    },
    [onToggleExpand, story.id],
  );

  const handleHeaderKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      onToggleExpand?.(story.id);
    },
    [onToggleExpand, story.id],
  );

  const statusTone = getStoryCardStatusTone(story.status);

  return (
    <div
      className={`rounded-md border shadow-sm ${statusTone.card} ${
        isExpanded
          ? `${statusTone.cardBorderExpanded} shadow`
          : `${statusTone.cardBorder} hover:border-emerald-300 hover:shadow`
      }`}
      data-testid={`panel-story-${story.id}`}
    >
      <div
        className={`sticky ${Z_STORY_CARD_HEADER_STICKY} rounded-t-md ${stickyHeaderTopClassName} ${statusTone.card}`}
        style={
          stickyHeaderTopUsesIterationCssVar
            ? ({
                top: "var(--story-sticky-offset)",
              } satisfies CSSProperties)
            : undefined
        }
      >
        <div
          className="ui-focus cursor-pointer px-3 py-2 outline-offset-[-2px]"
          role="button"
          tabIndex={0}
          aria-expanded={isExpanded}
          onClick={handleHeaderClick}
          onKeyDown={handleHeaderKeyDown}
        >
          <div
            className="min-w-0 whitespace-normal break-words text-sm font-semibold text-gray-900"
            data-testid={`story-header-accepted-meta-${story.id}`}
          >
            <span
              className="mr-2 inline-flex align-middle text-gray-500"
              title={story.type}
            >
              {STORY_TYPE_ICONS[story.type]}
            </span>
            <span className="mr-2 inline rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-600 align-middle">
              {story.storyPoint === null ? "\u2014" : story.storyPoint}
            </span>
            {story.reviewUrls?.length ? (
              <span className="mr-2 inline-flex align-middle">
                <ReviewUrlsIcon reviewUrls={story.reviewUrls} />
              </span>
            ) : null}
            <button
              type="button"
              className="ui-focus ui-hit-target mr-1.5 inline rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-600 hover:bg-gray-200 align-middle"
              aria-label={t("storyPanel.copyStoryUrl", {
                storyNumber: story.storyNumber,
              })}
              onClick={(event) => {
                event.stopPropagation();
                void copyStoryUrlToClipboard(story)
                  .then(() => {
                    showToast("success", t("storyPanel.copyUrlSuccess"));
                  })
                  .catch(() => {
                    showToast("error", t("storyPanel.copyUrlFailed"));
                  });
              }}
            >
              #{story.storyNumber}
            </button>
            <span
              className="whitespace-normal break-words"
              data-testid={`story-header-title-row-${story.id}`}
            >
              {story.title}
            </span>
            <span className="ml-2 inline-flex align-middle">
              <StoryBlockStateBadges story={story} />
              <StorySavingMark storyId={story.id} />
            </span>
          </div>
          {showLabels ? (
            <StoryLabelChips
              labels={story.labels}
              projectLabels={projectLabels}
            />
          ) : null}
        </div>
        {isExpanded && subHeaderContent ? (
          <div className="border-t border-gray-100">{subHeaderContent}</div>
        ) : null}
      </div>

      <div
        className={`grid transition-[grid-template-rows,opacity] duration-(--motion-standard) ease-(--ease-out) motion-reduce:transition-opacity ${
          isExpanded
            ? "grid-rows-[1fr] opacity-100"
            : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="overflow-hidden">
          {expandedContent ? (
            <div className="border-t border-gray-200">{expandedContent}</div>
          ) : null}
        </div>
      </div>
    </div>
  );
});

const StoryCardStaticMeta = memo(function StoryCardStaticMeta({
  story,
  isExpanded = false,
  onToggleExpand,
  selectedStoryIds,
  onStatusChange,
  onSelect,
  dragHandleProps,
  expandedContent,
  subHeaderContent,
  projectLabels,
  showLabels = false,
  stickyHeaderTopClassName = "top-0",
  stickyHeaderTopUsesIterationCssVar = false,
}: Omit<StoryCardProps, "storyInlineEdit">) {
  const { t } = useTranslation();
  const workflowActions = getWorkflowActions(
    story.status,
    story.storyPoint,
    story.type,
    t("storyPanel.estimateRequired"),
  );
  const isSelected = selectedStoryIds?.has(story.id) ?? false;
  const statusTone = getStoryCardStatusTone(story.status);

  const handleHeaderClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      if (shouldIgnoreHeaderToggleClick(e.target)) return;
      onToggleExpand?.(story.id);
    },
    [onToggleExpand, story.id],
  );

  const handleHeaderKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      onToggleExpand?.(story.id);
    },
    [onToggleExpand, story.id],
  );

  return (
    <div
      className={`rounded-md border shadow-sm ${statusTone.card} ${
        isExpanded
          ? `${statusTone.cardBorderExpanded} story-tone-expanded shadow`
          : `${statusTone.cardBorder} hover:border-blue-300 hover:shadow`
      }`}
      data-testid={`panel-story-${story.id}`}
    >
      <div
        className={`sticky ${Z_STORY_CARD_HEADER_STICKY} rounded-t-md ${stickyHeaderTopClassName} ${statusTone.card}`}
        style={
          stickyHeaderTopUsesIterationCssVar
            ? ({
                top: "var(--story-sticky-offset)",
              } satisfies CSSProperties)
            : undefined
        }
      >
        <div
          className="ui-focus cursor-pointer px-3 py-2 outline-offset-[-2px]"
          role="button"
          tabIndex={0}
          aria-expanded={isExpanded}
          onClick={handleHeaderClick}
          onKeyDown={handleHeaderKeyDown}
        >
          <div className="flex flex-wrap items-center gap-2">
            {onSelect ? (
              <input
                type="checkbox"
                checked={isSelected}
                onChange={(e) => onSelect(story.id, e.target.checked)}
                className="ui-field ui-focus ui-hit-target h-3.5 w-3.5"
                aria-label={t("storyPanel.selectStory", {
                  title: story.title,
                })}
              />
            ) : null}
            {dragHandleProps ? (
              <button
                type="button"
                aria-label={`Reorder ${story.title}`}
                className="ui-focus ui-hit-target inline-flex h-5 w-5 shrink-0 cursor-grab touch-none select-none items-center justify-center text-gray-400 hover:text-gray-600 active:cursor-grabbing"
                {...dragHandleProps}
              >
                :::
              </button>
            ) : null}
            <span className="shrink-0 text-gray-500" title={story.type}>
              {STORY_TYPE_ICONS[story.type]}
            </span>
            <span className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-600">
              {story.storyPoint === null ? "\u2014" : story.storyPoint}
            </span>
            {workflowActions.length > 0 && onStatusChange ? (
              <StoryCardWorkflowActions
                story={story}
                workflowActions={workflowActions}
                onStatusChange={onStatusChange}
              />
            ) : null}
            <ReviewUrlsIcon reviewUrls={story.reviewUrls} />
            <StorySavingMark storyId={story.id} />
            <StoryBlockStateBadges story={story} />
            <span className="ml-auto shrink-0 text-gray-400" aria-hidden>
              {isExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </span>
          </div>
          <div
            className="mt-1 min-w-0 whitespace-normal break-words text-sm font-semibold text-gray-900"
            data-testid={`story-header-title-row-${story.id}`}
          >
            <button
              type="button"
              className="ui-focus ui-hit-target mr-1.5 inline rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-600 hover:bg-gray-200"
              aria-label={t("storyPanel.copyStoryUrl", {
                storyNumber: story.storyNumber,
              })}
              onClick={(event) => {
                event.stopPropagation();
                void copyStoryUrlToClipboard(story).catch(() => {});
              }}
            >
              #{story.storyNumber}
            </button>
            <span>{story.title}</span>
          </div>
          {showLabels ? (
            <StoryLabelChips
              labels={story.labels}
              projectLabels={projectLabels}
            />
          ) : null}
        </div>
        {isExpanded && subHeaderContent ? (
          <div className="border-t border-gray-100">{subHeaderContent}</div>
        ) : null}
      </div>

      <div
        className={`grid transition-[grid-template-rows,opacity] duration-(--motion-standard) ease-(--ease-out) motion-reduce:transition-opacity ${
          isExpanded
            ? "grid-rows-[1fr] opacity-100"
            : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="overflow-hidden">
          {expandedContent ? (
            <div className="border-t border-gray-200">{expandedContent}</div>
          ) : null}
        </div>
      </div>
    </div>
  );
});

const StoryCardWithInlineEdit = memo(function StoryCardWithInlineEdit({
  story,
  storyInlineEdit,
  isExpanded = false,
  onToggleExpand,
  selectedStoryIds,
  onStatusChange,
  onSelect,
  dragHandleProps,
  expandedContent,
  subHeaderContent,
  projectLabels,
  showLabels = false,
  stickyHeaderTopClassName = "top-0",
  stickyHeaderTopUsesIterationCssVar = false,
}: Omit<StoryCardProps, "storyInlineEdit"> & {
  storyInlineEdit: StoryInlineEditContext;
}) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const { patchStory, isSaving } = useStoryPatch(
    story.projectId,
    String(story.storyNumber),
    storyInlineEdit.onStoryUpdated,
    { getOptimisticBaseStory: () => story },
  );
  const [titlePopoverOpen, setTitlePopoverOpen] = useState(false);
  const [titleDraft, setTitleDraft] = useState(story.title);
  const titleInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setTitleDraft(story.title);
  }, [story.id, story.title]);

  const workflowActions = getWorkflowActions(
    story.status,
    story.storyPoint,
    story.type,
    t("storyPanel.estimateRequired"),
  );
  const isSelected = selectedStoryIds?.has(story.id) ?? false;
  const statusTone = getStoryCardStatusTone(story.status);

  const pointScale =
    storyInlineEdit.pointScale.length > 0
      ? storyInlineEdit.pointScale
      : [...DEFAULT_STORY_POINTS];
  const showPointEstimation = shouldShowPointEstimation(
    story.type,
    storyInlineEdit.estimateBugs,
    storyInlineEdit.estimateChores,
  );

  const handleHeaderClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      if (shouldIgnoreHeaderToggleClick(e.target)) return;
      onToggleExpand?.(story.id);
    },
    [onToggleExpand, story.id],
  );

  const handleHeaderKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      onToggleExpand?.(story.id);
    },
    [onToggleExpand, story.id],
  );

  const changeType = useCallback(
    async (nextType: StoryType) => {
      if (nextType === story.type) return;
      await patchStory({ type: nextType });
    },
    [patchStory, story.type],
  );

  const readOnly = useProjectReadOnly();
  const busy = isSaving || readOnly;

  const handleTitleSave = useCallback(async () => {
    if (readOnly) return;
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === story.title) {
      setTitlePopoverOpen(false);
      return;
    }
    await patchStory({ title: trimmed });
    setTitlePopoverOpen(false);
  }, [readOnly, titleDraft, story.title, patchStory]);

  return (
    <div
      className={`rounded-md border shadow-sm ${statusTone.card} ${
        isExpanded
          ? `${statusTone.cardBorderExpanded} story-tone-expanded shadow`
          : `${statusTone.cardBorder} hover:border-blue-300 hover:shadow`
      }`}
      data-testid={`panel-story-${story.id}`}
    >
      <div
        className={`sticky ${Z_STORY_CARD_HEADER_STICKY} rounded-t-md ${stickyHeaderTopClassName} ${statusTone.card}`}
        style={
          stickyHeaderTopUsesIterationCssVar
            ? ({
                top: "var(--story-sticky-offset)",
              } satisfies CSSProperties)
            : undefined
        }
      >
        <div
          className="ui-focus cursor-pointer px-3 py-2 outline-offset-[-2px]"
          role="button"
          tabIndex={0}
          aria-expanded={isExpanded}
          onClick={handleHeaderClick}
          onKeyDown={handleHeaderKeyDown}
        >
          <div className="flex flex-wrap items-center gap-2">
            {onSelect ? (
              <input
                type="checkbox"
                checked={isSelected}
                onChange={(e) => onSelect(story.id, e.target.checked)}
                className="ui-field ui-focus ui-hit-target h-3.5 w-3.5"
                aria-label={t("storyPanel.selectStory", {
                  title: story.title,
                })}
              />
            ) : null}
            {dragHandleProps ? (
              <button
                type="button"
                aria-label={`Reorder ${story.title}`}
                className="ui-focus ui-hit-target inline-flex h-5 w-5 shrink-0 cursor-grab touch-none select-none items-center justify-center text-gray-400 hover:text-gray-600 active:cursor-grabbing"
                {...dragHandleProps}
              >
                :::
              </button>
            ) : null}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  title={t("storyPanel.changeType")}
                  variant="ghost"
                  size="compact"
                  className="shrink-0"
                  disabled={busy}
                  aria-label={t("storyPanel.changeType")}
                >
                  {STORY_TYPE_ICONS[story.type]}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-48 p-2" align="start">
                <p className="mb-1.5 text-xs font-medium text-gray-600">
                  {t("storyPanel.type")}
                </p>
                <div className="flex max-h-48 flex-col gap-0.5 overflow-y-auto">
                  {CARD_EDIT_TYPES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      disabled={busy || story.type === t}
                      className="ui-focus ui-hit-target rounded px-2 py-1 text-left text-xs text-[var(--color-text)] hover:bg-[var(--color-hover)] disabled:bg-[var(--color-disabled)] disabled:text-[var(--color-on-disabled)]"
                      onClick={() => {
                        void changeType(t);
                      }}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
            {showPointEstimation ? (
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    title={t("storyPanel.changePoint")}
                    variant="secondary"
                    size="compact"
                    className="shrink-0"
                    disabled={busy}
                    aria-label={t("storyPanel.changePoint")}
                  >
                    {story.storyPoint === null ? "\u2014" : story.storyPoint}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-2" align="start">
                  <p className="mb-1.5 text-xs font-medium text-gray-600">
                    {t("storyPanel.point")}
                  </p>
                  <div className="flex max-w-[220px] flex-wrap gap-1">
                    {pointScale.map((pt) => (
                      <Button
                        key={pt}
                        size="compact"
                        variant={
                          story.storyPoint === pt ? "primary" : "secondary"
                        }
                        aria-pressed={story.storyPoint === pt}
                        disabled={busy}
                        onClick={() => void patchStory({ storyPoint: pt })}
                      >
                        {pt}
                      </Button>
                    ))}
                    {story.storyPoint !== null ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="compact"
                        disabled={busy}
                        onClick={() => void patchStory({ storyPoint: null })}
                      >
                        &times;
                      </Button>
                    ) : null}
                  </div>
                </PopoverContent>
              </Popover>
            ) : (
              <span className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-600">
                {story.storyPoint === null ? "\u2014" : story.storyPoint}
              </span>
            )}
            {workflowActions.length > 0 && onStatusChange ? (
              <StoryCardWorkflowActions
                story={story}
                workflowActions={workflowActions}
                onStatusChange={onStatusChange}
              />
            ) : null}
            <ReviewUrlsIcon reviewUrls={story.reviewUrls} />
            <StorySavingMark storyId={story.id} />
            <StoryBlockStateBadges story={story} />
            <span className="ml-auto shrink-0 text-gray-400" aria-hidden>
              {isExpanded ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </span>
          </div>
          <Popover
            open={titlePopoverOpen}
            onOpenChange={(open) => {
              setTitlePopoverOpen(open);
              if (open) {
                setTitleDraft(story.title);
                queueMicrotask(() => titleInputRef.current?.select());
              }
            }}
          >
            <PopoverTrigger asChild>
              <div
                className="mt-1 min-w-0 whitespace-normal break-words text-sm font-semibold text-gray-900"
                data-testid={`story-header-title-row-${story.id}`}
                onClick={(event) => {
                  event.stopPropagation();
                }}
              >
                <button
                  type="button"
                  className="ui-focus ui-hit-target mr-1.5 inline rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-600 hover:bg-gray-200"
                  aria-label={t("storyPanel.copyStoryUrl", {
                    storyNumber: story.storyNumber,
                  })}
                  onClick={(event) => {
                    event.stopPropagation();
                    void copyStoryUrlToClipboard(story)
                      .then(() => {
                        showToast("success", t("storyPanel.copyUrlSuccess"));
                      })
                      .catch(() => {
                        showToast("error", t("storyPanel.copyUrlFailed"));
                      });
                  }}
                >
                  #{story.storyNumber}
                </button>
                <span
                  className="whitespace-normal break-words align-middle"
                  title={t("storyPanel.editTitle")}
                >
                  {story.title}
                </span>
              </div>
            </PopoverTrigger>
            <PopoverContent className="w-72" align="start">
              <StoryTitleEditPopoverFields
                titleDraft={titleDraft}
                onTitleDraftChange={setTitleDraft}
                originalTitle={story.title}
                isSaving={busy}
                inputRef={titleInputRef}
                onSave={() => void handleTitleSave()}
                onCancel={() => setTitlePopoverOpen(false)}
              />
            </PopoverContent>
          </Popover>
          {showLabels ? (
            <StoryLabelChips
              labels={story.labels}
              projectLabels={projectLabels}
            />
          ) : null}
        </div>
        {isExpanded && subHeaderContent ? (
          <div className="border-t border-gray-100">{subHeaderContent}</div>
        ) : null}
      </div>

      <div
        className={`grid transition-[grid-template-rows,opacity] duration-(--motion-standard) ease-(--ease-out) motion-reduce:transition-opacity ${
          isExpanded
            ? "grid-rows-[1fr] opacity-100"
            : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="overflow-hidden">
          {expandedContent ? (
            <div className="border-t border-gray-200">{expandedContent}</div>
          ) : null}
        </div>
      </div>
    </div>
  );
});

const StoryCard = memo(function StoryCard(props: StoryCardProps) {
  const { storyInlineEdit, ...rest } = props;
  if (props.story.archivedAt) {
    return (
      <StoryCardStaticMeta
        {...rest}
        onStatusChange={undefined}
        onSelect={undefined}
        dragHandleProps={undefined}
      />
    );
  }
  if (props.story.type === "release") {
    return (
      <StoryCardRelease
        story={props.story}
        onToggleExpand={props.onToggleExpand}
        dragHandleProps={props.dragHandleProps}
        expandedContent={props.expandedContent}
      />
    );
  }
  if (props.story.status === "Accepted") {
    if (storyInlineEdit && props.isExpanded) {
      return (
        <StoryCardWithInlineEdit {...rest} storyInlineEdit={storyInlineEdit} />
      );
    }
    return <StoryCardAccepted {...rest} />;
  }
  if (storyInlineEdit) {
    return (
      <StoryCardWithInlineEdit {...rest} storyInlineEdit={storyInlineEdit} />
    );
  }
  return <StoryCardStaticMeta {...rest} />;
});

function DropInsertLine({ edge }: { edge: "before" | "after" }) {
  const { t } = useTranslation();
  return (
    <div
      role="presentation"
      data-testid="drop-insert-line"
      className={`relative ${Z_DROP_INSERT_LINE} h-0.5 bg-blue-600 dark:bg-blue-400 ${
        edge === "before" ? "-mb-0.5" : "-mt-0.5"
      }`}
    >
      <span
        className={`absolute left-1 rounded bg-blue-600 px-1 text-[10px] font-medium leading-4 text-white dark:bg-blue-400 dark:text-gray-900 ${
          edge === "before" ? "-top-2.5" : "-top-3.5"
        }`}
      >
        {t("storyPanel.dropInsertHere")}
      </span>
    </div>
  );
}

type SortableStoryItemProps = Omit<StoryCardProps, "dragHandleProps">;

const SortableStoryItem = memo(function SortableStoryItem({
  story,
  ...cardProps
}: SortableStoryItemProps) {
  const readOnlyDrag = useProjectReadOnly();
  const reducedMotion = usePrefersReducedMotion();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
    index,
    activeIndex,
  } = useSortable({
    id: story.id,
    disabled: Boolean(story.archivedAt) || readOnlyDrag,
    transition: reducedMotion
      ? null
      : { duration: MOTION.standardMs, easing: MOTION.easeOut },
  });
  const drag = useStoryDragState();
  const showInsertLine =
    drag.allowed && drag.overId === story.id && drag.activeStoryId !== story.id;
  // The combined list shifts rows as for a reorder, but a move across its
  // Current / Backlog boundary inserts before the hovered row.
  const movesAcrossPanels = drag.sourcePanel !== drag.targetPanel;
  const insertsAfterRow =
    drag.sourcePanel === drag.targetPanel &&
    activeIndex >= 0 &&
    activeIndex < index;

  return (
    <li
      ref={setNodeRef}
      data-sortable-story-id={story.id}
      className={isDragging ? "opacity-50" : ""}
      style={{
        transform: movesAcrossPanels
          ? undefined
          : CSS.Transform.toString(transform),
        transition,
      }}
    >
      {showInsertLine && !insertsAfterRow ? (
        <DropInsertLine edge="before" />
      ) : null}
      <StoryCard
        story={story}
        {...cardProps}
        dragHandleProps={{ ...attributes, ...listeners }}
      />
      {showInsertLine && insertsAfterRow ? (
        <DropInsertLine edge="after" />
      ) : null}
    </li>
  );
});

type GroupHeaderDroppableProps = {
  dropZoneId: string;
  children: ReactNode;
  /** Story a drop on a split-view header is inserted before. */
  groupStartStoryId?: string | null;
  /** Report sticky wrapper height so story `top` matches the sprint row exactly. */
  onMeasuredHeight?: (heightPx: number) => void;
};

const FALLBACK_ITERATION_HEADER_HEIGHT_PX = 34;

/** Droppable only on the group header so story rows win collision detection. */
const GroupHeaderDroppable = memo(function GroupHeaderDroppable({
  dropZoneId,
  children,
  groupStartStoryId = null,
  onMeasuredHeight,
}: GroupHeaderDroppableProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const { setNodeRef, isOver } = useDroppable({
    id: dropZoneId,
    data: { groupStartStoryId },
  });
  const { t } = useTranslation();
  const drag = useStoryDragState();
  const isActiveDropTarget = isOver && drag.activeStoryId !== null;
  // Only the combined Current + Backlog headers resolve a drop to the group's end.
  const appendsToGroupEnd = dropZoneId.startsWith(
    "drop-zone-group:CurrentBacklogCombined:",
  );

  const setRefs = useCallback(
    (node: HTMLDivElement | null) => {
      wrapperRef.current = node;
      setNodeRef(node);
    },
    [setNodeRef],
  );

  useLayoutEffect(() => {
    if (!onMeasuredHeight) return;
    const el = wrapperRef.current;
    if (!el) return;

    const measure = () => {
      const h = el.offsetHeight;
      onMeasuredHeight(h > 0 ? h : FALLBACK_ITERATION_HEADER_HEIGHT_PX);
    };

    measure();

    if (typeof ResizeObserver === "undefined") {
      return;
    }

    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onMeasuredHeight]);

  return (
    <div
      ref={setRefs}
      className={`sticky top-0 ${Z_ITERATION_ROW_STICKY} ${
        isActiveDropTarget
          ? drag.allowed
            ? "ring-2 ring-inset ring-blue-500 dark:ring-blue-400"
            : "cursor-not-allowed ring-2 ring-inset ring-red-500 dark:ring-red-400"
          : ""
      }`}
    >
      {children}
      {/* Overlaid: collision detection reads this header's live rect, so a drop
          indicator that shifts layout flips the target back and forth forever. */}
      {isActiveDropTarget ? (
        <p
          data-testid="drop-group-label"
          className={`absolute inset-x-0 top-full px-2 py-0.5 text-[10px] font-medium ${
            drag.allowed
              ? "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-200"
              : "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200"
          }`}
        >
          {!drag.allowed
            ? t("storyPanel.dropNotAllowed")
            : appendsToGroupEnd
              ? t("storyPanel.dropAtGroupEnd")
              : t("storyPanel.dropAtGroupStart")}
        </p>
      ) : null}
    </div>
  );
});

type IterationGroupShellProps = {
  dropZoneId: string;
  groupStartStoryId?: string | null;
  header: ReactNode;
  children: ReactNode;
};

/** Wraps iteration sprint header + stories; sets `--story-sticky-offset` to measured header height. */
const IterationGroupShell = memo(function IterationGroupShell({
  dropZoneId,
  groupStartStoryId,
  header,
  children,
}: IterationGroupShellProps) {
  const [offsetPx, setOffsetPx] = useState(FALLBACK_ITERATION_HEADER_HEIGHT_PX);

  return (
    <section
      className="mb-2 rounded border border-gray-200 bg-white"
      style={
        {
          ["--story-sticky-offset"]: `${offsetPx}px`,
        } as CSSProperties
      }
    >
      <GroupHeaderDroppable
        dropZoneId={dropZoneId}
        groupStartStoryId={groupStartStoryId}
        onMeasuredHeight={(h) => setOffsetPx(h)}
      >
        {header}
      </GroupHeaderDroppable>
      {children}
    </section>
  );
});

export type StoryPanelProps = {
  panelType: PanelType;
  panelLabelOverride?: string;
  panelTestIdOverride?: string;
  headerAction?: ReactNode;
  dragProps?: PanelHeaderDragProps;
  stories: Story[];
  acceptedStories?: Story[];
  iterations?: Iteration[];
  storyCount?: number | null;
  totalPoints?: number | null;
  iterationPointsByIterationId?: Record<string, number>;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: (() => void) | null;
  expandedStoryIds?: Set<string>;
  onToggleExpand?: (storyId: string) => void;
  selectedStoryIds?: Set<string>;
  onStatusChange?: (story: Story, targetStatus: StoryStatus) => void;
  onSelect?: (storyId: string, selected: boolean) => void;
  sortable?: boolean;
  velocity?: number | null;
  replenishmentVelocity?: number | null;
  currentTotalPoints?: number | null;
  sprintDurationDays?: SprintDuration;
  iterationStartDay?: IterationStartDay;
  currentIterationEndDate?: string | null;
  hasNextPage?: boolean;
  loadingMore?: boolean;
  onLoadMore?: (() => void) | null;
  secondaryHasNextPage?: boolean;
  secondaryLoadingMore?: boolean;
  onSecondaryLoadMore?: (() => void) | null;
  secondaryLoadMoreLabel?: string;
  tertiaryHasNextPage?: boolean;
  tertiaryLoadingMore?: boolean;
  onTertiaryLoadMore?: (() => void) | null;
  tertiaryLoadMoreLabel?: string;
  acceptedHasNextPage?: boolean;
  acceptedLoadingMore?: boolean;
  onLoadMoreAccepted?: (() => void) | null;
  reverseOrder?: boolean;
  preserveStoryOrder?: boolean;
  renderExpandedContent?: (story: Story) => ReactNode;
  renderSubHeaderContent?: (story: Story) => ReactNode;
  onIterationUtilizationChange?: (
    iterationNumber: number,
    sprintUtilizationPercent: number,
    iterationStartDate?: string | null,
    iterationEndDate?: string | null,
  ) => void;
  currentIterationNumber?: number | null;
  currentIterationId?: string | null;
  currentStoryIds?: ReadonlySet<string> | null;
  utilizationOverrideByIterationNumber?: Record<number, number>;
  /** When set, non-release story cards show title/type/point inline Popovers (single useStoryPatch). */
  storyInlineEdit?: StoryInlineEditContext | null;
  projectLabels?: ProjectLabel[];
  showLabels?: boolean;
};

function StoryPanelComponent({
  panelType,
  panelLabelOverride,
  panelTestIdOverride,
  headerAction = null,
  dragProps,
  stories,
  acceptedStories = [],
  iterations = [],
  storyCount = null,
  totalPoints: totalPointsOverride = null,
  iterationPointsByIterationId = {},
  isLoading = false,
  error = null,
  onRetry = null,
  expandedStoryIds,
  onToggleExpand,
  selectedStoryIds,
  onStatusChange,
  onSelect,
  sortable = false,
  velocity = null,
  replenishmentVelocity = null,
  currentTotalPoints = null,
  sprintDurationDays = 14,
  iterationStartDay = 1,
  currentIterationEndDate = null,
  hasNextPage = false,
  loadingMore = false,
  onLoadMore = null,
  secondaryHasNextPage = false,
  secondaryLoadingMore = false,
  onSecondaryLoadMore = null,
  secondaryLoadMoreLabel,
  tertiaryHasNextPage = false,
  tertiaryLoadingMore = false,
  onTertiaryLoadMore = null,
  tertiaryLoadMoreLabel,
  acceptedHasNextPage = false,
  acceptedLoadingMore = false,
  onLoadMoreAccepted = null,
  reverseOrder = false,
  preserveStoryOrder = false,
  renderExpandedContent,
  renderSubHeaderContent,
  onIterationUtilizationChange,
  currentIterationNumber = null,
  currentIterationId = null,
  currentStoryIds = null,
  utilizationOverrideByIterationNumber = {},
  storyInlineEdit = null,
  projectLabels,
  showLabels = false,
}: StoryPanelProps) {
  const { t } = useTranslation();
  const panelIdForTest = panelTestIdOverride ?? panelType;
  const currentAcceptedStories = useMemo(() => {
    if (panelType !== "Current") return [];
    return [...acceptedStories].sort((a, b) => {
      const compared = a.statusChangedAt.localeCompare(b.statusChangedAt);
      if (compared !== 0) return compared;
      return a.id.localeCompare(b.id);
    });
  }, [acceptedStories, panelType]);
  const hasCurrentAcceptedStories =
    panelType === "Current" && currentAcceptedStories.length > 0;
  const displayStories =
    panelType === "Current" ? [...currentAcceptedStories, ...stories] : stories;
  const showInitialLoading =
    isLoading && stories.length === 0 && !hasCurrentAcceptedStories;
  const totalPoints =
    totalPointsOverride ?? calculateTotalPoints(displayStories);
  const sortedStories = useMemo(() => {
    const shouldSortByPosition =
      sortable && panelType !== "Current" && !preserveStoryOrder;
    const sorted = shouldSortByPosition
      ? [...displayStories].sort((a, b) => a.position - b.position)
      : displayStories;
    return reverseOrder ? [...sorted].reverse() : sorted;
  }, [displayStories, sortable, reverseOrder, panelType, preserveStoryOrder]);
  const groupedStories = useMemo(() => {
    if (panelType === "Icebox") {
      return [];
    }
    return groupStoriesByIteration(sortedStories, iterations, {
      panelType,
      velocity: replenishmentVelocity,
      currentTotalPoints,
      sprintDurationDays,
      iterationStartDay,
      currentIterationEndDate,
      currentIterationNumber,
      currentIterationId,
      currentStoryIds,
      utilizationOverrideByIterationNumber,
      formatStartLabel: (date) =>
        t("storyMultiPanelScreen.iteration.start", { date }),
      startDateUnsetLabel: t("storyMultiPanelScreen.iteration.startUnset"),
    });
  }, [
    currentIterationNumber,
    currentIterationId,
    currentStoryIds,
    currentTotalPoints,
    currentIterationEndDate,
    iterationStartDay,
    iterations,
    panelType,
    replenishmentVelocity,
    sprintDurationDays,
    sortedStories,
    utilizationOverrideByIterationNumber,
    t,
  ]);
  const [collapsedGroupKeys, setCollapsedGroupKeys] = useState<Set<string>>(
    () => new Set(),
  );

  const { setNodeRef: setDropRef } = useDroppable({
    id: `drop-zone-${panelType}`,
  });
  const drag = useStoryDragState();
  const isCombinedPanel = panelTestIdOverride === "CurrentBacklogCombined";
  const isCrossPanelDropTarget =
    drag.activeStoryId !== null &&
    drag.targetPanel !== null &&
    drag.sourcePanel !== drag.targetPanel &&
    (drag.targetPanel === panelType ||
      (isCombinedPanel && drag.targetPanel === "Current"));
  const isCrossPanelDropAllowed = isCrossPanelDropTarget && drag.allowed;
  const isCrossPanelDropDenied = isCrossPanelDropTarget && !drag.allowed;
  // Room below the last row to aim at the end of a list that fills the panel.
  const dropEndZone =
    sortable && drag.activeStoryId !== null ? (
      <div className="h-10 pt-1" data-testid="drop-end-zone">
        {drag.allowed && drag.overId === `drop-zone-${panelType}` ? (
          <DropInsertLine edge="after" />
        ) : null}
      </div>
    ) : null;
  const toggleGroup = useCallback((groupKey: string) => {
    setCollapsedGroupKeys((current) => {
      const next = new Set(current);
      if (next.has(groupKey)) {
        next.delete(groupKey);
      } else {
        next.add(groupKey);
      }
      return next;
    });
  }, []);
  const [
    draftUtilizationByIterationNumber,
    setDraftUtilizationByIterationNumber,
  ] = useState<Record<string, string>>({});
  const getDraftUtilization = useCallback(
    (iterationNumber: number, fallback: number) => {
      return (
        draftUtilizationByIterationNumber[String(iterationNumber)] ??
        String(fallback)
      );
    },
    [draftUtilizationByIterationNumber],
  );
  const commitIterationUtilization = useCallback(
    (
      iterationNumber: number,
      fallback: number,
      iterationStartDate?: string | null,
      iterationEndDate?: string | null,
    ) => {
      if (!onIterationUtilizationChange) return;
      const key = String(iterationNumber);
      const raw = draftUtilizationByIterationNumber[key] ?? String(fallback);
      const value = Number(raw);
      if (!Number.isInteger(value) || value < 0 || value > 100) {
        setDraftUtilizationByIterationNumber((current) => ({
          ...current,
          [key]: String(fallback),
        }));
        return;
      }
      onIterationUtilizationChange(
        iterationNumber,
        value,
        iterationStartDate,
        iterationEndDate,
      );
    },
    [draftUtilizationByIterationNumber, onIterationUtilizationChange],
  );
  const sortableStoryIds = useMemo(() => {
    if (panelType === "Icebox") {
      return sortedStories.map((story) => story.id);
    }
    return groupedStories.flatMap((group) =>
      collapsedGroupKeys.has(group.key)
        ? []
        : group.stories
            .filter(
              (story) =>
                !(panelType === "Current" && story.status === "Accepted"),
            )
            .map((story) => story.id),
    );
  }, [collapsedGroupKeys, groupedStories, panelType, sortedStories]);

  const storyStickyHeaderTopClassName = panelType === "Icebox" ? "top-0" : "";

  const buildCardProps = (story: Story) => ({
    selectedStoryIds,
    onStatusChange,
    onSelect,
    storyInlineEdit,
    projectLabels,
    showLabels,
    stickyHeaderTopClassName: storyStickyHeaderTopClassName,
    stickyHeaderTopUsesIterationCssVar: panelType !== "Icebox",
    expandedContent:
      expandedStoryIds?.has(story.id) && renderExpandedContent
        ? renderExpandedContent(story)
        : undefined,
    subHeaderContent:
      expandedStoryIds?.has(story.id) && renderSubHeaderContent
        ? renderSubHeaderContent(story)
        : undefined,
  });
  const resolveGroupTotalPoints = useCallback(
    (groupIterationId: string | null, fallbackPoints: number) => {
      if (!groupIterationId) return fallbackPoints;
      const aggregatedPoints = iterationPointsByIterationId[groupIterationId];
      return typeof aggregatedPoints === "number"
        ? aggregatedPoints
        : fallbackPoints;
    },
    [iterationPointsByIterationId],
  );
  const groupHeaderButtonClassName =
    "flex w-full items-center justify-between gap-2 border-b border-gray-100 bg-white px-2 py-1.5 text-left";
  return (
    <section
      className={`flex min-h-0 min-w-[300px] flex-1 flex-col border-r border-gray-200 last:border-r-0 ${
        isCrossPanelDropAllowed
          ? "bg-blue-50/60 ring-2 ring-inset ring-blue-500 dark:bg-blue-950/40 dark:ring-blue-400"
          : isCrossPanelDropDenied
            ? "cursor-not-allowed ring-2 ring-inset ring-red-500 dark:ring-red-400"
            : ""
      }`}
      data-testid={`panel-${panelIdForTest}`}
      {...dragProps?.panel}
      data-drop-state={
        isCrossPanelDropAllowed
          ? "allowed"
          : isCrossPanelDropDenied
            ? "denied"
            : undefined
      }
    >
      <header
        {...dragProps?.header}
        className={`${dragProps ? "cursor-grab " : ""}sticky top-0 ${Z_PANEL_HEADER_STICKY} flex items-center justify-between border-b border-gray-200 bg-gray-50 px-3 py-2 [@media(any-pointer:coarse)]:min-h-[45px] [@media(any-pointer:coarse)]:py-0`}
      >
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-gray-900">
            {panelLabelOverride ?? PANEL_LABELS[panelType]}
          </h2>
          {isCrossPanelDropTarget && drag.targetPanel ? (
            <span
              data-testid="drop-panel-label"
              className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                drag.allowed
                  ? "bg-blue-600 text-white dark:bg-blue-400 dark:text-gray-900"
                  : "bg-red-600 text-white dark:bg-red-400 dark:text-gray-900"
              }`}
            >
              {drag.allowed
                ? t("storyPanel.dropMoveTo", {
                    panel: PANEL_LABELS[drag.targetPanel],
                  })
                : t("storyPanel.dropNotAllowed")}
            </span>
          ) : null}
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${
              error ? "bg-red-100 text-red-700" : "bg-gray-200 text-gray-700"
            }`}
            title={error ? t("storyPanel.countFailed") : undefined}
          >
            {error ? "!" : (storyCount ?? stories.length)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {headerAction}
          <span className="text-xs text-gray-500">{totalPoints} pt</span>
          {velocity !== null ? (
            <span
              className="text-xs text-gray-400"
              title={t("storyPanel.velocityCapacity")}
            >
              / {velocity} pt
            </span>
          ) : null}
        </div>
      </header>

      <div
        ref={setDropRef}
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-2"
        data-testid={`panel-scroll-${panelIdForTest}`}
        // Hiding the app header mid-drag shifts the panels away from the drop
        // positions measured by dnd-kit.
        data-header-scroll={drag.activeStoryId === null ? true : undefined}
      >
        {error ? (
          <div className="rounded-md border border-red-200 bg-red-50 p-3">
            <p className="text-xs text-red-700" role="alert">
              {error}
            </p>
            <Button
              type="button"
              variant="secondary"
              className="mt-2"
              onClick={() => onRetry?.()}
            >
              {t("storyPanel.retry")}
            </Button>
          </div>
        ) : showInitialLoading ? (
          <LoadingSkeleton label={t("storyPanel.loading")}>
            <SkeletonStoryRows />
          </LoadingSkeleton>
        ) : stories.length === 0 && !hasCurrentAcceptedStories ? (
          <>
            <p className="rounded-md border border-dashed border-gray-300 px-3 py-6 text-center text-xs text-gray-500">
              {t("storyPanel.empty")}
            </p>
            {dropEndZone}
          </>
        ) : (
          <>
            {onLoadMore && hasNextPage && reverseOrder ? (
              <Button
                type="button"
                variant="secondary"
                className="mb-2 w-full"
                onClick={onLoadMore}
                disabled={loadingMore}
              >
                {loadingMore
                  ? t("storyPanel.loading")
                  : t("storyPanel.loadMore")}
              </Button>
            ) : null}
            {onSecondaryLoadMore && secondaryHasNextPage ? (
              <Button
                type="button"
                variant="secondary"
                className="mb-2 w-full"
                onClick={onSecondaryLoadMore}
                disabled={secondaryLoadingMore}
              >
                {secondaryLoadingMore
                  ? t("storyPanel.loading")
                  : (secondaryLoadMoreLabel ??
                    t("storyPanel.loadMoreAdditional"))}
              </Button>
            ) : null}
            {onTertiaryLoadMore && tertiaryHasNextPage ? (
              <Button
                type="button"
                variant="secondary"
                className="mb-2 w-full"
                onClick={onTertiaryLoadMore}
                disabled={tertiaryLoadingMore}
              >
                {tertiaryLoadingMore
                  ? t("storyPanel.loading")
                  : (tertiaryLoadMoreLabel ??
                    t("storyPanel.loadMoreAdditional"))}
              </Button>
            ) : null}
            {panelType === "Current" &&
            onLoadMoreAccepted &&
            acceptedHasNextPage ? (
              <Button
                type="button"
                variant="secondary"
                className="mb-2 w-full"
                onClick={onLoadMoreAccepted}
                disabled={acceptedLoadingMore}
              >
                {acceptedLoadingMore
                  ? t("storyPanel.loading")
                  : t("storyPanel.loadMoreAdditional")}
              </Button>
            ) : null}
            {panelType === "Icebox" ? (
              sortable ? (
                <SortableContext
                  id={`drop-zone-${panelType}`}
                  items={sortedStories.map((s) => s.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <ul className="space-y-1">
                    {sortedStories.map((story) => (
                      <SortableStoryItem
                        key={story.id}
                        story={story}
                        isExpanded={expandedStoryIds?.has(story.id) ?? false}
                        onToggleExpand={onToggleExpand}
                        {...buildCardProps(story)}
                      />
                    ))}
                  </ul>
                </SortableContext>
              ) : (
                <ul className="space-y-1">
                  {sortedStories.map((story) => (
                    <li key={story.id}>
                      <StoryCard
                        key={story.id}
                        story={story}
                        isExpanded={expandedStoryIds?.has(story.id) ?? false}
                        onToggleExpand={onToggleExpand}
                        {...buildCardProps(story)}
                      />
                    </li>
                  ))}
                </ul>
              )
            ) : sortable ? (
              <SortableContext
                id={`drop-zone-${panelType}`}
                items={sortableStoryIds}
                strategy={verticalListSortingStrategy}
              >
                {groupedStories.map((group, groupIndex) => {
                  const isCollapsed = collapsedGroupKeys.has(group.key);
                  const groupDropZoneId = `drop-zone-group:${panelIdForTest}:${encodeURIComponent(group.key)}`;
                  return (
                    <IterationGroupShell
                      key={group.key}
                      dropZoneId={groupDropZoneId}
                      groupStartStoryId={
                        isCombinedPanel
                          ? null
                          : (groupedStories
                              .slice(groupIndex)
                              .flatMap((g) => g.stories)
                              .find((story) => story.status !== "Accepted")
                              ?.id ?? null)
                      }
                      header={
                        <button
                          type="button"
                          className={`ui-focus ui-hit-target outline-offset-[-2px] ${groupHeaderButtonClassName}`}
                          onClick={() => toggleGroup(group.key)}
                        >
                          <span className="flex items-center gap-2 text-xs font-medium text-gray-700">
                            <span>{group.label}</span>
                            {group.iterationNumber !== null &&
                            onIterationUtilizationChange ? (
                              <span
                                className="inline-flex items-center gap-1 text-xs text-gray-500"
                                onClick={(event) => event.stopPropagation()}
                              >
                                {t("storyPanel.utilization")}
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  value={getDraftUtilization(
                                    group.iterationNumber,
                                    group.effectiveSprintUtilizationPercent,
                                  )}
                                  className="w-14 rounded border border-gray-300 px-1 py-0.5 text-right text-xs"
                                  onChange={(event) => {
                                    setDraftUtilizationByIterationNumber(
                                      (current) => ({
                                        ...current,
                                        [String(group.iterationNumber!)]:
                                          event.target.value,
                                      }),
                                    );
                                  }}
                                  onBlur={() =>
                                    commitIterationUtilization(
                                      group.iterationNumber!,
                                      group.effectiveSprintUtilizationPercent,
                                      group.startDate,
                                      group.endDate,
                                    )
                                  }
                                  onKeyDown={(event) => {
                                    if (event.key === "Enter") {
                                      commitIterationUtilization(
                                        group.iterationNumber!,
                                        group.effectiveSprintUtilizationPercent,
                                        group.startDate,
                                        group.endDate,
                                      );
                                    }
                                  }}
                                />
                                %
                              </span>
                            ) : null}
                          </span>
                          <span className="flex items-center gap-1 text-xs text-gray-500">
                            {resolveGroupTotalPoints(
                              group.iterationId,
                              group.totalPoints,
                            )}{" "}
                            pt
                            {isCollapsed ? (
                              <ChevronDown
                                className="inline-block h-3.5 w-3.5 shrink-0 text-gray-400"
                                aria-hidden
                              />
                            ) : (
                              <ChevronUp
                                className="inline-block h-3.5 w-3.5 shrink-0 text-gray-400"
                                aria-hidden
                              />
                            )}
                          </span>
                        </button>
                      }
                    >
                      {!isCollapsed ? (
                        <ul className="space-y-1 px-1 pb-1 pt-0">
                          {group.stories.map((story) =>
                            story.status === "Accepted" ? (
                              <li key={story.id}>
                                <StoryCard
                                  story={story}
                                  isExpanded={
                                    expandedStoryIds?.has(story.id) ?? false
                                  }
                                  onToggleExpand={onToggleExpand}
                                  {...buildCardProps(story)}
                                />
                              </li>
                            ) : (
                              <SortableStoryItem
                                key={story.id}
                                story={story}
                                isExpanded={
                                  expandedStoryIds?.has(story.id) ?? false
                                }
                                onToggleExpand={onToggleExpand}
                                {...buildCardProps(story)}
                              />
                            ),
                          )}
                        </ul>
                      ) : null}
                    </IterationGroupShell>
                  );
                })}
              </SortableContext>
            ) : (
              groupedStories.map((group) => {
                const isCollapsed = collapsedGroupKeys.has(group.key);
                const groupDropZoneId = `drop-zone-group:${panelIdForTest}:${encodeURIComponent(group.key)}`;
                return (
                  <IterationGroupShell
                    key={group.key}
                    dropZoneId={groupDropZoneId}
                    header={
                      <button
                        type="button"
                        className={`ui-focus ui-hit-target outline-offset-[-2px] ${groupHeaderButtonClassName}`}
                        onClick={() => toggleGroup(group.key)}
                      >
                        <span className="flex items-center gap-2 text-xs font-medium text-gray-700">
                          <span>{group.label}</span>
                          {group.iterationNumber !== null &&
                          onIterationUtilizationChange ? (
                            <span
                              className="inline-flex items-center gap-1 text-xs text-gray-500"
                              onClick={(event) => event.stopPropagation()}
                            >
                              {t("storyPanel.utilization")}
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={getDraftUtilization(
                                  group.iterationNumber,
                                  group.effectiveSprintUtilizationPercent,
                                )}
                                className="w-14 rounded border border-gray-300 px-1 py-0.5 text-right text-xs"
                                onChange={(event) => {
                                  setDraftUtilizationByIterationNumber(
                                    (current) => ({
                                      ...current,
                                      [String(group.iterationNumber!)]:
                                        event.target.value,
                                    }),
                                  );
                                }}
                                onBlur={() =>
                                  commitIterationUtilization(
                                    group.iterationNumber!,
                                    group.effectiveSprintUtilizationPercent,
                                    group.startDate,
                                    group.endDate,
                                  )
                                }
                                onKeyDown={(event) => {
                                  if (event.key === "Enter") {
                                    commitIterationUtilization(
                                      group.iterationNumber!,
                                      group.effectiveSprintUtilizationPercent,
                                      group.startDate,
                                      group.endDate,
                                    );
                                  }
                                }}
                              />
                              %
                            </span>
                          ) : null}
                        </span>
                        <span className="flex items-center gap-1 text-xs text-gray-500">
                          {resolveGroupTotalPoints(
                            group.iterationId,
                            group.totalPoints,
                          )}{" "}
                          pt
                          {isCollapsed ? (
                            <ChevronDown
                              className="inline-block h-3.5 w-3.5 shrink-0 text-gray-400"
                              aria-hidden
                            />
                          ) : (
                            <ChevronUp
                              className="inline-block h-3.5 w-3.5 shrink-0 text-gray-400"
                              aria-hidden
                            />
                          )}
                        </span>
                      </button>
                    }
                  >
                    {!isCollapsed ? (
                      <ul className="space-y-1 px-1 pb-1 pt-0">
                        {group.stories.map((story) => (
                          <li key={story.id}>
                            <StoryCard
                              story={story}
                              isExpanded={
                                expandedStoryIds?.has(story.id) ?? false
                              }
                              onToggleExpand={onToggleExpand}
                              {...buildCardProps(story)}
                            />
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </IterationGroupShell>
                );
              })
            )}
            {dropEndZone}
            {onLoadMore && hasNextPage && !reverseOrder ? (
              <Button
                type="button"
                variant="secondary"
                className="mt-2 w-full"
                onClick={onLoadMore}
                disabled={loadingMore}
              >
                {loadingMore
                  ? t("storyPanel.loading")
                  : panelType === "Current"
                    ? t("storyPanel.loadMoreAdditional")
                    : t("storyPanel.loadMore")}
              </Button>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

export const StoryPanel = memo(StoryPanelComponent);
