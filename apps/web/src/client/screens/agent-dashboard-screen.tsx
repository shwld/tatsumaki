import { ChevronLeft } from "lucide-react";
import { type MouseEvent, useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { ReviewUrlsIcon } from "../components/review-urls-icon";
import {
  AGENT_DASHBOARD_STATUSES,
  type AgentDashboardStatus,
} from "../../domain/repositories/agent-dashboard-repository";
import type { PendingDecision } from "../../domain/repositories/story-decision-repository";
import { ActorLabel } from "../components/actor-label";
import {
  DASHBOARD_LIST_CLASS,
  DASHBOARD_ROW_CLASS,
  DashboardSection,
} from "../components/dashboard-section";
import { DecisionCard } from "../components/decision-card";
import { FilterPopover } from "../components/filter-popover";
import { LoadingSkeleton, SkeletonTable } from "../components/loading-skeleton";
import { agentLabel } from "../components/origin-badge";
import { ProjectPage } from "../components/project-page";
import { StoryPane } from "../components/story-pane";
import { Button } from "../components/ui/button";
import { useToast } from "../contexts/toast-context";
import {
  useAgentDashboard,
  useDecideAcceptance,
  useDecidingStoryIds,
} from "../hooks/use-agent-dashboard";
import {
  parseStoryNumber,
  projectStoriesPath,
  projectStoryDetailPath,
} from "../lib/story-routes";
import type {
  AgentDashboardResponse,
  AgentDashboardStory,
} from "../types/agent-dashboard";

type Filters = {
  projectId: string;
  agent: string;
  status: AgentDashboardStatus | "";
  mine: boolean;
};

const NO_FILTERS: Filters = {
  projectId: "",
  agent: "",
  status: "",
  mine: false,
};

function matches(story: AgentDashboardStory, filters: Filters): boolean {
  return (
    (!filters.projectId || story.projectId === filters.projectId) &&
    (!filters.agent || story.lastActivity?.agentName === filters.agent) &&
    (!filters.status || story.status === filters.status) &&
    (!filters.mine || story.isAssignedToMe)
  );
}

const UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
];

function timeAgo(isoString: string, language: string): string {
  const format = new Intl.RelativeTimeFormat(language, { numeric: "auto" });
  const seconds = Math.min(
    0,
    Math.round((new Date(isoString).getTime() - Date.now()) / 1000),
  );
  for (const [unit, size] of UNITS) {
    if (-seconds >= size) return format.format(Math.ceil(seconds / size), unit);
  }
  return format.format(0, "second");
}

function LastActivity({ story }: { story: AgentDashboardStory }) {
  const { t, i18n } = useTranslation();
  const activity = story.lastActivity;
  if (!activity) {
    return <span>{t("agentDashboardScreen.noActivity")}</span>;
  }
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <ActorLabel
        member={activity.member}
        actorName={activity.actorName}
        agentName={activity.agentName}
        apiKeyName={activity.apiKeyName}
        actorChannel={activity.actorChannel}
      />
      <time dateTime={activity.createdAt} className="whitespace-nowrap">
        {timeAgo(activity.createdAt, i18n.language)}
      </time>
    </span>
  );
}

const ROW_LINK_CLASS = "ui-link ui-focus ui-hit-target flex items-center";

// Names of sibling projects often share their start, so a narrow column cuts
// the middle and keeps the end.
function ProjectName({ name }: { name: string }) {
  const chars = Array.from(name);
  if (chars.length <= 12) return <span className="truncate">{name}</span>;
  return (
    <>
      <span className="min-w-0 overflow-hidden text-ellipsis whitespace-pre">
        {chars.slice(0, -6).join("")}
      </span>
      <span className="shrink-0 whitespace-pre">
        {chars.slice(-6).join("")}
      </span>
    </>
  );
}

type OpenStory = { projectId: string; storyNumber: string };

/** `?story=<projectId>:<number>`. The ID goes into request paths. */
function parseOpenStory(value: string | null): OpenStory | null {
  const match = /^([A-Za-z0-9_-]+):(\d+)$/.exec(value ?? "");
  const storyNumber = match ? parseStoryNumber(match[2] ?? "") : null;
  return match?.[1] && storyNumber
    ? { projectId: match[1], storyNumber: String(storyNumber) }
    : null;
}

type OpenInPane = (
  event: MouseEvent,
  story: OpenStory,
  options?: { toggle: boolean },
) => void;

