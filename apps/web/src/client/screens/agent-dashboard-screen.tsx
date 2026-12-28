import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import {
  AGENT_DASHBOARD_STATUSES,
  type AgentDashboardStatus,
} from "../../domain/repositories/agent-dashboard-repository";
import { ActorLabel } from "../components/actor-label";
import { LoadingSkeleton, SkeletonTable } from "../components/loading-skeleton";
import { agentLabel } from "../components/origin-badge";
import { ProjectPage } from "../components/project-page";
import { Button } from "../components/ui/button";
import { useToast } from "../contexts/toast-context";
import {
  useAgentDashboard,
  useDecideAcceptance,
} from "../hooks/use-agent-dashboard";
import {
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

function StorySection({
  title,
  stories,
  projects,
  onDecide,
  isDeciding,
}: {
  title: string;
  stories: AgentDashboardStory[];
  projects: AgentDashboardResponse["projects"];
  /** Present in the section that waits for acceptance. */
  onDecide?: (
    story: AgentDashboardStory,
    status: "Accepted" | "Rejected",
  ) => void;
  isDeciding?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <section className="mt-6" aria-label={title}>
      <h2 className="mb-2 text-base font-semibold text-gray-900">
        {title}{" "}
        <span className="font-normal text-gray-500">{stories.length}</span>
      </h2>
      {stories.length === 0 ? (
        <p className="text-sm text-gray-600">
          {t("agentDashboardScreen.empty")}
        </p>
      ) : (
        <ul className="divide-y divide-gray-200 rounded-md border border-gray-200">
          {stories.map((story) => {
            const project = projects.find((p) => p.id === story.projectId);
            const named = { number: story.storyNumber, title: story.title };
            return (
              <li
                key={story.id}
                className="flex flex-col gap-2 px-3 py-2 text-sm md:flex-row md:items-center md:gap-4"
              >
                <span className="w-20 shrink-0 text-xs font-medium text-gray-700">
                  {story.status}
                </span>
                <Link
                  to={projectStoryDetailPath(
                    story.projectId,
                    String(story.storyNumber),
                  )}
                  className="ui-link ui-focus ui-hit-target min-w-0 flex-1 wrap-anywhere"
                >
                  #{story.storyNumber} {story.title}
                </Link>
                <Link
                  to={projectStoriesPath(story.projectId)}
                  className="ui-link ui-focus ui-hit-target shrink-0 wrap-anywhere md:w-40"
                >
                  {project?.name}
                </Link>
                <span className="min-w-0 shrink-0 text-gray-600 md:w-64">
                  <LastActivity story={story} />
                </span>
                {/* Kept when empty, so the columns of the sections line up. */}
                <span className="flex shrink-0 gap-2 empty:hidden md:w-32 md:empty:block">
                  {onDecide && project && project.role !== "viewer" ? (
                    <>
                      <Button
                        size="compact"
                        disabled={isDeciding}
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
                        disabled={isDeciding}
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
    </section>
  );
}

const SELECT_CLASS =
  "ui-focus min-h-9 max-w-full rounded-md border border-gray-300 bg-white px-2 text-sm text-gray-900";

function Dashboard({ data }: { data: AgentDashboardResponse }) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const decide = useDecideAcceptance(
    (message) => showToast("error", message),
    t("agentDashboardScreen.decideConflict"),
  );

  const agents = [
    ...new Set(
      data.stories.flatMap((story) => story.lastActivity?.agentName ?? []),
    ),
  ].sort();
  const stories = data.stories.filter((story) => matches(story, filters));
  const delivered = stories.filter((story) => story.status === "Delivered");
  const inProgress = stories.filter((story) => story.status !== "Delivered");
  const set = (change: Partial<Filters>) =>
    setFilters((current) => ({ ...current, ...change }));
  const all = <option value="">{t("agentDashboardScreen.filters.all")}</option>;

  return (
    <>
      <p className="text-sm text-gray-600">
        {t("agentDashboardScreen.summary", {
          delivered: delivered.length,
          inProgress: inProgress.length,
        })}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-gray-700">
        <label className="flex max-w-full items-center gap-2">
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
        <label className="flex items-center gap-2">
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
        <label className="flex items-center gap-2">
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
      </div>

      <StorySection
        title={t("agentDashboardScreen.sections.delivered")}
        stories={delivered}
        projects={data.projects}
        onDecide={(story, status) => decide.mutate({ story, status })}
        isDeciding={decide.isPending}
      />
      <StorySection
        title={t("agentDashboardScreen.sections.inProgress")}
        stories={inProgress}
        projects={data.projects}
      />

      <section
        className="mt-6"
        aria-label={t("agentDashboardScreen.sections.projects")}
      >
        <h2 className="mb-2 text-base font-semibold text-gray-900">
          {t("agentDashboardScreen.sections.projects")}
        </h2>
        {data.projects.length === 0 ? (
          <p className="text-sm text-gray-600">
            {t("agentDashboardScreen.noProjects")}
          </p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {data.projects.map((project) => (
              <li
                key={project.id}
                className="rounded-md border border-gray-200 p-3 text-sm"
              >
                <Link
                  to={projectStoriesPath(project.id)}
                  className="ui-link ui-focus ui-hit-target font-medium wrap-anywhere"
                >
                  {project.name}
                </Link>
                <p className="mt-1 text-xs text-gray-600">
                  {AGENT_DASHBOARD_STATUSES.filter(
                    (status) => project.counts[status] > 0,
                  )
                    .map((status) => `${status} ${project.counts[status]}`)
                    .join(" · ") || "—"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

export function AgentDashboardScreen() {
  const { t } = useTranslation();
  const { data, error } = useAgentDashboard();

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
      {data ? (
        <Dashboard data={data} />
      ) : error ? null : (
        <LoadingSkeleton label={t("agentDashboardScreen.loading")}>
          <SkeletonTable />
        </LoadingSkeleton>
      )}
    </ProjectPage>
  );
}
