import { useTranslation } from "react-i18next";
import { useStoryDecisions } from "../hooks/use-decisions";
import { useProjectReadOnly } from "../contexts/project-usage-context";
import { DecisionCard } from "./decision-card";

/** The story's decisions that are open, or answered and not yet received. */
export function StoryDecisionsSection({
  projectId,
  storyNumber,
}: {
  projectId: string;
  storyNumber: number;
}) {
  const { t } = useTranslation();
  const readOnly = useProjectReadOnly();
  const { data, error } = useStoryDecisions(projectId, storyNumber);
  if (error && !data) {
    return (
      <p role="alert" className="text-xs text-red-600">
        {t("decisionCard.loadError")}
      </p>
    );
  }
  if (!data?.decisions?.length) return null;
  return (
    <section className="space-y-2" aria-label={t("decisionCard.title")}>
      <h3 className="text-xs font-semibold text-gray-900 dark:text-slate-100">
        {t("decisionCard.title")}
      </h3>
      {data.decisions.map((decision) => (
        <DecisionCard
          // Numbers repeat across projects, and a draft must not follow.
          key={`${decision.projectId}:${decision.number}`}
          decision={decision}
          canAnswer={data.canAnswer && !readOnly}
        />
      ))}
    </section>
  );
}
