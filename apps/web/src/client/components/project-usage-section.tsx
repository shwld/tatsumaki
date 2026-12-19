import { Button } from "./ui/button";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { useProjectOperations } from "../hooks/use-project-operations";
import { useUsageMode } from "../hooks/use-usage-mode";
import { ProjectAccessSummary } from "./project-access-summary";
import { ProjectOperationControls } from "./project-operation-controls";
import { ProjectSection } from "./project-section";
import { LoadingSkeleton, SkeletonText } from "./loading-skeleton";

/** owner 専用。セルフホストでは何も描画しない。 */
export function ProjectUsageSection({
  projectId,
  anchorId,
}: {
  projectId: string;
  anchorId?: string;
}) {
  const { t } = useTranslation();
  const mode = useUsageMode();
  const { state, reload } = useProjectOperations(mode === "control-plane");
  const [searchParams] = useSearchParams();

  if (mode === "self-hosted") return null;

  const failed =
    mode === "unavailable" ||
    state.status === "error" ||
    (state.status === "ready" && !state.list.operationsAvailable);
  const project =
    state.status === "ready"
      ? state.list.projects.find((entry) => entry.projectId === projectId)
      : undefined;

  return (
    <ProjectSection anchorId={anchorId} title={t("projectUsage.title")}>
      <div
        className="space-y-1 text-sm text-gray-700"
        data-testid="project-usage-section"
      >
        {searchParams.has("operation") ? (
          <p className="text-gray-600" role="status">
            {t("projectUsage.returned")}
          </p>
        ) : null}
        {state.status === "loading" && mode !== "unavailable" ? (
          <LoadingSkeleton label={t("projectUsage.loading")}>
            <SkeletonText lines={2} />
          </LoadingSkeleton>
        ) : null}
        {project ? (
          <>
            <ProjectAccessSummary access={project.access} />
            <ProjectOperationControls
              project={project}
              from="settings"
              onFailed={reload}
              choices={state.status === "ready" ? state.list.choices : null}
            />
          </>
        ) : null}
        {failed ? (
          <div className="space-y-2">
            <p className="text-red-700 dark:text-red-300" role="alert">
              {t(
                state.status === "ready"
                  ? "projectUsage.operationsUnavailable"
                  : "projectUsage.error",
              )}
            </p>
            {mode === "unavailable" ? null : (
              <Button type="button" variant="secondary" onClick={reload}>
                {t("projectUsage.retry")}
              </Button>
            )}
          </div>
        ) : null}
      </div>
    </ProjectSection>
  );
}
