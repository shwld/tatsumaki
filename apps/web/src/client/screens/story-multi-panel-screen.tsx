import { Button } from "../components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "../components/ui/popover";
import { HeaderToolbar } from "../components/header-toolbar";
import {
  DndContext,
  DragOverlay,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  type DragStartEvent,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  ChevronDown,
  ChevronUp,
  LayoutPanelLeft,
  Menu,
  Search,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { useParams, useSearchParams } from "react-router";
import { useProjectReadOnly } from "../contexts/project-usage-context";

import { ErrorRetry } from "../components/error-retry";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { PermissionDenied } from "../components/permission-denied";
import {
  StorySearchBar,
  type StorySearchFilters,
} from "../components/story-search-bar";
import {
  SavedSearches,
  persistSavedSearch,
} from "../components/saved-searches";
import { ShortcutHelpDialog } from "../components/shortcut-help-dialog";
import { StoryDeleteConfirmDialog } from "../components/story-delete-confirm-dialog";
import { StoryAccordionDetail } from "../components/story-accordion-detail";
import { StoryAccordionSubHeader } from "../components/story-accordion-sub-header";
import { PlanningPokerPanel } from "../components/planning-poker-panel";
import { StoryPanel } from "../components/story-panel";
import { AutoGrowSingleLineTextarea } from "../components/auto-grow-single-line-textarea";
import { useAuthError } from "../contexts/auth-error-context";
import { useToast } from "../contexts/toast-context";
import {
  IDLE_STORY_DRAG_STATE,
  StoryDragProvider,
  type StoryDragState,
} from "../contexts/story-drag-context";
import { useBreakpoint } from "../hooks/use-breakpoint";
import { useCurrentUser } from "../hooks/use-current-user";
import {
  useKeyboardShortcuts,
  type KeyboardShortcut,
} from "../hooks/use-keyboard-shortcuts";
import { parseArchivedSearch } from "../lib/archived-search";
import { PanelSettingsItems } from "../components/panel-settings-items";
import { usePanelHeaderDrag } from "../hooks/use-panel-header-drag";
import { SavingStoriesContext } from "../contexts/saving-stories-context";
import { getStatusSaveQueue } from "../lib/status-save-queue";
import { useCurrentBacklogViewMode } from "../lib/current-backlog-view-mode";
import { findCurrentIteration } from "../lib/current-iteration";
import { usePanelStoriesQuery } from "../hooks/use-panel-stories-query";
import { usePlanningPokerSession } from "../hooks/use-planning-poker-session";
import { useProjectBootstrap } from "../hooks/use-project-bootstrap";
import { storyQueryKeys } from "../hooks/story-query-keys";
import { useStoryDeepLink } from "../hooks/use-story-deep-link";
import { useStoryMutations } from "../hooks/use-story-mutations";
import { isAuthError } from "../lib/api-error";
import { parseErrorMessage } from "../lib/parse-error-message";
import {
  PANEL_LABELS,
  usePanelVisibility,
  useShowStoryLabels,
  type PanelType,
} from "../lib/panel-visibility";
import { storyPanelCollisionDetection } from "../lib/story-panel-dnd-collision";
import {
  calculateTotalPoints,
  groupStoriesByIteration,
} from "../lib/story-panel-grouping";
import { describeStoryMultiPanelDrop } from "../lib/story-multi-panel-drop-allowed";
import { usePrefersReducedMotion } from "../lib/motion";
import {
  captureScroll,
  createStoryDropAnimation,
  type StoryDrop,
} from "../lib/story-drop-animation";
import {
  insertStoryAtPlacement,
  reorderWithinSlots,
  insertStoryAtDropTarget,
  moveStoryBeforeAnchor,
  moveStoryAfterAnchor,
  reorderStoriesById,
  reindexStoriesPosition,
  type StoryMovePlacement,
} from "../lib/story-reorder";
import { persistStoryReorder } from "../lib/story-reorder-request";
import { createSerialSaveQueue } from "../lib/serial-save-queue";
import {
  projectPlanningPokerCloseApiPath,
  projectPlanningPokerSessionsApiPath,
  projectStoriesApiPath,
} from "../lib/story-routes";
import { canTransitionStoryStatus } from "../../domain/entities/story";
import type { Iteration } from "../types/iteration";
import type { ProjectLabel } from "../types/project-label";
import {
  DEFAULT_STORY_POINTS,
  STORY_STATUSES,
  STORY_TYPES,
  type Story,
  type StoryStatus,
  type StoryType,
} from "../types/story";
import { LoadingSkeleton, SkeletonBoard } from "../components/loading-skeleton";

const NON_RELEASE_STORY_TYPES = STORY_TYPES.filter((t) => t !== "release");

type InlineCreateError =
  | {
      type: "translation";
      key:
        | "storyMultiPanelScreen.create.requiredTitle"
        | "storyMultiPanelScreen.create.requiredReleaseName"
        | "storyMultiPanelScreen.create.invalidResponse"
        | "storyMultiPanelScreen.create.requestFailed";
    }
  | { type: "message"; message: string };

const SHORTCUT_STATUS_KEYS: ReadonlyArray<readonly [string, StoryStatus]> = [
  ["1", "Unstarted"],
  ["2", "Started"],
  ["3", "Finished"],
  ["4", "Delivered"],
  ["5", "Accepted"],
  ["6", "Rejected"],
];
const IN_PROGRESS_STATUSES: ReadonlySet<StoryStatus> = new Set([
  "Started",
  "Finished",
  "Delivered",
]);
const BACKLOG_STATUSES: ReadonlySet<StoryStatus> = new Set([
  "Unstarted",
  "Rejected",
]);
const SHORTCUT_HELP_ITEM_KEYS = [
  { keyLabel: "?", descriptionKey: "openHelp" },
  { keyLabel: "j / k", descriptionKey: "move" },
  { keyLabel: "c", descriptionKey: "openCreate" },
  { keyLabel: "i", descriptionKey: "openCreateIcebox" },
  { keyLabel: "b", descriptionKey: "openCreateBacklog" },
  { keyLabel: "u", descriptionKey: "openCreateCurrent" },
  { keyLabel: "x", descriptionKey: "toggleSelection" },
  { keyLabel: "1-6", descriptionKey: "changeStatus" },
  {
    keyLabel: "Ctrl+S / Cmd+S",
    descriptionKey: "applyBulkStatus",
  },
] as const;

type QueryError = Error & { status?: number };
type DisplayPanelType = PanelType | "CurrentBacklogCombined";
const COMBINED_GROUP_DROP_ZONE_PREFIX =
  "drop-zone-group:CurrentBacklogCombined:";
type DesktopRefetchEventDetail = {
  requestId?: string;
  type?: "refetch:stories" | "refetch:screen";
  payload?: {
    projectId?: string;
  };
};

type CreateTargetPanel = "Icebox" | "Backlog" | "Current";

function toCreateTargetPanel(
  panel: DisplayPanelType,
): CreateTargetPanel | null {
  switch (panel) {
    case "Current":
    case "CurrentBacklogCombined":
      return "Current";
    case "Icebox":
      return "Icebox";
    case "Backlog":
      return "Backlog";
    case "Done":
      return null;
  }
}

const PANEL_CREATE_SHORTCUTS: ReadonlyArray<
  readonly [string, CreateTargetPanel]
> = [
  ["i", "Icebox"],
  ["b", "Backlog"],
  ["u", "Current"],
];

function toCreatePayloadPanel(
  panel: CreateTargetPanel,
): "icebox" | "backlog" | "current" {
  if (panel === "Icebox") return "icebox";
  if (panel === "Current") return "current";
  return "backlog";
}

export function StoryMultiPanelScreen() {
  const { projectId } = useParams();
  // Saves still queued for the project being left must not reach the next one.
  return <ProjectStoryPanels key={projectId} />;
}

function ProjectStoryPanels() {
  const { t } = useTranslation();
  const { projectId } = useParams();
  const readOnly = useProjectReadOnly();
  const { notifySessionExpired } = useAuthError();
  const { showToast } = useToast();
  const { user, isLoading: isUserLoading } = useCurrentUser();
  const {
    visibility,
    togglePanel,
    visiblePanels,
    panelOrder,
    shiftPanel,
    placePanels,
  } = usePanelVisibility();
  const panelHeaderDrag = usePanelHeaderDrag(placePanels);
  const { showLabels, toggleShowLabels } = useShowStoryLabels();
  const { mode: currentBacklogViewMode, toggleMode: toggleCurrentBacklogMode } =
    useCurrentBacklogViewMode(user?.id);
  const breakpoint = useBreakpoint();
  // A finger has to rest on the handle, so that a brush past it moves nothing.
  // Other parts of a row keep scrolling the list.
  const sensors = useSensors(
    useSensor(MouseSensor),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 150, tolerance: 8 },
    }),
  );

  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<DisplayPanelType>("Backlog");
  const [activeStoryId, setActiveStoryId] = useState<string | null>(null);
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const retryRequestRef = useRef<null | (() => Promise<void>)>(null);

  // Status change
  const enqueueDropSaveRef = useRef(createSerialSaveQueue());

  // Delete
  const [pendingDeleteStory, setPendingDeleteStory] = useState<Story | null>(
    null,
  );
  const [deletingStoryId, setDeletingStoryId] = useState<string | null>(null);

  // Advanced search bar toggle
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Selection & bulk operations
  const [selectedStoryIds, setSelectedStoryIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [bulkStatus, setBulkStatus] = useState<StoryStatus>("Started");
  const [bulkLabelId, setBulkLabelId] = useState("");
  const [createTargetPanel, setCreateTargetPanel] =
    useState<CreateTargetPanel | null>(null);
  const [createTitle, setCreateTitle] = useState("");
  const [createStoryType, setCreateStoryType] = useState<StoryType>("feature");
  const [createOpenedForCurrent, setCreateOpenedForCurrent] = useState(false);
  const [createReleaseDate, setCreateReleaseDate] = useState("");
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const createSubmittingRef = useRef(false);
  const createTargetPanelRef = useRef(createTargetPanel);
  createTargetPanelRef.current = createTargetPanel;
  const [createError, setCreateError] = useState<InlineCreateError | null>(
    null,
  );

  // Accordion expand
  const [expandedStoryIds, setExpandedStoryIds] = useState<Set<string>>(
    () => new Set(),
  );

  // Filters (declared here so callbacks below can reference)
  const [searchParams, setSearchParams] = useSearchParams();
  const pokerStoryId = searchParams.get("poker");
  const [isPokerPanelCollapsed, setIsPokerPanelCollapsed] = useState(false);
  const pokerSessionState = usePlanningPokerSession(projectId);
  const shortcutHelpItems = useMemo(
    () =>
      SHORTCUT_HELP_ITEM_KEYS.map((item) => ({
        keyLabel: item.keyLabel,
        description: t(
          `storyMultiPanelScreen.shortcuts.${item.descriptionKey}`,
        ),
      })),
    [t],
  );

  useEffect(() => {
    if (!projectId) return;
    const activeSession = pokerSessionState.session;
    const activeSessionStoryId = pokerSessionState.session?.storyId;
    if (!activeSession) {
      if (!pokerStoryId) return;
      const next = new URLSearchParams(searchParams);
      next.delete("poker");
      setSearchParams(next, { replace: true });
      return;
    }
    if (!activeSessionStoryId || pokerStoryId === activeSessionStoryId) return;
    const next = new URLSearchParams(searchParams);
    next.set("poker", activeSessionStoryId);
    setSearchParams(next, { replace: true });
  }, [
    projectId,
    pokerSessionState.session,
    pokerStoryId,
    searchParams,
    setSearchParams,
  ]);

  useEffect(() => {
    if (breakpoint !== "sm" && mobileMenuOpen) {
      setMobileMenuOpen(false);
    }
  }, [breakpoint, mobileMenuOpen]);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return;
    }

    const previousBodyOverflow = document.body.style.overflow;
    const previousHtmlOverflow = document.documentElement.style.overflow;
    const mq = window.matchMedia("(max-width: 767px)");

    const syncPageOverflow = () => {
      // Keep page scroll disabled on desktop so panel-level sticky works reliably.
      const overflowValue = mq.matches ? "" : "hidden";
      document.body.style.overflow = overflowValue;
      document.documentElement.style.overflow = overflowValue;
    };

    syncPageOverflow();
    mq.addEventListener("change", syncPageOverflow);
    return () => {
      mq.removeEventListener("change", syncPageOverflow);
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousHtmlOverflow;
    };
  }, []);

  // Search bar handlers
  const handleSearchFiltersChange = useCallback(
    (filters: StorySearchFilters) => {
      const next = new URLSearchParams(searchParams);
      if (filters.query) {
        next.set("q", filters.query);
      } else {
        next.delete("q");
      }
      if (filters.types.length > 0) {
        next.set("types", filters.types.join(","));
      } else {
        next.delete("types");
      }
      if (filters.unestimatedOnly) {
        next.set("point", "unestimated");
      } else {
        next.delete("point");
      }
      if (filters.ownerIds.length > 0) {
        next.set("owners", filters.ownerIds.join(","));
      } else {
        next.delete("owners");
      }
      if (filters.labelIds.length > 0) {
        next.set("labelIds", filters.labelIds.join(","));
      } else {
        next.delete("labelIds");
      }
      setSearchParams(next);
    },
    [searchParams, setSearchParams],
  );

  const handleSaveSearch = useCallback(
    async (name: string, filters: StorySearchFilters) => {
      if (!projectId) return;
      await persistSavedSearch(projectId, name, filters);
    },
    [projectId],
  );

  const handleApplySavedSearch = useCallback(
    (filters: StorySearchFilters) => {
      handleSearchFiltersChange(filters);
    },
    [handleSearchFiltersChange],
  );

  const handleToggleExpand = useCallback((storyId: string) => {
    setExpandedStoryIds((current) => {
      const next = new Set(current);
      if (next.has(storyId)) {
        next.delete(storyId);
      } else {
        next.add(storyId);
      }
      return next;
    });
  }, []);

  const showUnestimatedOnly = searchParams.get("point") === "unestimated";

  // Advanced search params (from StorySearchBar)
  const searchQuery = searchParams.get("q") ?? "";
  const { archived: isArchivedSearch } = parseArchivedSearch(searchQuery);
  const rawTypesParam = searchParams.get("types");
  const VALID_STORY_TYPES: readonly string[] = [
    "feature",
    "bug",
    "chore",
    "release",
  ];
  const activeTypes: StoryType[] = rawTypesParam
    ? rawTypesParam
        .split(",")
        .map((t) => t.trim())
        .filter((t): t is StoryType => VALID_STORY_TYPES.includes(t))
    : [];
  const rawOwnersParam = searchParams.get("owners");
  const activeOwners = rawOwnersParam
    ? rawOwnersParam
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean)
    : [];
  const rawLabelIdsParam = searchParams.get("labelIds");
  const activeLabelIds = rawLabelIdsParam
    ? rawLabelIdsParam
        .split(",")
        .map((l) => l.trim())
        .filter(Boolean)
    : [];

  const queryClient = useQueryClient();
  const statusSaveQueue = getStatusSaveQueue(queryClient, projectId ?? "");
  const savingStoryIds = useSyncExternalStore(
    statusSaveQueue.subscribe,
    statusSaveQueue.getSavingIds,
  );
  const bootstrapQuery = useProjectBootstrap(projectId);
  const projectData = bootstrapQuery.data;
  const iterations: Iteration[] = projectData?.iterations ?? [];
  const iterationOverrides = projectData?.iterationOverrides ?? [];
  const velocity = projectData?.velocity ?? 0;
  // 表示モードは user 単位で保存されるため、user 確定前に描画すると split→combined の切替でレイアウトがシフトする
  const isBootstrapping = bootstrapQuery.isLoading || isUserLoading;

  const currentIteration = useMemo(() => {
    return findCurrentIteration(iterations);
  }, [iterations]);

  const sprintUtilizationPercent =
    currentIteration?.effectiveSprintUtilizationPercent ?? 100;
  const effectiveVelocity = Math.floor(
    (velocity * sprintUtilizationPercent) / 100,
  );
  const utilizationOverrideByIterationNumber = useMemo(() => {
    const map: Record<number, number> = {};
    for (const override of iterationOverrides) {
      map[override.iterationNumber] = override.sprintUtilizationPercent;
    }
    return map;
  }, [iterationOverrides]);
  const memberOptions = projectData?.memberOptions ?? [];
  const projectLabels: ProjectLabel[] = projectData?.projectLabels ?? [];

  const panelQueries = usePanelStoriesQuery({
    projectId,
    currentIterationId: currentIteration?.id ?? null,
    filters: {
      searchQuery,
      activeOwners,
      activeLabelIds,
      activeTypes,
    },
    enabled: !bootstrapQuery.isLoading && !bootstrapQuery.isError,
  });

  useEffect(() => {
    const listener = (event: Event) => {
      const customEvent = event as CustomEvent<DesktopRefetchEventDetail>;
      const eventProjectId = customEvent.detail?.payload?.projectId;
      if (eventProjectId && projectId && eventProjectId !== projectId) return;
      const eventType = customEvent.detail?.type;
      if (eventType === "refetch:screen") {
        void bootstrapQuery.refetch();
        void panelQueries.refetchAll();
        return;
      }
      if (eventType === "refetch:stories") {
        void panelQueries.refetchAll();
      }
    };
    window.addEventListener("tatsumaki:desktop-ipc-refetch", listener);
    return () =>
      window.removeEventListener("tatsumaki:desktop-ipc-refetch", listener);
  }, [bootstrapQuery, panelQueries, projectId]);
  const {
    statusMutation,
    showPanelMove,
    movePanelMutation,
    deleteStoryMutation,
    bulkStatusMutation,
    bulkLabelMutation,
    planStoryMoveToPanel,
  } = useStoryMutations({
    projectId,
    panelQueries,
    notifySessionExpired,
    setForbidden,
    setError,
    showToast,
  });

  const allStories = useMemo(
    () => [
      ...panelQueries.panels.Done.stories,
      ...panelQueries.panels.Current.stories,
      ...panelQueries.panels.Backlog.stories,
      ...panelQueries.panels.Icebox.stories,
    ],
    [
      panelQueries.panels.Backlog.stories,
      panelQueries.panels.Current.stories,
      panelQueries.panels.Done.stories,
      panelQueries.panels.Icebox.stories,
    ],
  );
  const arePanelsReady =
    !isBootstrapping &&
    !panelQueries.panels.Done.isLoading &&
    !panelQueries.panels.Current.isLoading &&
    !panelQueries.panels.Backlog.isLoading &&
    !panelQueries.panels.Icebox.isLoading;

  useStoryDeepLink({
    projectId,
    allStories,
    isReady: arePanelsReady,
    setActiveStoryId,
    setExpandedStoryIds,
  });
  useEffect(() => {
    if (!projectId) return;
    retryRequestRef.current = () => bootstrapQuery.refetch().then(() => {});
  }, [bootstrapQuery.refetch, projectId]);

  useEffect(() => {
    if (bootstrapQuery.error instanceof Error) {
      const queryError = bootstrapQuery.error as QueryError;
      if (queryError.status === 401) {
        notifySessionExpired();
        return;
      }
      if (queryError.status === 403) {
        setForbidden(queryError.message);
        return;
      }
      setError(queryError.message);
      return;
    }
    setError(null);
  }, [bootstrapQuery.error, notifySessionExpired]);

  useEffect(() => {
    const panelStates = [
      panelQueries.panels.Done,
      panelQueries.panels.Current,
      panelQueries.panels.Backlog,
      panelQueries.panels.Icebox,
    ];
    const unauthorizedPanel = panelStates.find(
      (panel) => panel.statusCode === 401,
    );
    if (unauthorizedPanel) {
      notifySessionExpired();
      return;
    }
    const forbiddenPanel = panelStates.find(
      (panel) => panel.statusCode === 403,
    );
    if (forbiddenPanel && forbiddenPanel.error) {
      setForbidden(forbiddenPanel.error);
    }
  }, [
    notifySessionExpired,
    panelQueries.panels.Backlog.error,
    panelQueries.panels.Backlog.statusCode,
    panelQueries.panels.Current.error,
    panelQueries.panels.Current.statusCode,
    panelQueries.panels.Done.error,
    panelQueries.panels.Done.statusCode,
    panelQueries.panels.Icebox.error,
    panelQueries.panels.Icebox.statusCode,
  ]);

  // --- Filtering ---

  const filteredStories = useMemo(() => {
    let result = allStories;

    if (showUnestimatedOnly) {
      result = result.filter((s) => s.storyPoint === null);
    }

    if (activeTypes.length > 0) {
      result = result.filter((s) => activeTypes.includes(s.type));
    }

    return result;
  }, [activeTypes, allStories, showUnestimatedOnly]);

  const groupedStories = useMemo(() => {
    const matchesType = (story: Story) => {
      return activeTypes.length === 0 || activeTypes.includes(story.type);
    };
    const matchesEstimate = (story: Story) => {
      return !showUnestimatedOnly || story.storyPoint === null;
    };
    const filterStories = (input: Story[]) => {
      return input.filter(
        (story) => matchesType(story) && matchesEstimate(story),
      );
    };
    return {
      Done: filterStories(panelQueries.panels.Done.stories),
      Current: filterStories(panelQueries.panels.Current.stories),
      Backlog: filterStories(panelQueries.panels.Backlog.stories),
      Icebox: filterStories(panelQueries.panels.Icebox.stories),
    };
  }, [
    activeTypes,
    panelQueries.panels.Backlog.stories,
    panelQueries.panels.Current.stories,
    panelQueries.panels.Done.stories,
    panelQueries.panels.Icebox.stories,
    showUnestimatedOnly,
  ]);
  const currentAcceptedStories = useMemo(
    () => groupedStories.Current.filter((story) => story.status === "Accepted"),
    [groupedStories.Current],
  );
  const currentUnacceptedStories = useMemo(
    () => groupedStories.Current.filter((story) => story.status !== "Accepted"),
    [groupedStories.Current],
  );
  const currentBacklogCombinedStories = useMemo(() => {
    return [...groupedStories.Current, ...groupedStories.Backlog];
  }, [groupedStories.Backlog, groupedStories.Current]);
  const useLocalFilteredCount = activeTypes.length > 0 || showUnestimatedOnly;
  const useLocalFilteredPoints = activeTypes.length > 0 || showUnestimatedOnly;
  const currentBacklogCombinedCount = useLocalFilteredCount
    ? groupedStories.Current.length + groupedStories.Backlog.length
    : (panelQueries.panels.Current.total ?? groupedStories.Current.length) +
      (panelQueries.panels.Backlog.total ?? groupedStories.Backlog.length);
  const currentBacklogCombinedTotalPoints = useLocalFilteredPoints
    ? calculateTotalPoints(groupedStories.Current) +
      calculateTotalPoints(groupedStories.Backlog)
    : (panelQueries.panels.Current.totalPoints ??
        calculateTotalPoints(groupedStories.Current)) +
      (panelQueries.panels.Backlog.totalPoints ??
        calculateTotalPoints(groupedStories.Backlog));
  const currentBacklogCombinedPointsByIterationId = useMemo(() => {
    const pointsByIterationId: Record<string, number> = {};
    const applyPoints = (points: Record<string, number>) => {
      for (const [iterationId, totalPoints] of Object.entries(points)) {
        pointsByIterationId[iterationId] =
          (pointsByIterationId[iterationId] ?? 0) + totalPoints;
      }
    };
    if (useLocalFilteredPoints) {
      for (const story of currentBacklogCombinedStories) {
        if (!story.iterationId) continue;
        pointsByIterationId[story.iterationId] =
          (pointsByIterationId[story.iterationId] ?? 0) +
          (story.storyPoint ?? 0);
      }
      return pointsByIterationId;
    }
    applyPoints(panelQueries.panels.Current.pointsByIterationId);
    applyPoints(panelQueries.panels.Backlog.pointsByIterationId);
    return pointsByIterationId;
  }, [
    currentBacklogCombinedStories,
    panelQueries.panels.Backlog.pointsByIterationId,
    panelQueries.panels.Current.pointsByIterationId,
    useLocalFilteredPoints,
  ]);
  const shouldCombineCurrentBacklog =
    currentBacklogViewMode === "combined" &&
    visibility.Current &&
    visibility.Backlog;
  const displayVisiblePanels = useMemo<DisplayPanelType[]>(() => {
    if (isArchivedSearch) return ["Backlog"];
    const next: DisplayPanelType[] = [];
    for (const panel of visiblePanels) {
      if (
        shouldCombineCurrentBacklog &&
        (panel === "Current" || panel === "Backlog")
      ) {
        if (!next.includes("CurrentBacklogCombined")) {
          next.push("CurrentBacklogCombined");
        }
        continue;
      }
      next.push(panel);
    }
    return next;
  }, [isArchivedSearch, shouldCombineCurrentBacklog, visiblePanels]);
  const toolbarDefaultPanel: CreateTargetPanel = displayVisiblePanels.some(
    (panel) => panel === "Current" || panel === "CurrentBacklogCombined",
  )
    ? "Current"
    : "Icebox";
  const currentStoryIdSet = useMemo(
    () => new Set(groupedStories.Current.map((story) => story.id)),
    [groupedStories.Current],
  );
  const combinedIterationGroups = useMemo(() => {
    if (!shouldCombineCurrentBacklog) return [];
    return groupStoriesByIteration(currentBacklogCombinedStories, iterations, {
      panelType: "Backlog",
      velocity: velocity > 0 ? velocity : null,
      currentTotalPoints: useLocalFilteredPoints
        ? calculateTotalPoints(groupedStories.Current)
        : (panelQueries.panels.Current.totalPoints ??
          calculateTotalPoints(groupedStories.Current)),
      sprintDurationDays: projectData?.project?.sprintDurationDays ?? 14,
      iterationStartDay: projectData?.project?.iterationStartDay ?? 1,
      currentIterationEndDate: currentIteration?.endDate ?? null,
      currentIterationNumber: currentIteration?.iterationNumber ?? null,
      currentIterationId: currentIteration?.id ?? null,
      currentStoryIds: currentStoryIdSet,
      utilizationOverrideByIterationNumber,
      formatStartLabel: (date) =>
        t("storyMultiPanelScreen.iteration.start", { date }),
      startDateUnsetLabel: t("storyMultiPanelScreen.iteration.startUnset"),
    });
  }, [
    currentBacklogCombinedStories,
    shouldCombineCurrentBacklog,
    iterations,
    velocity,
    groupedStories.Current,
    panelQueries.panels.Current.totalPoints,
    projectData?.project?.sprintDurationDays,
    projectData?.project?.iterationStartDay,
    currentIteration?.endDate,
    currentIteration?.iterationNumber,
    currentIteration?.id,
    currentStoryIdSet,
    utilizationOverrideByIterationNumber,
    useLocalFilteredPoints,
    t,
  ]);
  const combinedPointsWithMergedBacklog = useMemo(() => {
    const currentIterationId = currentIteration?.id;
    if (!currentIterationId) return currentBacklogCombinedPointsByIterationId;
    const mergedGroup = combinedIterationGroups.find(
      (group) => group.iterationId === currentIterationId,
    );
    if (!mergedGroup) return currentBacklogCombinedPointsByIterationId;
    const mergedPoints = mergedGroup.stories.reduce(
      (sum, story) =>
        story.iterationId === null ? sum + (story.storyPoint ?? 0) : sum,
      0,
    );
    if (mergedPoints === 0) return currentBacklogCombinedPointsByIterationId;
    return {
      ...currentBacklogCombinedPointsByIterationId,
      [currentIterationId]:
        (currentBacklogCombinedPointsByIterationId[currentIterationId] ?? 0) +
        mergedPoints,
    };
  }, [
    combinedIterationGroups,
    currentBacklogCombinedPointsByIterationId,
    currentIteration?.id,
  ]);
  const combinedTargetPanelByGroupKey = useMemo(() => {
    const map = new Map<string, PanelType>();
    for (const group of combinedIterationGroups) {
      const mapsToCurrent =
        (currentIteration?.id !== undefined &&
          currentIteration?.id !== null &&
          group.iterationId === currentIteration.id) ||
        group.stories.some((story) => currentStoryIdSet.has(story.id));
      map.set(group.key, mapsToCurrent ? "Current" : "Backlog");
    }
    return map;
  }, [combinedIterationGroups, currentIteration?.id, currentStoryIdSet]);

  const panelDisplayCounts = useMemo<Record<PanelType, number | null>>(() => {
    if (useLocalFilteredCount) {
      return {
        Done: groupedStories.Done.length,
        Current: groupedStories.Current.length,
        Backlog: groupedStories.Backlog.length,
        Icebox: groupedStories.Icebox.length,
      };
    }

    return {
      Done: panelQueries.panels.Done.total,
      Current: panelQueries.panels.Current.total,
      Backlog: panelQueries.panels.Backlog.total,
      Icebox: panelQueries.panels.Icebox.total,
    };
  }, [useLocalFilteredCount, panelQueries.panels, groupedStories]);
  const panelDisplayTotalPoints = useMemo<
    Record<PanelType, number | null>
  >(() => {
    if (useLocalFilteredPoints) {
      return {
        Done: calculateTotalPoints(groupedStories.Done),
        Current: calculateTotalPoints(groupedStories.Current),
        Backlog: calculateTotalPoints(groupedStories.Backlog),
        Icebox: calculateTotalPoints(groupedStories.Icebox),
      };
    }

    return {
      Done: panelQueries.panels.Done.totalPoints,
      Current: panelQueries.panels.Current.totalPoints,
      Backlog: panelQueries.panels.Backlog.totalPoints,
      Icebox: panelQueries.panels.Icebox.totalPoints,
    };
  }, [groupedStories, panelQueries.panels, useLocalFilteredPoints]);
  const panelIterationPointsById = useMemo<
    Record<PanelType, Record<string, number>>
  >(() => {
    if (useLocalFilteredPoints) {
      const toMap = (stories: Story[]) => {
        const map: Record<string, number> = {};
        for (const story of stories) {
          if (!story.iterationId) continue;
          map[story.iterationId] =
            (map[story.iterationId] ?? 0) + (story.storyPoint ?? 0);
        }
        return map;
      };
      return {
        Done: toMap(groupedStories.Done),
        Current: toMap(groupedStories.Current),
        Backlog: toMap(groupedStories.Backlog),
        Icebox: toMap(groupedStories.Icebox),
      };
    }
    return {
      Done: panelQueries.panels.Done.pointsByIterationId,
      Current: panelQueries.panels.Current.pointsByIterationId,
      Backlog: panelQueries.panels.Backlog.pointsByIterationId,
      Icebox: panelQueries.panels.Icebox.pointsByIterationId,
    };
  }, [groupedStories, panelQueries.panels, useLocalFilteredPoints]);

  // --- Selected story IDs (visible only) ---

  const allVisibleStoryIds = useMemo(
    () => new Set(filteredStories.map((s) => s.id)),
    [filteredStories],
  );

  const selectedVisibleStoryIds = useMemo(
    () =>
      Array.from(selectedStoryIds).filter((id) => allVisibleStoryIds.has(id)),
    [selectedStoryIds, allVisibleStoryIds],
  );
  const selectedVisibleStories = useMemo(() => {
    const selectedIdSet = new Set(selectedVisibleStoryIds);
    return allStories.filter((story) => selectedIdSet.has(story.id));
  }, [allStories, selectedVisibleStoryIds]);
  const isBulkStatusAllowed = (status: StoryStatus) =>
    selectedVisibleStories.every((story) =>
      canTransitionStoryStatus(story.status, status),
    );

  useEffect(() => {
    setSelectedStoryIds((current) => {
      const next = new Set<string>();
      for (const id of current) {
        if (allVisibleStoryIds.has(id)) {
          next.add(id);
        }
      }
      return next;
    });
  }, [allVisibleStoryIds]);

  // --- Status change ---

  useEffect(() => {
    statusSaveQueue.attachScreen();
  }, [statusSaveQueue]);

  // The queue saves through whichever board of this project is ready.
  useEffect(() => {
    if (isBootstrapping) return;
    statusSaveQueue.setHandlers({
      save: statusMutation.mutateAsync,
      apply: panelQueries.applySavedStory,
      refetchAll: panelQueries.refetchAll,
      onFailure: (story, status, error, fromEarlierScreen) => {
        retryRequestRef.current = () => handleStatusChange(story, status);
        // The screen that started the save showed its error to nobody.
        if (fromEarlierScreen && error instanceof Error) {
          setError(error.message);
        }
      },
    });
  });

  // Lists read while a save is in flight still have the old status.
  const { Done, Current, Backlog, Icebox } = panelQueries.panels;
  useEffect(() => {
    const loaded = [
      ...Done.stories,
      ...Current.stories,
      ...Backlog.stories,
      ...Icebox.stories,
    ];
    for (const optimistic of statusSaveQueue.getOptimisticStories()) {
      const story = loaded.find((item) => item.id === optimistic.id);
      if (!story || story.status === optimistic.status) continue;
      panelQueries.applyStoryUpdate({
        ...story,
        status: optimistic.status,
        iterationId: optimistic.iterationId,
        isIcebox: optimistic.isIcebox,
      });
    }
  }, [
    Done.stories,
    Current.stories,
    Backlog.stories,
    Icebox.stories,
    statusSaveQueue,
    panelQueries,
  ]);

  const handleStatusChange = async (story: Story, nextStatus: StoryStatus) => {
    if (readOnly) return;
    retryRequestRef.current = () => handleStatusChange(story, nextStatus);
    setError(null);

    const optimisticBase =
      statusSaveQueue.getOptimisticStory(story.id) ?? story;
    const shouldAssignCurrentIteration =
      IN_PROGRESS_STATUSES.has(nextStatus) &&
      optimisticBase.iterationId === null &&
      !optimisticBase.isIcebox &&
      currentIteration?.id;
    const shouldClearIteration =
      BACKLOG_STATUSES.has(nextStatus) &&
      optimisticBase.iterationId !== null &&
      (!currentIteration?.id ||
        optimisticBase.iterationId !== currentIteration.id);

    const optimisticStory: Story = {
      ...optimisticBase,
      status: nextStatus,
      iterationId: shouldAssignCurrentIteration
        ? currentIteration.id
        : shouldClearIteration
          ? null
          : optimisticBase.iterationId,
      isIcebox:
        IN_PROGRESS_STATUSES.has(nextStatus) && optimisticBase.isIcebox
          ? false
          : optimisticBase.isIcebox,
    };
    panelQueries.applySavedStory(optimisticStory);
    statusSaveQueue.enqueue(
      story,
      optimisticStory,
      nextStatus,
      currentIteration?.id ?? null,
    );
  };

  // --- Delete ---

  const handleDelete = async () => {
    if (!pendingDeleteStory) return;

    retryRequestRef.current = handleDelete;
    setDeletingStoryId(pendingDeleteStory.id);
    setError(null);

    try {
      await deleteStoryMutation.mutateAsync({ story: pendingDeleteStory });
      setPendingDeleteStory(null);
    } catch {
      // Rollback and toast are handled in the mutation hook.
    } finally {
      setDeletingStoryId(null);
    }
  };

  // --- Bulk operations ---

  const handleBulkStatusChange = async () => {
    if (readOnly || !projectId || selectedVisibleStoryIds.length === 0) return;

    retryRequestRef.current = handleBulkStatusChange;
    setError(null);

    try {
      await bulkStatusMutation.mutateAsync({
        storyIds: selectedVisibleStoryIds,
        stories: selectedVisibleStories,
        status: bulkStatus,
        currentIterationId: currentIteration?.id ?? null,
      });
      setSelectedStoryIds(new Set());
    } catch {
      // Rollback and toast are handled in the mutation hook.
    }
  };

  const handleBulkAddLabel = async () => {
    const bulkLabel = projectLabels.find((label) => label.id === bulkLabelId);
    if (
      readOnly ||
      !projectId ||
      selectedVisibleStoryIds.length === 0 ||
      !bulkLabel
    )
      return;

    retryRequestRef.current = handleBulkAddLabel;
    setError(null);

    try {
      await bulkLabelMutation.mutateAsync({
        storyIds: selectedVisibleStoryIds,
        stories: selectedVisibleStories,
        labelId: bulkLabel.id,
        labelName: bulkLabel.name,
      });
      setSelectedStoryIds(new Set());
    } catch {
      // Rollback and toast are handled in the mutation hook.
    }
  };

  // --- Drag-and-drop: cross-panel transfer + within-panel reorder ---

  const findPanelByStoryId = useCallback(
    (storyId: string): PanelType | null => {
      if (shouldCombineCurrentBacklog) {
        const story = currentBacklogCombinedStories.find(
          (item) => item.id === storyId,
        );
        if (story) {
          return currentStoryIdSet.has(story.id) ? "Current" : "Backlog";
        }
      }
      for (const panel of ["Done", "Current", "Backlog", "Icebox"] as const) {
        const panelStories =
          panel === "Current" ? groupedStories.Current : groupedStories[panel];
        if (panelStories.some((story) => story.id === storyId)) {
          return panel;
        }
      }
      return null;
    },
    [
      currentBacklogCombinedStories,
      currentStoryIdSet,
      groupedStories,
      shouldCombineCurrentBacklog,
    ],
  );

  const persistPanelOrder = async (
    panel: PanelType,
    reordered: Story[],
    rollbackStories: Story[],
    isSuperseded: () => boolean,
    move?: { storyId: string; placement: StoryMovePlacement },
  ): Promise<boolean> => {
    if (!projectId) return false;

    return persistStoryReorder({
      projectId,
      sourcePanel: panel,
      optimisticReordered: reordered,
      move,
      rollbackStories,
      isLatestRequest: () => !isSuperseded(),
      replacePanelStories: panelQueries.replacePanelStories,
      applyExistingStoriesInPanel: panelQueries.applyExistingStoriesInPanel,
      applyStoryPositions: panelQueries.applyStoryPositions,
      invalidatePanel: (targetPanel) =>
        panelQueries.invalidatePanels({
          panels: [targetPanel],
          refetchType: "none",
        }),
      // A screen error would replace the board and hide the restored order.
      setError: (message) => showToast("error", message),
      notifySessionExpired,
      showSuccessToast: () =>
        showToast("success", t("storyMultiPanelScreen.toast.reorderSaved")),
      showErrorToast: () =>
        showToast("error", t("storyMultiPanelScreen.toast.reorderFailed")),
    });
  };

  const enqueueDropSave = (
    save: (isSuperseded: () => boolean) => Promise<boolean>,
  ) => enqueueDropSaveRef.current(save, () => panelQueries.refetchAll());

  // Every loaded row of a panel that can be dropped into, filtered ones included.
  const loadedDropRows = (panel: PanelType) =>
    panelQueries.panels[panel].stories
      .filter((story) => panel !== "Current" || story.status !== "Accepted")
      .sort((a, b) => a.position - b.position);

  const resolveCombinedGroupLastStoryId = (
    overIdStr: string,
    activeId: string,
    targetPanel: PanelType,
  ): string | null => {
    if (
      !shouldCombineCurrentBacklog ||
      !overIdStr.startsWith(COMBINED_GROUP_DROP_ZONE_PREFIX)
    ) {
      return null;
    }
    const encodedGroupKey = overIdStr.slice(
      COMBINED_GROUP_DROP_ZONE_PREFIX.length,
    );
    let groupKey = encodedGroupKey;
    try {
      groupKey = decodeURIComponent(encodedGroupKey);
    } catch {
      groupKey = encodedGroupKey;
    }
    const group = combinedIterationGroups.find((g) => g.key === groupKey);
    const candidates =
      group?.stories.filter(
        (story) =>
          story.id !== activeId &&
          (targetPanel === "Current"
            ? currentStoryIdSet.has(story.id) && story.status !== "Accepted"
            : !currentStoryIdSet.has(story.id)),
      ) ?? [];
    return candidates[candidates.length - 1]?.id ?? null;
  };

  const dropAllowanceBase = useMemo(
    () => ({
      projectId,
      findPanelByStoryId,
      shouldCombineCurrentBacklog,
      combinedGroupDropZonePrefix: COMBINED_GROUP_DROP_ZONE_PREFIX,
      combinedTargetPanelByGroupKey,
      allStories,
      currentIterationId: currentIteration?.id ?? null,
      groupedStories,
      currentUnacceptedStories,
    }),
    [
      projectId,
      findPanelByStoryId,
      shouldCombineCurrentBacklog,
      combinedTargetPanelByGroupKey,
      allStories,
      currentIteration?.id,
      groupedStories,
      currentUnacceptedStories,
    ],
  );

  const handleDragEnd = async (event: DragEndEvent) => {
    const overId = event.over?.id;
    if (!overId || !projectId) return;

    const activeId = String(event.active.id);
    const overIdStr = String(overId);
    const { sourcePanel, targetPanel } = describeStoryMultiPanelDrop({
      ...dropAllowanceBase,
      activeStoryId: activeId,
      overId,
    });
    if (!sourcePanel || !targetPanel) return;
    const groupStartStoryId = event.over?.data.current?.groupStartStoryId as
      | string
      | null
      | undefined;

    // Cross-panel transfer matrix
    if (sourcePanel !== targetPanel) {
      if (
        targetPanel === "Backlog" ||
        targetPanel === "Current" ||
        targetPanel === "Icebox"
      ) {
        const originalStory = allStories.find((s) => s.id === activeId);
        if (!originalStory) return;
        const plan = planStoryMoveToPanel({
          story: originalStory,
          targetPanel,
          currentIterationId: currentIteration?.id ?? null,
        });
        if (!plan.ok) {
          showToast(
            "error",
            t(
              `storyMultiPanelScreen.moveError.${plan.errorKey}`,
              plan.errorParams,
            ),
          );
          return;
        }
        setError(null);

        const targetStories = [
          ...(targetPanel === "Backlog"
            ? groupedStories.Backlog
            : targetPanel === "Current"
              ? currentUnacceptedStories
              : groupedStories.Icebox),
        ].sort((a, b) => a.position - b.position);
        const groupLastStoryId = resolveCombinedGroupLastStoryId(
          overIdStr,
          activeId,
          targetPanel,
        );
        const movedStory: Story = {
          ...originalStory,
          status: plan.targetStatus,
          iterationId: plan.targetIterationId,
          isIcebox: plan.targetIsIcebox,
        };
        const { reordered, placement } = insertStoryAtDropTarget(
          targetStories,
          movedStory,
          {
            overId: overIdStr,
            groupStartStoryId,
            groupEndStoryId: groupLastStoryId,
          },
        );
        const loadedRows = loadedDropRows(targetPanel);
        const dropOrder = placement
          ? reindexStoriesPosition(
              insertStoryAtPlacement(loadedRows, movedStory, placement),
            )
          : undefined;
        const dropPosition =
          dropOrder?.find((s) => s.id === activeId)?.position ??
          movedStory.position;

        const snapshot = await showPanelMove({
          movedStory,
          targetPanel,
          dropOrder,
        });

        await enqueueDropSave(async (isSuperseded) => {
          let savedStory: Story;
          try {
            savedStory = await movePanelMutation.mutateAsync({
              story: originalStory,
              targetPanel,
              plan,
              snapshot,
              dropPosition,
              isSuperseded,
            });
          } catch {
            // Rollback and toast are handled in the mutation hook.
            return false;
          }
          if (!placement) return true;
          const rollbackStories = [...loadedRows, savedStory].sort(
            (a, b) => a.position - b.position,
          );
          return persistPanelOrder(
            targetPanel,
            reordered,
            rollbackStories,
            isSuperseded,
            { storyId: savedStory.id, placement },
          );
        });
      }
      // Done panel is read-only.
      return;
    }

    // Within-panel reorder (Backlog / Current / Icebox).
    // In combined mode, keep same-logical-panel reorder enabled so behavior
    // stays consistent with split mode.
    const reorderTargetStories =
      sourcePanel === "Backlog"
        ? groupedStories.Backlog
        : sourcePanel === "Current"
          ? currentUnacceptedStories
          : sourcePanel === "Icebox"
            ? groupedStories.Icebox
            : null;
    if (!reorderTargetStories) return;

    const sorted = [...reorderTargetStories].sort(
      (a, b) => a.position - b.position,
    );
    const groupLastStoryId = resolveCombinedGroupLastStoryId(
      overIdStr,
      activeId,
      sourcePanel,
    );
    if (
      !groupLastStoryId &&
      shouldCombineCurrentBacklog &&
      overIdStr.startsWith(COMBINED_GROUP_DROP_ZONE_PREFIX)
    ) {
      return;
    }
    const reordered = groupLastStoryId
      ? moveStoryAfterAnchor(sorted, activeId, groupLastStoryId)
      : groupStartStoryId
        ? moveStoryBeforeAnchor(sorted, activeId, groupStartStoryId)
        : reorderStoriesById(
            sorted,
            activeId,
            overIdStr.startsWith("drop-zone-")
              ? (sorted[sorted.length - 1]?.id ?? overIdStr)
              : overIdStr,
          );
    if (!reordered) return;

    const rollbackStories = panelQueries.panels[sourcePanel].stories;
    const displayOrder = reindexStoriesPosition(
      reorderWithinSlots(loadedDropRows(sourcePanel), reordered),
    );
    await panelQueries.cancelPanels({ panels: [sourcePanel] });
    panelQueries.replacePanelStories(sourcePanel, displayOrder);
    await enqueueDropSave((isSuperseded) =>
      persistPanelOrder(sourcePanel, reordered, rollbackStories, isSuperseded),
    );
  };

  const [dragState, setDragState] = useState<StoryDragState>(
    IDLE_STORY_DRAG_STATE,
  );

  const handleDndDragTarget = useCallback(
    (event: DragMoveEvent | DragOverEvent) => {
      const activeStoryId = String(event.active.id);
      const description = describeStoryMultiPanelDrop({
        ...dropAllowanceBase,
        activeStoryId,
        overId: event.over?.id,
      });
      document.body.style.cursor = description.allowed
        ? "grabbing"
        : "not-allowed";
      const overId = event.over ? String(event.over.id) : null;
      setDragState((current) =>
        current.activeStoryId === activeStoryId &&
        current.overId === overId &&
        current.allowed === description.allowed &&
        current.targetPanel === description.targetPanel
          ? current
          : {
              activeStoryId,
              overId,
              allowed: description.allowed,
              sourcePanel: description.sourcePanel,
              targetPanel: description.targetPanel,
            },
      );
    },
    [dropAllowanceBase],
  );

  const handleDndDragStart = useCallback((event: DragStartEvent) => {
    document.body.style.cursor = "grabbing";
    setDragState({
      ...IDLE_STORY_DRAG_STATE,
      activeStoryId: String(event.active.id),
    });
  }, []);

  const reducedMotion = usePrefersReducedMotion();
  const dropRef = useRef<StoryDrop>({ kind: "land", restoreScroll: () => {} });
  const dropAnimation = useMemo(
    () => createStoryDropAnimation(() => dropRef.current),
    [],
  );
  const rememberDrop = (event: DragEndEvent) => {
    const drop = describeStoryMultiPanelDrop({
      ...dropAllowanceBase,
      activeStoryId: String(event.active.id),
      overId: event.over?.id,
    });
    dropRef.current = {
      kind:
        !readOnly && drop.allowed && drop.sourcePanel !== drop.targetPanel
          ? "fade"
          : "land",
      restoreScroll: captureScroll(String(event.active.id)),
    };
  };

  const resetDndBodyCursor = useCallback(() => {
    document.body.style.cursor = "";
    setDragState(IDLE_STORY_DRAG_STATE);
  }, []);

  const draggingStory = dragState.activeStoryId
    ? (allStories.find((story) => story.id === dragState.activeStoryId) ?? null)
    : null;

  // --- Selection helpers ---

  const handleSelect = (storyId: string, selected: boolean) => {
    setSelectedStoryIds((current) => {
      const next = new Set(current);
      if (selected) {
        next.add(storyId);
      } else {
        next.delete(storyId);
      }
      return next;
    });
  };

  const allVisibleSelected =
    filteredStories.length > 0 &&
    selectedVisibleStoryIds.length === filteredStories.length;
  const hasActiveFilters =
    searchQuery.length > 0 ||
    activeTypes.length > 0 ||
    showUnestimatedOnly ||
    activeOwners.length > 0 ||
    activeLabelIds.length > 0;
  const hasPanelErrors =
    Boolean(panelQueries.panels.Done.error) ||
    Boolean(panelQueries.panels.Current.error) ||
    Boolean(panelQueries.panels.Backlog.error) ||
    Boolean(panelQueries.panels.Icebox.error);

  const handleLoadMore = useCallback(
    (panel: PanelType) => {
      void panelQueries.panels[panel].fetchNextPage();
    },
    [panelQueries.panels],
  );

  const orderedVisibleStories = useMemo(() => {
    const orderedPanels =
      breakpoint === "sm" ? [activeTab] : displayVisiblePanels;
    return orderedPanels.flatMap((panel) =>
      panel === "CurrentBacklogCombined"
        ? currentBacklogCombinedStories
        : groupedStories[panel],
    );
  }, [
    activeTab,
    breakpoint,
    currentBacklogCombinedStories,
    displayVisiblePanels,
    groupedStories,
  ]);

  useEffect(() => {
    if (orderedVisibleStories.length === 0) {
      setActiveStoryId(null);
      return;
    }
    if (
      activeStoryId &&
      orderedVisibleStories.some((story) => story.id === activeStoryId)
    ) {
      return;
    }
    setActiveStoryId(orderedVisibleStories[0]?.id ?? null);
  }, [activeStoryId, orderedVisibleStories]);

  const isNoSearchResults =
    hasActiveFilters && filteredStories.length === 0 && !hasPanelErrors;
  const isBoardRendered =
    !isBootstrapping && !error && !forbidden && !isNoSearchResults;
  const shortcutCreatePanels = useMemo(() => {
    // アーカイブの検索結果は Backlog の枠を借りて表示するだけで、作成先ではない。
    if (!isBoardRendered || isArchivedSearch) {
      return new Set<CreateTargetPanel | null>();
    }
    // 狭い画面では選択中タブのパネルしか描画されず、他を指定するとフォームが見えない。
    const renderedPanels =
      breakpoint === "sm"
        ? [
            displayVisiblePanels.includes(activeTab)
              ? activeTab
              : displayVisiblePanels[0],
          ]
        : displayVisiblePanels;
    return new Set<CreateTargetPanel | null>(
      renderedPanels.flatMap((panel) =>
        panel === "CurrentBacklogCombined"
          ? ["Current", "Backlog"]
          : panel
            ? [toCreateTargetPanel(panel)]
            : [],
      ),
    );
  }, [
    activeTab,
    breakpoint,
    displayVisiblePanels,
    isArchivedSearch,
    isBoardRendered,
  ]);
  const openCreateForm = useCallback(
    (panel: CreateTargetPanel, forCurrent = false) => {
      if (readOnly || createSubmittingRef.current) return;
      setCreateTargetPanel((current) => (current === panel ? current : panel));
      setCreateOpenedForCurrent(forCurrent);
      setCreateError(null);
    },
    [readOnly],
  );

  const closeCreateForm = useCallback(() => {
    setCreateTargetPanel(null);
    setCreateError(null);
    setCreateTitle("");
    setCreateStoryType("feature");
    setCreateOpenedForCurrent(false);
    setCreateReleaseDate("");
    setCreateSubmitting(false);
  }, []);

  const submitInlineStory = useCallback(
    async (storyType: StoryType) => {
      if (readOnly || !projectId || !createTargetPanel) return;
      if (createSubmittingRef.current) return;
      const isRelease = storyType === "release";
      const title = createTitle.trim();
      if (!title) {
        setCreateError({
          type: "translation",
          key: isRelease
            ? "storyMultiPanelScreen.create.requiredReleaseName"
            : "storyMultiPanelScreen.create.requiredTitle",
        });
        return;
      }
      // Release marker は Backlog にだけ置くので、結合表示の Add Story が Current 宛てでも Backlog に作る。
      const targetPanel = isRelease ? "Backlog" : createTargetPanel;
      createSubmittingRef.current = true;
      setCreateSubmitting(true);
      setCreateError(null);
      try {
        const response = await fetch(projectStoriesApiPath(projectId), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            title,
            panel: toCreatePayloadPanel(targetPanel),
            status: "Unstarted",
            type: storyType,
            ...(isRelease ? { releaseDate: createReleaseDate || null } : {}),
          }),
        });
        if (!response.ok) {
          if (isAuthError(response.status)) {
            notifySessionExpired();
            return;
          }
          setCreateError({
            type: "message",
            message: await parseErrorMessage(response),
          });
          return;
        }
        if (isRelease) {
          void panelQueries.invalidatePanels({
            panels: ["Backlog"],
            refetchType: "active",
          });
          closeCreateForm();
          return;
        }
        const payload = (await response.json()) as { story?: Story };
        const createdStory = payload.story;
        if (!createdStory) {
          setCreateError({
            type: "translation",
            key: "storyMultiPanelScreen.create.invalidResponse",
          });
          return;
        }
        if (
          createdStory.iterationId &&
          createdStory.iterationId !== currentIteration?.id
        ) {
          // The server created the current iteration, so the loaded one is stale.
          await queryClient.invalidateQueries({
            queryKey: storyQueryKeys.projectBootstrap(projectId),
          });
          void panelQueries.invalidatePanels({
            panels: ["Current", "Backlog"],
            refetchType: "active",
          });
        } else {
          panelQueries.applyStoryUpdate(createdStory);
        }
        setExpandedStoryIds((current) => new Set(current).add(createdStory.id));
        setActiveStoryId(createdStory.id);
        showToast(
          "success",
          t("storyMultiPanelScreen.toast.storyCreated", {
            title: createdStory.title,
          }),
        );
        closeCreateForm();
      } catch {
        setCreateError({
          type: "translation",
          key: "storyMultiPanelScreen.create.requestFailed",
        });
      } finally {
        createSubmittingRef.current = false;
        setCreateSubmitting(false);
      }
    },
    [
      closeCreateForm,
      createTargetPanel,
      createReleaseDate,
      createTitle,
      currentIteration?.id,
      notifySessionExpired,
      panelQueries,
      projectId,
      queryClient,
      readOnly,
      showToast,
      t,
    ],
  );

  const openCreateFormByShortcut = useCallback(
    (panel: CreateTargetPanel, forCurrent = false) => {
      // 描画されないパネルを指定すると、後で現れたときにフォームが勝手に開く。
      if (!shortcutCreatePanels.has(panel)) return false;
      if (document.querySelector("[aria-modal='true']")) return false;
      if (readOnly || createSubmittingRef.current) return false;
      openCreateForm(panel, forCurrent);
      document.getElementById(`create-story-${panel}`)?.focus();
      return true;
    },
    [openCreateForm, readOnly, shortcutCreatePanels],
  );

  const keyboardShortcuts = useMemo<KeyboardShortcut[]>(() => {
    const shortcuts: KeyboardShortcut[] = [
      {
        key: "?",
        shift: true,
        action: (event) => {
          event.preventDefault();
          setShowShortcutHelp((current) => !current);
        },
        description: "Show keyboard shortcuts",
      },
      {
        key: "Escape",
        allowInInput: true,
        action: () => {
          setShowShortcutHelp(false);
          if (createTargetPanel !== null && !createSubmittingRef.current) {
            closeCreateForm();
          }
        },
        description: "Close dialogs/forms",
      },
      {
        key: "c",
        action: (event) => {
          event.preventDefault();
          openCreateFormByShortcut(toolbarDefaultPanel);
        },
        description: "Open inline create form",
      },
      {
        key: "x",
        action: (event) => {
          event.preventDefault();
          if (!activeStoryId) return;
          handleSelect(activeStoryId, !selectedStoryIds.has(activeStoryId));
        },
        description: "Toggle active story selection",
      },
      {
        key: "j",
        action: (event) => {
          event.preventDefault();
          if (showShortcutHelp || orderedVisibleStories.length === 0) return;
          const currentIndex = activeStoryId
            ? orderedVisibleStories.findIndex((s) => s.id === activeStoryId)
            : -1;
          const nextIndex =
            currentIndex >= 0
              ? Math.min(currentIndex + 1, orderedVisibleStories.length - 1)
              : 0;
          const nextStory = orderedVisibleStories[nextIndex];
          if (!nextStory) return;
          setActiveStoryId(nextStory.id);
          setSelectedStoryIds(new Set([nextStory.id]));
        },
        description: "Move selection down",
      },
      {
        key: "k",
        action: (event) => {
          event.preventDefault();
          if (showShortcutHelp || orderedVisibleStories.length === 0) return;
          const currentIndex = activeStoryId
            ? orderedVisibleStories.findIndex((s) => s.id === activeStoryId)
            : -1;
          const nextIndex =
            currentIndex >= 0 ? Math.max(currentIndex - 1, 0) : 0;
          const nextStory = orderedVisibleStories[nextIndex];
          if (!nextStory) return;
          setActiveStoryId(nextStory.id);
          setSelectedStoryIds(new Set([nextStory.id]));
        },
        description: "Move selection up",
      },
      {
        key: "s",
        ctrl: true,
        action: (event) => {
          event.preventDefault();
          void handleBulkStatusChange();
        },
        description: "Apply bulk status change",
      },
      {
        key: "s",
        meta: true,
        action: (event) => {
          event.preventDefault();
          void handleBulkStatusChange();
        },
        description: "Apply bulk status change",
      },
    ];
    for (const [key, panel] of PANEL_CREATE_SHORTCUTS) {
      shortcuts.push({
        key,
        action: (event) => {
          event.preventDefault();
          if (!openCreateFormByShortcut(panel, panel === "Current")) return;
          if (panel !== "Current") return;
          // Release は Backlog に作られるので、他のフォームで選んだ種別を持ち込まない。
          setCreateStoryType((current) =>
            current === "release" ? "feature" : current,
          );
        },
        description: `Open inline create form in ${panel}`,
      });
    }
    for (const [key, status] of SHORTCUT_STATUS_KEYS) {
      shortcuts.push({
        key,
        action: (event) => {
          event.preventDefault();
          if (!activeStoryId) return;
          const target = allStories.find((story) => story.id === activeStoryId);
          if (
            !target ||
            target.status === status ||
            !canTransitionStoryStatus(target.status, status)
          )
            return;
          void handleStatusChange(target, status);
        },
        description: `Change active story status to ${status}`,
      });
    }
    return shortcuts;
  }, [
    activeStoryId,
    allStories,
    closeCreateForm,
    createTargetPanel,
    handleBulkStatusChange,
    openCreateFormByShortcut,
    orderedVisibleStories,
    selectedStoryIds,
    showShortcutHelp,
    toolbarDefaultPanel,
  ]);

  useKeyboardShortcuts(keyboardShortcuts);

  const handleOpenPoker = (storyId: string) => {
    void (async () => {
      if (!projectId) return;
      if (pokerSessionState.session?.storyId === storyId) {
        const next = new URLSearchParams(searchParams);
        next.set("poker", storyId);
        setIsPokerPanelCollapsed(false);
        setSearchParams(next);
        return;
      }
      try {
        const response = await fetch(
          projectPlanningPokerSessionsApiPath(projectId),
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ storyId, replaceActive: true }),
          },
        );
        if (!response.ok) {
          showToast("error", await parseErrorMessage(response));
          return;
        }
        const payload = (await response.json()) as {
          session: typeof pokerSessionState.session;
        };
        pokerSessionState.setSession(payload.session);
        const next = new URLSearchParams(searchParams);
        next.set("poker", storyId);
        setIsPokerPanelCollapsed(false);
        setSearchParams(next);
      } catch {
        showToast("error", t("storyMultiPanelScreen.toast.pokerSwitchFailed"));
      }
    })();
  };

  // --- Render ---

  if (forbidden) {
    return (
      <PermissionDenied
        message={forbidden}
        nextAction={t("storyMultiPanelScreen.permission.nextAction")}
        retryHint={t("storyMultiPanelScreen.permission.retryHint")}
        onRetry={() => {
          setForbidden(null);
          void retryRequestRef.current?.();
        }}
        backTo="/projects"
      />
    );
  }

  const storyInlineEdit = projectData?.project
    ? {
        onStoryUpdated: panelQueries.applyStoryUpdate,
        pointScale:
          projectData.project.pointScale &&
          projectData.project.pointScale.length > 0
            ? projectData.project.pointScale
            : [...DEFAULT_STORY_POINTS],
        estimateBugs: projectData.project.estimateBugs ?? true,
        estimateChores: projectData.project.estimateChores ?? true,
      }
    : null;

  const panelSharedProps = {
    storyInlineEdit,
    expandedStoryIds,
    onToggleExpand: handleToggleExpand,
    selectedStoryIds,
    projectLabels,
    showLabels,
    onStatusChange: (story: Story, status: StoryStatus) => {
      void handleStatusChange(story, status);
    },
    onSelect: handleSelect,
    renderExpandedContent: (story: Story) => (
      <StoryAccordionDetail
        story={story}
        mentionCandidates={memberOptions}
        onStoryUpdated={panelQueries.applyStoryUpdate}
      />
    ),
    renderSubHeaderContent: (story: Story) => (
      <StoryAccordionSubHeader
        story={story}
        memberOptions={memberOptions}
        onDelete={setPendingDeleteStory}
        isDeleting={deletingStoryId === story.id}
        onStoryUpdated={panelQueries.applyStoryUpdate}
        onOpenPoker={handleOpenPoker}
      />
    ),
  };

  const renderPanel = (panel: DisplayPanelType) => (
    <StoryPanel
      key={panel}
      panelType={panel === "CurrentBacklogCombined" ? "Backlog" : panel}
      panelLabelOverride={
        isArchivedSearch
          ? t("storyMultiPanelScreen.search.archived")
          : panel === "CurrentBacklogCombined"
            ? "Current + Backlog"
            : undefined
      }
      panelTestIdOverride={panel}
      dragProps={
        breakpoint === "sm" || isArchivedSearch
          ? undefined
          : panelHeaderDrag(
              panel === "CurrentBacklogCombined"
                ? ["Current", "Backlog"]
                : [panel],
            )
      }
      headerAction={(() => {
        const targetPanel =
          panel === "CurrentBacklogCombined" && createTargetPanel === "Backlog"
            ? "Backlog"
            : toCreateTargetPanel(panel);
        if (!projectId || !targetPanel) return null;
        const isOpen = createTargetPanel === targetPanel && !isArchivedSearch;
        const canCreateRelease =
          panel === "Backlog" ||
          (panel === "CurrentBacklogCombined" && !createOpenedForCurrent);
        const selectedType =
          createStoryType === "release" && !canCreateRelease
            ? "feature"
            : createStoryType;
        const isRelease = selectedType === "release";
        const errorId = `create-story-error-${targetPanel}`;
        return (
          <Popover
            open={isOpen}
            onOpenChange={(open) => {
              if (open) openCreateForm(targetPanel);
            }}
          >
            <PopoverTrigger asChild>
              <button
                type="button"
                className="ui-focus ui-hit-target text-xs font-medium text-[var(--color-link)] enabled:cursor-pointer enabled:hover:text-[var(--color-link-hover)] enabled:hover:underline disabled:cursor-not-allowed disabled:text-[var(--color-on-disabled)]"
                aria-label={t("storyMultiPanelScreen.create.buttonLabel")}
                disabled={readOnly || createSubmitting || isArchivedSearch}
              >
                {t("storyMultiPanelScreen.create.button")}
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              aria-label={t("storyMultiPanelScreen.create.dialogLabel")}
              className="max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[var(--radix-popover-content-available-width)] overflow-y-auto p-2"
              onInteractOutside={(event) => event.preventDefault()}
              onCloseAutoFocus={(event) => {
                // 別のパネルのフォームへ切り替えたときは、閉じる側にフォーカスを戻さない。
                if (createTargetPanelRef.current !== null) {
                  event.preventDefault();
                }
              }}
              onEscapeKeyDown={(event) => {
                event.preventDefault();
                if (!createSubmittingRef.current) closeCreateForm();
              }}
            >
              <form
                key={targetPanel}
                className="flex flex-col gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitInlineStory(selectedType);
                }}
              >
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`create-story-type-${targetPanel}`}
                    className="text-xs font-medium text-gray-700"
                  >
                    {t("storyMultiPanelScreen.create.type")}
                  </label>
                  <select
                    id={`create-story-type-${targetPanel}`}
                    className="ui-field ui-focus ui-hit-target w-full rounded border border-gray-300 px-2 py-1 text-xs"
                    value={selectedType}
                    disabled={createSubmitting}
                    onChange={(event) => {
                      setCreateStoryType(event.target.value as StoryType);
                      if (createError) setCreateError(null);
                    }}
                  >
                    {(canCreateRelease
                      ? STORY_TYPES
                      : NON_RELEASE_STORY_TYPES
                    ).map((storyType) => (
                      <option key={storyType} value={storyType}>
                        {t(`storyMultiPanelScreen.create.types.${storyType}`)}
                      </option>
                    ))}
                  </select>
                </div>
                <label
                  className="sr-only"
                  htmlFor={`create-story-${targetPanel}`}
                >
                  {t(
                    isRelease
                      ? "storyMultiPanelScreen.create.releaseName"
                      : "storyMultiPanelScreen.create.title",
                  )}
                </label>
                <AutoGrowSingleLineTextarea
                  id={`create-story-${targetPanel}`}
                  rows={1}
                  className="ui-focus ui-hit-target w-full resize-none rounded border border-gray-300 px-2 py-1 text-xs"
                  placeholder={t(
                    isRelease
                      ? "storyMultiPanelScreen.create.releaseNamePlaceholder"
                      : "storyMultiPanelScreen.create.placeholder",
                  )}
                  aria-describedby={createError ? errorId : undefined}
                  value={createTitle}
                  autoFocus
                  onChange={(value) => {
                    setCreateTitle(value);
                    if (createError) setCreateError(null);
                  }}
                  onEnterKey={(textarea) => textarea.form?.requestSubmit()}
                />
                {isRelease ? (
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={`create-release-date-${targetPanel}`}
                      className="text-xs font-medium text-gray-700"
                    >
                      {t("storyMultiPanelScreen.create.releaseDate")}
                    </label>
                    <input
                      id={`create-release-date-${targetPanel}`}
                      type="date"
                      className="ui-field ui-focus ui-hit-target w-full rounded border border-gray-300 px-2 py-1 text-xs"
                      aria-describedby={createError ? errorId : undefined}
                      value={createReleaseDate}
                      disabled={createSubmitting}
                      onChange={(event) => {
                        setCreateReleaseDate(event.target.value);
                        if (createError) setCreateError(null);
                      }}
                    />
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={closeCreateForm}
                    disabled={createSubmitting}
                  >
                    {t("storyMultiPanelScreen.create.cancel")}
                  </Button>
                  <Button type="submit" disabled={createSubmitting || readOnly}>
                    {createSubmitting
                      ? t("storyMultiPanelScreen.create.submitting")
                      : t("storyMultiPanelScreen.create.submit")}
                  </Button>
                </div>
                {createError ? (
                  <span
                    id={errorId}
                    role="alert"
                    className="text-xs text-red-600"
                  >
                    {createError.type === "translation"
                      ? t(createError.key)
                      : createError.message}
                  </span>
                ) : null}
              </form>
            </PopoverContent>
          </Popover>
        );
      })()}
      stories={
        panel === "CurrentBacklogCombined"
          ? currentBacklogCombinedStories
          : panel === "Current"
            ? currentUnacceptedStories
            : groupedStories[panel]
      }
      acceptedStories={panel === "Current" ? currentAcceptedStories : []}
      iterations={iterations}
      storyCount={
        panel === "CurrentBacklogCombined"
          ? currentBacklogCombinedCount
          : panelDisplayCounts[panel]
      }
      totalPoints={
        panel === "CurrentBacklogCombined"
          ? currentBacklogCombinedTotalPoints
          : panelDisplayTotalPoints[panel]
      }
      iterationPointsByIterationId={
        panel === "CurrentBacklogCombined"
          ? combinedPointsWithMergedBacklog
          : panelIterationPointsById[panel]
      }
      isLoading={
        panel === "CurrentBacklogCombined"
          ? panelQueries.panels.Current.isLoading ||
            panelQueries.panels.Current.isFetching ||
            panelQueries.panels.Backlog.isLoading ||
            panelQueries.panels.Backlog.isFetching
          : panelQueries.panels[panel].isLoading ||
            panelQueries.panels[panel].isFetching
      }
      error={
        panel === "CurrentBacklogCombined"
          ? (panelQueries.panels.Current.error ??
            panelQueries.panels.Backlog.error)
          : panelQueries.panels[panel].error
      }
      onRetry={() => {
        if (panel === "CurrentBacklogCombined") {
          void Promise.all([
            panelQueries.panels.Current.refetch(),
            panelQueries.panels.Backlog.refetch(),
          ]);
          return;
        }
        void panelQueries.panels[panel].refetch();
      }}
      sortable={
        panel === "CurrentBacklogCombined" ||
        panel === "Backlog" ||
        panel === "Icebox" ||
        panel === "Current"
      }
      velocity={
        panel === "Current" && effectiveVelocity > 0 ? effectiveVelocity : null
      }
      replenishmentVelocity={
        (panel === "Backlog" || panel === "CurrentBacklogCombined") &&
        velocity > 0
          ? velocity
          : null
      }
      currentTotalPoints={
        panel === "Backlog" || panel === "CurrentBacklogCombined"
          ? useLocalFilteredPoints
            ? calculateTotalPoints(groupedStories.Current)
            : (panelQueries.panels.Current.totalPoints ??
              calculateTotalPoints(groupedStories.Current))
          : null
      }
      sprintDurationDays={projectData?.project?.sprintDurationDays ?? 14}
      iterationStartDay={projectData?.project?.iterationStartDay ?? 1}
      currentIterationEndDate={currentIteration?.endDate ?? null}
      currentIterationNumber={currentIteration?.iterationNumber ?? null}
      currentIterationId={currentIteration?.id ?? null}
      currentStoryIds={currentStoryIdSet}
      utilizationOverrideByIterationNumber={
        utilizationOverrideByIterationNumber
      }
      hasNextPage={
        panel === "CurrentBacklogCombined"
          ? panelQueries.panels.Backlog.hasNextPage
          : panelQueries.panels[panel].hasNextPage
      }
      loadingMore={
        panel === "CurrentBacklogCombined"
          ? panelQueries.panels.Backlog.isFetchingNextPage
          : panelQueries.panels[panel].isFetchingNextPage
      }
      onLoadMore={
        panel === "CurrentBacklogCombined"
          ? panelQueries.panels.Backlog.hasNextPage
            ? () => handleLoadMore("Backlog")
            : null
          : panelQueries.panels[panel].hasNextPage
            ? () => handleLoadMore(panel)
            : null
      }
      secondaryHasNextPage={
        panel === "CurrentBacklogCombined"
          ? panelQueries.panels.Current.hasNextPage
          : false
      }
      secondaryLoadingMore={
        panel === "CurrentBacklogCombined"
          ? panelQueries.panels.Current.isFetchingNextPage
          : false
      }
      onSecondaryLoadMore={
        panel === "CurrentBacklogCombined" &&
        panelQueries.panels.Current.hasNextPage
          ? () => handleLoadMore("Current")
          : null
      }
      secondaryLoadMoreLabel={t(
        "storyMultiPanelScreen.loading.loadMoreCurrent",
      )}
      tertiaryHasNextPage={
        panel === "CurrentBacklogCombined"
          ? panelQueries.currentAccepted.hasNextPage
          : false
      }
      tertiaryLoadingMore={
        panel === "CurrentBacklogCombined"
          ? panelQueries.currentAccepted.isFetchingNextPage
          : false
      }
      onTertiaryLoadMore={
        panel === "CurrentBacklogCombined" &&
        panelQueries.currentAccepted.hasNextPage
          ? () => {
              void panelQueries.currentAccepted.fetchNextPage();
            }
          : null
      }
      tertiaryLoadMoreLabel={t("storyMultiPanelScreen.loading.loadMore")}
      acceptedHasNextPage={
        panel === "Current" ? panelQueries.currentAccepted.hasNextPage : false
      }
      acceptedLoadingMore={
        panel === "Current"
          ? panelQueries.currentAccepted.isFetchingNextPage
          : false
      }
      onLoadMoreAccepted={
        panel === "Current" && panelQueries.currentAccepted.hasNextPage
          ? () => {
              void panelQueries.currentAccepted.fetchNextPage();
            }
          : null
      }
      reverseOrder={panel === "Done"}
      preserveStoryOrder={panel === "CurrentBacklogCombined"}
      onIterationUtilizationChange={async (
        iterationNumber: number,
        nextUtilizationPercent: number,
        iterationStartDate?: string | null,
        iterationEndDate?: string | null,
      ) => {
        if (!projectId) return;
        try {
          const response =
            nextUtilizationPercent === 100
              ? await fetch(
                  `/api/projects/${projectId}/iterations/${iterationNumber}/override`,
                  {
                    method: "DELETE",
                  },
                )
              : await fetch(
                  `/api/projects/${projectId}/iterations/${iterationNumber}/override`,
                  {
                    method: "PATCH",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                      sprintUtilizationPercent: nextUtilizationPercent,
                      iterationStartDate:
                        typeof iterationStartDate === "string"
                          ? iterationStartDate
                          : undefined,
                      iterationEndDate:
                        typeof iterationEndDate === "string"
                          ? iterationEndDate
                          : undefined,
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
          await bootstrapQuery.refetch();
          showToast(
            "success",
            nextUtilizationPercent === 100
              ? t("storyMultiPanelScreen.toast.sprintUtilizationReset")
              : t("storyMultiPanelScreen.toast.sprintUtilizationUpdated"),
          );
        } catch {
          showToast(
            "error",
            t("storyMultiPanelScreen.toast.sprintUtilizationFailed"),
          );
        }
      }}
      {...panelSharedProps}
    />
  );

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      data-testid="multi-panel-layout"
    >
      <ShortcutHelpDialog
        open={showShortcutHelp}
        items={shortcutHelpItems}
        onClose={() => setShowShortcutHelp(false)}
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Toolbar (desktop/tablet only) */}
        {breakpoint !== "sm" ? (
          <HeaderToolbar>
            <div className="flex items-center gap-3">
              <>
                <div className="ml-auto">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        aria-label={t(
                          "storyMultiPanelScreen.panelMenu.settingsLabel",
                        )}
                        title={t(
                          "storyMultiPanelScreen.panelMenu.settingsLabel",
                        )}
                        variant="secondary"
                        size="icon"
                        className="shrink-0"
                        data-testid="panel-actions-toggle"
                      >
                        <LayoutPanelLeft className="size-4" aria-hidden />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      className="min-w-56"
                      data-testid="panel-actions-menu"
                    >
                      <PanelSettingsItems
                        order={panelOrder}
                        visibility={visibility}
                        onToggle={togglePanel}
                        onShift={shiftPanel}
                      />
                      <DropdownMenuSeparator />
                      <DropdownMenuCheckboxItem
                        checked={showLabels}
                        className="text-xs"
                        onCheckedChange={() => toggleShowLabels()}
                        data-testid="panel-toggle-labels"
                      >
                        {t("storyMultiPanelScreen.panelMenu.showLabels")}
                      </DropdownMenuCheckboxItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-xs"
                        onSelect={() => {
                          toggleCurrentBacklogMode();
                        }}
                      >
                        {currentBacklogViewMode === "split"
                          ? t(
                              "storyMultiPanelScreen.panelMenu.combineCurrentBacklog",
                            )
                          : t(
                              "storyMultiPanelScreen.panelMenu.splitCurrentBacklog",
                            )}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>

                {/* Advanced search toggle */}
                <Button
                  type="button"
                  aria-label={t(
                    "storyMultiPanelScreen.panelMenu.advancedSearch",
                  )}
                  title={t("storyMultiPanelScreen.panelMenu.advancedSearch")}
                  aria-pressed={showSearchBar}
                  data-testid="advanced-search-toggle"
                  variant={showSearchBar ? "primary" : "secondary"}
                  size="icon"
                  className="shrink-0"
                  onClick={() => setShowSearchBar((v) => !v)}
                >
                  <Search className="size-4" aria-hidden />
                </Button>
              </>
            </div>
          </HeaderToolbar>
        ) : null}

        {/* Advanced search bar & saved searches */}
        {showSearchBar && projectId ? (
          <div className="flex gap-3 border-b border-gray-200 bg-gray-50 px-4 py-3">
            <div className="flex-1">
              <StorySearchBar
                initialFilters={{
                  query: searchQuery,
                  types: activeTypes,
                  unestimatedOnly: showUnestimatedOnly,
                  ownerIds: activeOwners,
                  labelIds: activeLabelIds,
                }}
                memberOptions={memberOptions}
                projectLabels={projectLabels}
                onFiltersChange={handleSearchFiltersChange}
                onSaveSearch={handleSaveSearch}
              />
            </div>
            <div className="w-52 shrink-0">
              <SavedSearches
                projectId={projectId}
                onApply={handleApplySavedSearch}
              />
            </div>
          </div>
        ) : null}

        {pokerStoryId &&
        projectId &&
        pokerSessionState.session?.id &&
        pokerSessionState.session.storyId === pokerStoryId ? (
          <div className="fixed bottom-3 left-3 right-3 z-40 md:bottom-auto md:left-auto md:right-4 md:top-20 md:w-[360px]">
            <div className="rounded-md border border-gray-200 bg-white shadow-lg">
              <div className="flex items-center justify-between border-b border-gray-200 px-3 py-2">
                <p className="text-sm font-semibold text-gray-900">
                  {t("storyMultiPanelScreen.poker.title")}
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setIsPokerPanelCollapsed((v) => !v)}
                  >
                    {isPokerPanelCollapsed ? (
                      <span className="inline-flex items-center gap-1">
                        {t("storyMultiPanelScreen.poker.expand")}{" "}
                        <ChevronDown className="size-3" aria-hidden />
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        {t("storyMultiPanelScreen.poker.collapse")}{" "}
                        <ChevronUp className="size-3" aria-hidden />
                      </span>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      void (async () => {
                        const sessionId = pokerSessionState.session?.id;
                        if (!projectId || !sessionId) return;
                        if (
                          !window.confirm(
                            t("storyMultiPanelScreen.poker.closeConfirm"),
                          )
                        ) {
                          return;
                        }
                        try {
                          const response = await fetch(
                            projectPlanningPokerCloseApiPath(
                              projectId,
                              sessionId,
                            ),
                            { method: "POST" },
                          );
                          if (!response.ok) {
                            showToast(
                              "error",
                              await parseErrorMessage(response),
                            );
                            return;
                          }
                          pokerSessionState.setSession(null);
                          const next = new URLSearchParams(searchParams);
                          next.delete("poker");
                          setSearchParams(next);
                          showToast(
                            "success",
                            t("storyMultiPanelScreen.toast.pokerClosed"),
                          );
                        } catch {
                          showToast(
                            "error",
                            t("storyMultiPanelScreen.toast.pokerCloseFailed"),
                          );
                        }
                      })();
                    }}
                  >
                    {t("storyMultiPanelScreen.poker.close")}
                  </Button>
                </div>
              </div>
              {!isPokerPanelCollapsed ? (
                <div className="p-3">
                  <PlanningPokerPanel
                    projectId={projectId}
                    storyId={pokerStoryId}
                    session={pokerSessionState.session}
                    setSession={pokerSessionState.setSession}
                    loading={pokerSessionState.loading}
                    error={pokerSessionState.error}
                    memberOptions={memberOptions}
                    onStoryApplied={(story) => {
                      panelQueries.applyStoryUpdate(story);
                    }}
                  />
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Bulk operations bar */}
        {selectedVisibleStoryIds.length > 0 ? (
          <div className="flex flex-wrap items-center gap-3 border-b border-blue-200 bg-blue-50 px-4 py-2 dark:border-sky-900 dark:bg-sky-950">
            <span className="text-xs font-medium text-blue-900 dark:text-sky-100">
              {t("storyMultiPanelScreen.bulk.selectedCount", {
                count: selectedVisibleStoryIds.length,
              })}
            </span>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                if (allVisibleSelected) {
                  setSelectedStoryIds(new Set());
                } else {
                  setSelectedStoryIds(
                    new Set(filteredStories.map((s) => s.id)),
                  );
                }
              }}
            >
              {allVisibleSelected
                ? t("storyMultiPanelScreen.bulk.clearAllSelection")
                : t("storyMultiPanelScreen.bulk.selectAll")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setSelectedStoryIds(new Set())}
            >
              {t("storyMultiPanelScreen.bulk.clearSelection")}
            </Button>

            <select
              className="ui-focus ui-hit-target max-w-full rounded-md border border-gray-300 bg-[var(--color-surface)] px-2 py-0.5 text-xs"
              value={bulkStatus}
              onChange={(e) => setBulkStatus(e.target.value as StoryStatus)}
            >
              {STORY_STATUSES.map((status) => (
                <option
                  key={status}
                  value={status}
                  disabled={!isBulkStatusAllowed(status)}
                >
                  {t(`storyMultiPanelScreen.status.${status}`)}
                </option>
              ))}
            </select>
            <Button
              type="button"
              onClick={() => void handleBulkStatusChange()}
              disabled={
                readOnly ||
                selectedVisibleStoryIds.length === 0 ||
                !isBulkStatusAllowed(bulkStatus) ||
                bulkStatusMutation.isPending
              }
            >
              {bulkStatusMutation.isPending
                ? t("storyMultiPanelScreen.bulk.updating")
                : t("storyMultiPanelScreen.bulk.applyStatus")}
            </Button>

            {projectLabels.length > 0 ? (
              <>
                <select
                  className="ui-focus ui-hit-target max-w-full rounded-md border border-gray-300 bg-[var(--color-surface)] px-2 py-0.5 text-xs"
                  value={bulkLabelId}
                  onChange={(e) => setBulkLabelId(e.target.value)}
                >
                  <option value="">
                    {t("storyMultiPanelScreen.bulk.selectLabel")}
                  </option>
                  {projectLabels.map((label) => (
                    <option key={label.id} value={label.id}>
                      {label.name}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  onClick={() => void handleBulkAddLabel()}
                  disabled={
                    readOnly ||
                    selectedVisibleStoryIds.length === 0 ||
                    !bulkLabelId ||
                    bulkLabelMutation.isPending
                  }
                >
                  {bulkLabelMutation.isPending
                    ? t("storyMultiPanelScreen.bulk.addingLabel")
                    : t("storyMultiPanelScreen.bulk.addLabel")}
                </Button>
              </>
            ) : null}
          </div>
        ) : null}

        {/* Loading / Error states */}
        {isBootstrapping ? (
          <LoadingSkeleton
            label={t("storyMultiPanelScreen.loading.stories")}
            className="min-h-0 flex-1 overflow-hidden"
          >
            <SkeletonBoard />
          </LoadingSkeleton>
        ) : null}

        {error && retryRequestRef.current ? (
          <div className="p-4">
            <ErrorRetry
              message={error}
              onRetry={async () => {
                await retryRequestRef.current?.();
              }}
            />
          </div>
        ) : error ? (
          <p className="p-4 text-sm text-red-600" role="alert">
            {error}
          </p>
        ) : null}

        {/* Panel area */}
        {!isBootstrapping && !error && isNoSearchResults ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm text-gray-700">
              {t("storyMultiPanelScreen.search.noResults")}
            </p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setSearchParams(new URLSearchParams())}
            >
              {t("storyMultiPanelScreen.search.clearAll")}
            </Button>
          </div>
        ) : null}

        {isBoardRendered ? (
          <SavingStoriesContext.Provider value={savingStoryIds}>
            <StoryDragProvider value={dragState}>
              <DndContext
                sensors={sensors}
                collisionDetection={storyPanelCollisionDetection}
                onDragStart={handleDndDragStart}
                onDragMove={handleDndDragTarget}
                onDragOver={handleDndDragTarget}
                onDragEnd={(event) => {
                  rememberDrop(event);
                  resetDndBodyCursor();
                  if (readOnly) return;
                  void handleDragEnd(event);
                }}
                onDragCancel={() => {
                  dropRef.current = { kind: "land", restoreScroll: () => {} };
                  resetDndBodyCursor();
                }}
              >
                <div
                  className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
                  data-testid="panel-container"
                >
                  {displayVisiblePanels.length === 0 ? (
                    <div className="flex flex-1 items-center justify-center">
                      <p className="text-sm text-gray-500">
                        {t("storyMultiPanelScreen.panelMenu.emptyPanels")}
                      </p>
                    </div>
                  ) : breakpoint === "sm" ? (
                    <>
                      <nav
                        className="flex items-center border-b border-gray-200 bg-white"
                        data-testid="panel-tabs"
                      >
                        {displayVisiblePanels.map((panel) => (
                          <button
                            key={panel}
                            type="button"
                            onClick={() => setActiveTab(panel)}
                            className={`ui-focus ui-hit-target flex-1 wrap-anywhere border-b-2 px-2 py-2 text-center text-sm font-medium outline-offset-[-2px] ${
                              (
                                displayVisiblePanels.includes(activeTab)
                                  ? activeTab
                                  : displayVisiblePanels[0]
                              ) === panel
                                ? "border-[var(--color-link)] text-[var(--color-link)]"
                                : "border-transparent text-[var(--color-muted)] hover:text-[var(--color-text)]"
                            }`}
                            data-testid={`panel-tab-${panel}`}
                          >
                            {panel === "CurrentBacklogCombined"
                              ? "Current + Backlog"
                              : PANEL_LABELS[panel]}
                          </button>
                        ))}
                        <div className="pr-2">
                          <DropdownMenu
                            open={mobileMenuOpen}
                            onOpenChange={setMobileMenuOpen}
                          >
                            <DropdownMenuTrigger asChild>
                              <Button
                                type="button"
                                aria-label={t(
                                  "storyMultiPanelScreen.panelMenu.mobileMenu",
                                )}
                                aria-controls="mobile-sub-header-menu"
                                aria-expanded={mobileMenuOpen}
                                title={t(
                                  "storyMultiPanelScreen.panelMenu.mobileMenu",
                                )}
                                variant="secondary"
                                size="icon"
                                className="shrink-0"
                                data-testid="mobile-sub-header-menu-toggle"
                              >
                                <Menu className="size-4" aria-hidden />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                              id="mobile-sub-header-menu"
                              align="end"
                              className="min-w-64"
                              data-testid="mobile-sub-header-menu"
                            >
                              <PanelSettingsItems
                                order={panelOrder}
                                visibility={visibility}
                                onToggle={(panel) => {
                                  togglePanel(panel);
                                  setMobileMenuOpen(false);
                                }}
                                onShift={shiftPanel}
                              />
                              <DropdownMenuSeparator />
                              <DropdownMenuCheckboxItem
                                checked={showLabels}
                                className="text-xs"
                                onCheckedChange={() => {
                                  toggleShowLabels();
                                  setMobileMenuOpen(false);
                                }}
                                data-testid="panel-toggle-labels"
                              >
                                {t(
                                  "storyMultiPanelScreen.panelMenu.showLabels",
                                )}
                              </DropdownMenuCheckboxItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-xs"
                                onSelect={() => {
                                  toggleCurrentBacklogMode();
                                  setMobileMenuOpen(false);
                                }}
                              >
                                {currentBacklogViewMode === "split"
                                  ? t(
                                      "storyMultiPanelScreen.panelMenu.combineCurrentBacklog",
                                    )
                                  : t(
                                      "storyMultiPanelScreen.panelMenu.splitCurrentBacklog",
                                    )}
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-xs"
                                onSelect={() => {
                                  setShowSearchBar((v) => !v);
                                  setMobileMenuOpen(false);
                                }}
                              >
                                {showSearchBar
                                  ? t(
                                      "storyMultiPanelScreen.panelMenu.closeAdvancedSearch",
                                    )
                                  : t(
                                      "storyMultiPanelScreen.panelMenu.openAdvancedSearch",
                                    )}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </nav>
                      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                        {renderPanel(
                          displayVisiblePanels.includes(activeTab)
                            ? activeTab
                            : displayVisiblePanels[0],
                        )}
                      </div>
                    </>
                  ) : breakpoint === "md" ? (
                    <div
                      className={`grid min-h-0 min-w-0 flex-1 ${
                        displayVisiblePanels.length === 1
                          ? "grid-cols-1"
                          : "grid-cols-2"
                      } grid-rows-[minmax(0,1fr)] overflow-hidden`}
                    >
                      {displayVisiblePanels.map((panel) => (
                        <div
                          key={panel}
                          className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden border-r border-gray-200 last:border-r-0"
                        >
                          {renderPanel(panel)}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
                      {displayVisiblePanels.map((panel) => renderPanel(panel))}
                    </div>
                  )}
                </div>
                <DragOverlay
                  dropAnimation={reducedMotion ? null : dropAnimation}
                >
                  {draggingStory ? (
                    <div
                      data-testid="story-drag-overlay"
                      className="cursor-grabbing rounded border border-blue-500 bg-white px-3 py-2 text-sm font-medium text-gray-900 shadow-lg dark:border-blue-400 dark:bg-gray-800 dark:text-gray-100"
                    >
                      <span className="mr-2 text-xs text-gray-500">
                        #{draggingStory.storyNumber}
                      </span>
                      {draggingStory.title}
                    </div>
                  ) : null}
                </DragOverlay>
              </DndContext>
            </StoryDragProvider>
          </SavingStoriesContext.Provider>
        ) : null}
      </div>

      <StoryDeleteConfirmDialog
        isOpen={pendingDeleteStory !== null}
        storyTitle={pendingDeleteStory?.title ?? ""}
        isDeleting={
          pendingDeleteStory !== null &&
          deletingStoryId === pendingDeleteStory.id
        }
        onCancel={() => setPendingDeleteStory(null)}
        onConfirm={() => {
          void handleDelete();
        }}
      />
    </div>
  );
}
