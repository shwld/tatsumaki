import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Project } from "../types/project";
import { ErrorRetry } from "./error-retry";
import { ProjectListItem } from "./project-list-item";
import { buttonClassName } from "./ui/button";
import { LoadingSkeleton, SkeletonList } from "./loading-skeleton";

type ProjectListContentProps = {
  projects: Project[];
  isLoading: boolean;
  error: string | null;
  onRetry?: () => Promise<void>;
};

export function ProjectListContent({
  projects,
  isLoading,
  error,
  onRetry,
}: ProjectListContentProps) {
  const { t } = useTranslation();

  if (isLoading) {
    return (
      <LoadingSkeleton label={t("projectListContent.loading")}>
        <SkeletonList />
      </LoadingSkeleton>
    );
  }

  if (error) {
    return onRetry ? (
      <div>
        <ErrorRetry message={error} onRetry={onRetry} />
      </div>
    ) : (
      <p className="text-sm text-red-700 dark:text-red-300" role="alert">
        {error}
      </p>
    );
  }

  if (projects.length === 0) {
    return (
      <div className="rounded-md border border-dashed border-gray-300 p-4 text-center sm:p-6">
        <h2 className="text-base font-semibold text-gray-900">
          {t("projectListContent.empty.title")}
        </h2>
        <p className="mt-2 text-sm text-gray-600">
          {t("projectListContent.empty.description")}
        </p>
        <Link
          className={buttonClassName(undefined, "mt-4 w-full sm:w-auto")}
          to="/projects/new"
        >
          {t("projectListContent.empty.action")}
        </Link>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-gray-200 border-y border-gray-200">
      {projects.map((project) => (
        <ProjectListItem key={project.id} project={project} />
      ))}
    </ul>
  );
}
