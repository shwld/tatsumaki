import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useAuthError } from "../contexts/auth-error-context";
import { ProjectUsageOfProject } from "../contexts/project-usage-context";
import { AGENT_DASHBOARD_QUERY_KEY } from "../hooks/use-agent-dashboard";
import { useStoryDetail } from "../hooks/use-story-detail";
import { projectStoryDetailPath } from "../lib/story-routes";
import { LoadingSkeleton, SkeletonForm } from "./loading-skeleton";
import { StoryAccordionDetail } from "./story-accordion-detail";
import { Button } from "./ui/button";

/**
 * Accept and reject are left to the list: it refuses them when the story was
 * delivered again after it was shown, which this detail cannot tell.
 */
const DECIDED_IN_THE_LIST = ["Accepted", "Rejected"] as const;

/** Below Tailwind's `lg` the pane covers the whole screen. */
const COVERING = "(max-width: 1023.98px)";

function useCovering(): boolean {
  const [covering, setCovering] = useState(
    () => window.matchMedia?.(COVERING).matches ?? false,
  );
  useEffect(() => {
    const query = window.matchMedia?.(COVERING);
    if (!query) return;
    const update = () => setCovering(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return covering;
}

/** Takes everything around the element out of reach of keyboard and pointer. */
function makeSurroundingsInert(element: HTMLElement): () => void {
  const made: Element[] = [];
  for (
    let node = element;
    node !== document.body && node.parentElement;
    node = node.parentElement
  ) {
    for (const sibling of node.parentElement.children) {
      // Messages that are announced stay.
      if (sibling === node || sibling.hasAttribute("aria-live")) continue;
      if (sibling.hasAttribute("inert")) continue;
      sibling.setAttribute("inert", "");
      made.push(sibling);
    }
  }
  return () => {
    for (const sibling of made) sibling.removeAttribute("inert");
  };
}

/** Esc in one of these belongs to what is being typed. */
const TEXT_ENTRY =
  'textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"])';

/** One story beside the list; over the whole screen where there is no room. */
export function StoryPane({
  projectId,
  storyNumber,
  onClose,
}: {
  projectId: string;
  storyNumber: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { notifySessionExpired } = useAuthError();
  const { story, error, errorStatus } = useStoryDetail(projectId, storyNumber);
  const pane = useRef<HTMLElement>(null);

  useEffect(() => {
    if (errorStatus === 401) notifySessionExpired();
  }, [errorStatus, notifySessionExpired]);

  const covering = useCovering();
  const opener = useRef<HTMLElement | null>(null);

  // The order of these three matters: what opened the pane is read before the
  // list turns inert, and focused again after it no longer is.
  useEffect(() => {
    opener.current = document.activeElement as HTMLElement | null;
    pane.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!covering || !pane.current) return;
    return makeSurroundingsInert(pane.current);
  }, [covering]);

  useEffect(
    () => () => {
      // Only when the focus would otherwise be lost with the pane.
      if (document.activeElement === document.body) {
        opener.current?.focus({ preventScroll: true });
      }
    },
    [],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (event.isComposing) return;
      if ((event.target as Element).closest?.(TEXT_ENTRY)) return;
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const reloadDashboard = useCallback(() => {
    void queryClient.invalidateQueries({
      queryKey: AGENT_DASHBOARD_QUERY_KEY,
    });
  }, [queryClient]);

  return (
    <aside
      ref={pane}
      tabIndex={-1}
      role={covering ? "dialog" : undefined}
      aria-modal={covering || undefined}
      aria-label={t("agentDashboardScreen.pane.label")}
      className="fixed inset-0 z-40 overflow-y-auto overscroll-contain bg-white lg:sticky lg:inset-auto lg:top-2 lg:z-auto lg:mt-2 lg:max-h-[calc(100dvh-1rem)] lg:w-[26rem] lg:shrink-0 lg:self-start lg:border-l lg:border-gray-200 xl:w-[34rem]"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 px-3 py-1">
        <Link
          to={projectStoryDetailPath(projectId, storyNumber)}
          className="ui-link ui-focus ui-hit-target inline-flex items-center text-xs"
        >
          {t("agentDashboardScreen.pane.openPage")}
        </Link>
        <Button
          variant="ghost"
          size="compact"
          aria-label={t("agentDashboardScreen.pane.close")}
          onClick={onClose}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </div>
      {story ? (
        <ProjectUsageOfProject projectId={projectId}>
          <StoryAccordionDetail
            story={story}
            onStoryChanged={reloadDashboard}
            unavailableStatuses={DECIDED_IN_THE_LIST}
            showHeaderActions
          />
        </ProjectUsageOfProject>
      ) : error ? (
        <p role="alert" className="px-3 py-2 text-sm text-red-700">
          {errorStatus === 403 || errorStatus === 404
            ? t("agentDashboardScreen.pane.unavailable")
            : t("agentDashboardScreen.pane.loadError")}
        </p>
      ) : (
        <LoadingSkeleton
          label={t("agentDashboardScreen.pane.loading")}
          className="px-3 py-2"
        >
          <SkeletonForm />
        </LoadingSkeleton>
      )}
    </aside>
  );
}