function DecisionSection({
  decisions,
  projects,
  filters,
  onOpen,
}: {
  decisions: PendingDecision[];
  projects: AgentDashboardResponse["projects"];
  filters: Filters;
  onOpen: OpenInPane;
}) {
  const { t, i18n } = useTranslation();
  // Filtered cards are only hidden, so that what was typed in them stays.
  const shown = (decision: PendingDecision) =>
    (!filters.projectId || decision.projectId === filters.projectId) &&
    (!filters.agent || decision.agentName === filters.agent) &&
    (!filters.status || decision.storyStatus === filters.status) &&
    (!filters.mine || decision.isAssignedToMe);
  if (decisions.length === 0) return null;
  const waiting = (decision: PendingDecision) => decision.status === "open";
  // Those that wait for the person stay above the ones already answered.
  const ordered = [
    ...decisions.filter(waiting),
    ...decisions.filter((decision) => !waiting(decision)),
  ];
  return (
    <DashboardSection
      title={t("decisionCard.title")}
      count={decisions.filter((d) => waiting(d) && shown(d)).length}
    >
      <ul className="space-y-2 py-2">
        {ordered.map((decision) => {
          const project = projects.find((p) => p.id === decision.projectId);
          const opened = {
            projectId: decision.projectId,
            storyNumber: String(decision.storyNumber),
          };
          const storyPath = projectStoryDetailPath(
            opened.projectId,
            opened.storyNumber,
          );
          const label = `#${decision.storyNumber} ${decision.storyTitle}`;
          return (
            <li
              key={`${decision.projectId}:${decision.number}`}
              hidden={!shown(decision)}
            >
              <DecisionCard
                decision={decision}
                canAnswer={Boolean(project && project.role !== "viewer")}
                header={
                  <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-gray-600">
                    <span className="truncate">{project?.name}</span>
                    <Link
                      to={storyPath}
                      onClick={(event) =>
                        onOpen(event, opened, { toggle: true })
                      }
                      className={`${ROW_LINK_CLASS} min-w-0`}
                    >
                      <span className="truncate">{label}</span>
                    </Link>
                    {decision.agentName ? (
                      <span>{agentLabel(decision.agentName)}</span>
                    ) : null}
                    <time dateTime={decision.createdAt}>
                      {timeAgo(decision.createdAt, i18n.language)}
                    </time>
                  </p>
                }
                summaryHeader={
                  <p className="flex min-w-0 items-center gap-x-2 text-xs text-gray-600 sm:max-w-[45%]">
                    <span
                      title={project?.name}
                      className="flex w-28 shrink-0 md:w-40"
                    >
                      <ProjectName name={project?.name ?? ""} />
                    </span>
                    <Link
                      to={storyPath}
                      title={label}
                      onClick={(event) =>
                        onOpen(event, opened, { toggle: true })
                      }
                      className={`${ROW_LINK_CLASS} min-w-0`}
                    >
                      <span className="truncate">{label}</span>
                    </Link>
                  </p>
                }
                actions={
                  <Link
                    to={storyPath}
                    onClick={(event) => onOpen(event, opened)}
                    className={`${ROW_LINK_CLASS} text-xs`}
                  >
                    {t("decisionCard.openStory")}
                  </Link>
                }
              />
            </li>
          );
        })}
      </ul>
    </DashboardSection>
  );
}

