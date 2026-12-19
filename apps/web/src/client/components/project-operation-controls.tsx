import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { AcquisitionChoices } from "../../application/ports/acquisition-choices";
import { ProviderChoiceFieldset } from "./provider-choice-fieldset";
import { useOperationStart } from "../hooks/use-operation-start";
import { Button } from "./ui/button";
import type { OwnedProjectUsage } from "../../application/usecases/list-owned-project-usage";

/** Shows only the operations that were offered, plus the provider's notice. */
export function ProjectOperationControls({
  project,
  from,
  onFailed,
  choices,
}: {
  choices?: AcquisitionChoices | null;
  project: OwnedProjectUsage;
  from: "account" | "settings";
  onFailed: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { pending, failed, refusal, start } = useOperationStart(onFailed);
  const [choiceId, setChoiceId] = useState<string | null>(null);
  const chosenId = choices ? (choiceId ?? choices.defaultId) : null;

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
      {choices && chosenId && project.operations.includes("resume") ? (
        <ProviderChoiceFieldset
          choices={choices}
          value={chosenId}
          onChange={setChoiceId}
          disabled={pending}
        />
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
                  `/api/usage/projects/${encodeURIComponent(project.projectId)}/operations/${operation}?from=${from}${
                    operation === "resume" && chosenId
                      ? `&choice=${encodeURIComponent(chosenId)}&locale=${i18n.language === "en" ? "en" : "ja"}`
                      : ""
                  }`,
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
          {refusal ?? t("projectUsage.operationFailed")}
        </p>
      ) : null}
    </>
  );
}
