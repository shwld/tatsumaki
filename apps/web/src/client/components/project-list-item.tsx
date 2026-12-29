import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Project } from "../types/project";
import { projectArtifactsPath } from "../lib/artifact-routes";
import {
  projectStoriesPath,
  projectVelocityDashboardPath,
} from "../lib/story-routes";

type ProjectListItemProps = {
  project: Project;
};

export function ProjectListItem({ project }: ProjectListItemProps) {
  const { t } = useTranslation();
  const sprintDuration = t("projectListItem.sprintDuration", {
    days: project.sprintDurationDays,
    weeks: project.sprintDurationDays / 7,
  });

  const actions = [
    {
      to: `/projects/${project.id}/members`,
      label: t("projectListItem.members"),
    },
    {
      to: `/projects/${project.id}/settings`,
      label: t("projectListItem.settings"),
    },
    {
      to: projectVelocityDashboardPath(project.id),
      label: t("projectListItem.velocity"),
    },
    {
      to: projectArtifactsPath(project.id),
      label: t("projectListItem.artifacts"),
    },
  ];

  return (
    <li className="flex flex-wrap items-center gap-x-4 px-2 py-1">
      <h2 className="mr-auto min-w-0 text-sm font-semibold">
        <Link
          className="ui-link ui-focus ui-hit-target inline-flex max-w-full items-center wrap-anywhere"
          to={projectStoriesPath(project.id)}
        >
          {project.name}
        </Link>
      </h2>
      <p className="flex flex-wrap gap-x-4 text-xs text-gray-600">
        <span>
          {t("projectListItem.sprintDurationLabel", {
            duration: sprintDuration,
          })}
        </span>
        {project.currentUserRole ? (
          <span>
            {t("projectListItem.currentUserRole", {
              role: t(`projectMembersScreen.roles.${project.currentUserRole}`),
            })}
          </span>
        ) : null}
      </p>
      <div
        role="group"
        aria-label={t("projectListItem.actionsLabel", { name: project.name })}
        className="flex flex-wrap gap-x-3"
      >
        {actions.map((action) => (
          <Link
            key={action.to}
            className="ui-link ui-focus ui-hit-target inline-flex items-center justify-center text-xs"
            to={action.to}
          >
            {action.label}
          </Link>
        ))}
      </div>
    </li>
  );
}