function StorySection({
  title,
  stories,
  projects,
  awaiting,
  onDecide,
  deciding,
  onOpen,
  narrow,
}: {
  title: string;
  stories: AgentDashboardStory[];
  projects: AgentDashboardResponse["projects"];
  /** IDs of the stories with a decision that waits for an answer. */
  awaiting: Set<string>;
  /** Present in the section that waits for acceptance. */
  onDecide?: (
    story: AgentDashboardStory,
    status: "Accepted" | "Rejected",
  ) => void;
  /** IDs of the stories being accepted or rejected. */
  deciding?: Set<string>;
  onOpen: OpenInPane;
  /** The pane takes part of the width. */
  narrow: boolean;
}) {
  const { t } = useTranslation();
  return (
    <DashboardSection title={title} count={stories.length}>
      {stories.length === 0 ? null : (
        <ul className={DASHBOARD_LIST_CLASS}>
          {stories.map((story) => {
            const project = projects.find((p) => p.id === story.projectId);
            const named = {
              project: project?.name,
              number: story.storyNumber,
              title: story.title,
            };
            const label = `#${story.storyNumber} ${story.title}`;
            return (
              <li key={story.id} className={DASHBOARD_ROW_CLASS}>
                {/* On a phone the heading of this section already says it. */}
                <span
                  className={`w-16 shrink-0 text-xs font-medium text-gray-700 ${onDecide ? "hidden md:block" : ""}`}
                >
                  {story.status}
                </span>
                <Link
                  to={projectStoryDetailPath(
                    story.projectId,
                    String(story.storyNumber),
                  )}
                  title={label}
                  onClick={(event) =>
                    onOpen(
                      event,
                      {
                        projectId: story.projectId,
                        storyNumber: String(story.storyNumber),
                      },
                      { toggle: true },
                    )
                  }
                  className={`${ROW_LINK_CLASS} min-w-0 flex-1`}
                >
                  <span className="truncate">{label}</span>
                </Link>
                {awaiting.has(story.id) ? (
                  <span className="shrink-0 text-xs font-medium text-amber-700">
                    {t("decisionCard.awaiting")}
                  </span>
                ) : null}
                {/* Numbers repeat across projects, so this stays on a phone. */}
                <Link
                  to={projectStoriesPath(story.projectId)}
                  title={project?.name}
                  className={`${ROW_LINK_CLASS} w-28 shrink-0 text-xs md:w-40 ${narrow ? "lg:w-28" : ""}`}
                >
                  <ProjectName name={project?.name ?? ""} />
                </Link>
                <span
                  className={`hidden w-64 shrink-0 text-xs whitespace-nowrap text-gray-600 ${narrow ? "" : "lg:flex"}`}
                >
                  <LastActivity story={story} />
                </span>
                <span className="flex w-5 shrink-0 justify-center">
                  <ReviewUrlsIcon reviewUrls={story.reviewUrls} />
                </span>
                {/* Kept when empty on wide screens, so the columns line up. */}
                <span className="flex shrink-0 justify-end gap-1 empty:hidden md:w-36 md:empty:flex">
                  {onDecide && project && project.role !== "viewer" ? (
                    <>
                      <Button
                        size="compact"
                        disabled={deciding?.has(story.id)}
                        aria-label={t(
                          "agentDashboardScreen.acceptStory",
                          named,
                        )}
                        onClick={() => onDecide(story, "Accepted")}
                      >
                        {t("agentDashboardScreen.accept")}
                      </Button>
                      <Button
                        size="compact"
                        variant="danger"
                        disabled={deciding?.has(story.id)}
                        aria-label={t(
                          "agentDashboardScreen.rejectStory",
                          named,
                        )}
                        onClick={() => onDecide(story, "Rejected")}
                      >
                        {t("agentDashboardScreen.reject")}
                      </Button>
                    </>
                  ) : null}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </DashboardSection>
  );
}

const SELECT_CLASS =
  "ui-focus min-h-9 max-w-full rounded-md border border-gray-300 bg-white px-2 text-sm text-gray-900";

function Dashboard({
  data,
  open: openedStory,
  onOpen,
}: {
  data: AgentDashboardResponse;
  open: OpenStory | null;
  onOpen: OpenInPane;
}) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const decide = useDecideAcceptance(
    (message) => showToast("error", message),
    t("agentDashboardScreen.decideConflict"),
  );

  const deciding = useDecidingStoryIds();

  const agents = [
    ...new Set([
      ...data.stories.flatMap((story) => story.lastActivity?.agentName ?? []),
      ...data.decisions.flatMap((decision) => decision.agentName ?? []),
    ]),
  ].sort();
  const stories = data.stories.filter((story) => matches(story, filters));
  const delivered = stories.filter((story) => story.status === "Delivered");
  const inProgress = stories.filter((story) => story.status !== "Delivered");
  const open = data.decisions.filter((decision) => decision.status === "open");
  const awaiting = new Set(open.map((decision) => decision.storyId));
  const set = (change: Partial<Filters>) =>
    setFilters((current) => ({ ...current, ...change }));
  const all = <option value="">{t("agentDashboardScreen.filters.all")}</option>;

  const activeFilters = Object.values(filters).filter(Boolean).length;

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <Link
          to="/projects"
          className="ui-link ui-focus ui-hit-target inline-flex items-center gap-1 text-xs"
        >
          <ChevronLeft className="size-3.5" aria-hidden="true" />
          {t("agentDashboardScreen.backToProjects")}
        </Link>
        <FilterPopover activeCount={activeFilters}>
          <label className="flex items-center justify-between gap-2">
            {t("agentDashboardScreen.filters.project")}
            <select
              className={SELECT_CLASS}
              value={filters.projectId}
              onChange={(event) => set({ projectId: event.target.value })}
            >
              {all}
              {data.projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center justify-between gap-2">
            {t("agentDashboardScreen.filters.agent")}
            <select
              className={SELECT_CLASS}
              value={filters.agent}
              onChange={(event) => set({ agent: event.target.value })}
            >
              {all}
              {agents.map((agent) => (
                <option key={agent} value={agent}>
                  {agentLabel(agent)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center justify-between gap-2">
            {t("agentDashboardScreen.filters.status")}
            <select
              className={SELECT_CLASS}
              value={filters.status}
              onChange={(event) =>
                set({ status: event.target.value as Filters["status"] })
              }
            >
              {all}
              {AGENT_DASHBOARD_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </label>
          <label className="ui-hit-target flex items-center gap-2">
            <input
              type="checkbox"
              checked={filters.mine}
              onChange={(event) => set({ mine: event.target.checked })}
            />
            {t("agentDashboardScreen.filters.mine")}
          </label>
        </FilterPopover>
      </div>

      <DecisionSection
        decisions={data.decisions}
        projects={data.projects}
        filters={filters}
        onOpen={onOpen}
      />
      <StorySection
        onOpen={onOpen}
        narrow={openedStory !== null}
        awaiting={awaiting}
        title={t("agentDashboardScreen.sections.delivered")}
        stories={delivered}
        projects={data.projects}
        onDecide={(story, status) => decide.mutate({ story, status })}
        deciding={deciding}
      />
      <StorySection
        onOpen={onOpen}
        narrow={openedStory !== null}
        awaiting={awaiting}
        title={t("agentDashboardScreen.sections.inProgress")}
        stories={inProgress}
        projects={data.projects}
      />

      <DashboardSection title={t("agentDashboardScreen.sections.projects")}>
        {data.projects.length === 0 ? (
          <p className="px-2 py-1 text-sm text-gray-600">
            {t("agentDashboardScreen.noProjects")}
          </p>
        ) : (
          <ul className={DASHBOARD_LIST_CLASS}>
            {data.projects.map((project) => (
              <li key={project.id} className={DASHBOARD_ROW_CLASS}>
                <Link
                  to={projectStoriesPath(project.id)}
                  title={project.name}
                  className={`${ROW_LINK_CLASS} min-w-0 flex-1`}
                >
                  <span className="truncate">{project.name}</span>
                </Link>
                {open.some((d) => d.projectId === project.id) ? (
                  <span className="shrink-0 text-xs font-medium text-amber-700">
                    {t("decisionCard.awaiting")}{" "}
                    {open.filter((d) => d.projectId === project.id).length}
                  </span>
                ) : null}
                <span className="shrink-0 text-xs text-gray-600">
                  {AGENT_DASHBOARD_STATUSES.filter(
                    (status) => project.counts[status] > 0,
                  )
                    .map((status) => `${status} ${project.counts[status]}`)
                    .join(" · ") || "—"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DashboardSection>
    </>
  );
}

export function AgentDashboardScreen() {
  const { t } = useTranslation();
  const { data, error } = useAgentDashboard();
  const [searchParams, setSearchParams] = useSearchParams();
  const opened = parseOpenStory(searchParams.get("story"));
  const openedKey = opened && `${opened.projectId}:${opened.storyNumber}`;

  const show = useCallback(
    (story: string | null) =>
      setSearchParams((params) => {
        const next = new URLSearchParams(params);
        if (story) next.set("story", story);
        else next.delete("story");
        return next;
      }),
    [setSearchParams],
  );
  const close = useCallback(() => show(null), [show]);

  const openInPane: OpenInPane = (event, story, options) => {
    // A modified or middle click still opens the story's page elsewhere.
    if (event.button !== 0 || event.metaKey || event.ctrlKey) return;
    if (event.shiftKey || event.altKey) return;
    event.preventDefault();
    const key = `${story.projectId}:${story.storyNumber}`;
    if (key !== openedKey) show(key);
    else if (options?.toggle) close();
  };

  return (
    <ProjectPage title={t("agentDashboardScreen.title")} width="full">
      {error ? (
        <p
          role="alert"
          className="mb-4 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-200"
        >
          {t("agentDashboardScreen.loadError")}
        </p>
      ) : null}
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {data ? (
            <Dashboard data={data} open={opened} onOpen={openInPane} />
          ) : error ? null : (
            <LoadingSkeleton label={t("agentDashboardScreen.loading")}>
              <SkeletonTable />
            </LoadingSkeleton>
          )}
        </div>
        {opened ? (
          // Keyed, so that a draft never follows to another story.
          <StoryPane key={openedKey} {...opened} onClose={close} />
        ) : null}
      </div>
    </ProjectPage>
  );
}
