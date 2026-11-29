import { useTranslation } from "react-i18next";
import { useUsageMode } from "../hooks/use-usage-mode";
import { OwnedProjectUsage } from "./owned-project-usage";
import { ProjectSection } from "./project-section";

export function UsageStatusSection() {
  const { t } = useTranslation();
  const mode = useUsageMode();

  return (
    <ProjectSection title={t("projectUsage.title")}>
      <div className="mt-3">
        {mode === "loading" ? (
          <p className="text-sm text-gray-600">{t("projectUsage.loading")}</p>
        ) : mode === "unavailable" ? (
          <p className="text-sm text-gray-600" role="status">
            {t("projectUsage.modeUnavailable")}
          </p>
        ) : mode === "self-hosted" ? (
          <p className="text-sm text-gray-600">
            {t("projectUsage.selfHosted")}
          </p>
        ) : (
          <OwnedProjectUsage />
        )}
      </div>
    </ProjectSection>
  );
}
