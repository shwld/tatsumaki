import { useTranslation } from "react-i18next";
import { useOperationStart } from "../hooks/use-operation-start";
import { Button } from "./ui/button";
import type { OwnedProjectUsage } from "../../application/usecases/list-owned-project-usage";

/** Shows only the operations that were offered, plus the provider's notice. */
export function ProjectOperationControls({
  project,
  from,
  onFailed,
}: {
  project: OwnedProjectUsage;
  from: "account" | "settings";
  onFailed: () => void;
}) {
  const { t } = useTranslation();
  const { pending, failed, start } = useOperationStart(onFailed);

  return (
    <>
      {project.notice ? (
        <p>
          <a
            className="ui-link ui-focus ui-hit-target inline-flex items-center"
            href={project.notice.url}
            rel="noreferrer noopener"
          >
            {project.notice.text}
          </a>
        </p>
      ) : null}
      {project.operations.length > 0 ? (
        <div className="flex flex-wrap gap-2 pt-1">
          {project.operations.map((operation) => (
            <Button
              key={operation}
              variant="secondary"
              disabled={pending}
              aria-label={t("projectUsage.operationFor", {
                name: project.projectName,
                operation: t(`projectUsage.operation.${operation}`),
                interpolation: { escapeValue: false },
              })}
              onClick={() =>
                void start(
                  `/api/usage/projects/${encodeURIComponent(project.projectId)}/operations/${operation}?from=${from}`,
                )
              }
            >
              {t(`projectUsage.operation.${operation}`)}
            </Button>
          ))}
        </div>
      ) : null}
      {failed ? (
        <p className="text-red-700 dark:text-red-300" role="alert">
          {t("projectUsage.operationFailed")}
        </p>
      ) : null}
    </>
  );
}
