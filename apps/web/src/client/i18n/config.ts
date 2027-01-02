import i18n from "i18next";
import {
  filterPopoverEn,
  filterPopoverJa,
} from "../components/filter-popover.i18n";
import {
  decisionCardEn,
  decisionCardJa,
} from "../components/decision-card.i18n";
import { initReactI18next } from "react-i18next";
import {
  agentDashboardScreenEn,
  agentDashboardScreenJa,
} from "../screens/agent-dashboard-screen.i18n";
import { actorLabelEn, actorLabelJa } from "../components/actor-label.i18n";
import {
  epicCreateDialogEn,
  epicCreateDialogJa,
} from "../components/epic-create-dialog.i18n";
import { errorRetryEn, errorRetryJa } from "../components/error-retry.i18n";
import {
  pushNotificationSectionEn,
  pushNotificationSectionJa,
} from "../components/push-notification-section.i18n";
import {
  projectUsageEn,
  projectUsageJa,
} from "../components/project-usage.i18n";
import {
  ownershipTransferSectionEn,
  ownershipTransferSectionJa,
} from "../components/ownership-transfer-section.i18n";
import { pageTitleEn, pageTitleJa } from "../components/page-title.i18n";
import { layoutEn, layoutJa } from "../components/layout.i18n";
import {
  permissionDeniedEn,
  permissionDeniedJa,
} from "../components/permission-denied.i18n";
import {
  projectCreateFormEn,
  projectCreateFormJa,
} from "../components/project-create-form.i18n";
import {
  storyDeleteConfirmDialogEn,
  storyDeleteConfirmDialogJa,
} from "../components/story-delete-confirm-dialog.i18n";
import { storyPanelEn, storyPanelJa } from "../components/story-panel.i18n";
import {
  reviewUrlsEn,
  reviewUrlsJa,
} from "../components/review-urls-icon.i18n";
import {
  projectListContentEn,
  projectListContentJa,
} from "../components/project-list-content.i18n";
import {
  projectListItemEn,
  projectListItemJa,
} from "../components/project-list-item.i18n";
import { projectNavEn, projectNavJa } from "../components/project-nav.i18n";
import {
  artifactScreensEn,
  artifactScreensJa,
} from "../screens/artifact-screens.i18n";
import {
  iterationProgressChartEn,
  iterationProgressChartJa,
} from "../components/iteration-progress-chart.i18n";
import {
  projectVelocityScreenEn,
  projectVelocityScreenJa,
} from "../screens/project-velocity-screen.i18n";
import {
  projectApiKeysScreenEn,
  projectApiKeysScreenJa,
} from "../screens/project-api-keys-screen.i18n";
import {
  projectHistoryScreenEn,
  projectHistoryScreenJa,
} from "../screens/project-history-screen.i18n";
import {
  projectSettingsScreenEn,
  projectSettingsScreenJa,
} from "../screens/project-settings-screen.i18n";
import { loginScreenEn, loginScreenJa } from "../screens/login-screen.i18n";
import {
  installScreenEn,
  installScreenJa,
} from "../screens/install-screen.i18n";
import {
  onboardingScreenEn,
  onboardingScreenJa,
} from "../screens/onboarding-screen.i18n";
import {
  projectCreateCompleteScreenEn,
  projectCreateCompleteScreenJa,
} from "../screens/project-create-complete-screen.i18n";
import { giftScreenEn, giftScreenJa } from "../screens/gift-screen.i18n";
import {
  projectCreateScreenEn,
  projectCreateScreenJa,
} from "../screens/project-create-screen.i18n";
import {
  projectListScreenEn,
  projectListScreenJa,
} from "../screens/project-list-screen.i18n";
import {
  projectEpicsScreenEn,
  projectEpicsScreenJa,
} from "../screens/project-epics-screen.i18n";
import {
  projectStoryMapsScreenEn,
  projectStoryMapsScreenJa,
} from "../screens/project-story-maps-screen.i18n";
import {
  projectLabelsScreenEn,
  projectLabelsScreenJa,
} from "../screens/project-labels-screen.i18n";
import {
  projectMembersScreenEn,
  projectMembersScreenJa,
} from "../screens/project-members-screen.i18n";
import {
  storyEditScreenEn,
  storyEditScreenJa,
} from "../screens/story-edit-screen.i18n";
import {
  storyMultiPanelScreenEn,
  storyMultiPanelScreenJa,
} from "../screens/story-multi-panel-screen.i18n";
import {
  storyAccordionEn,
  storyAccordionJa,
} from "../components/story-accordion.i18n";

export const LANGUAGE_STORAGE_KEY = "tatsumaki:language";
export const DEFAULT_LANGUAGE = "ja";
export const SUPPORTED_LANGUAGES = ["ja", "en"] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

function resolveInitialLanguage(): SupportedLanguage {
  const stored =
    typeof window !== "undefined"
      ? window.localStorage.getItem(LANGUAGE_STORAGE_KEY)
      : null;
  return stored === "en" ? "en" : DEFAULT_LANGUAGE;
}

i18n.use(initReactI18next).init({
  resources: {
    ja: {
      common: {
        ...layoutJa,
        ...pageTitleJa,
        ...projectUsageJa,
        ...ownershipTransferSectionJa,
        ...permissionDeniedJa,
        ...errorRetryJa,
        ...pushNotificationSectionJa,
        ...actorLabelJa,
        ...agentDashboardScreenJa,
        ...decisionCardJa,
        ...filterPopoverJa,
        ...projectNavJa,
        ...loginScreenJa,
        ...installScreenJa,
        ...onboardingScreenJa,
        ...projectListScreenJa,
        ...projectListContentJa,
        ...projectListItemJa,
        ...projectCreateScreenJa,
        ...projectCreateCompleteScreenJa,
        ...giftScreenJa,
        ...projectCreateFormJa,
        ...projectLabelsScreenJa,
        ...projectEpicsScreenJa,
        ...projectStoryMapsScreenJa,
        ...projectMembersScreenJa,
        ...storyMultiPanelScreenJa,
        ...storyEditScreenJa,
        ...storyDeleteConfirmDialogJa,
        ...epicCreateDialogJa,
        ...storyPanelJa,
        ...reviewUrlsJa,
        ...storyAccordionJa,
        ...artifactScreensJa,
        ...iterationProgressChartJa,
        ...projectVelocityScreenJa,
        ...projectHistoryScreenJa,
        ...projectSettingsScreenJa,
        ...projectApiKeysScreenJa,
      },
    },
    en: {
      common: {
        ...layoutEn,
        ...pageTitleEn,
        ...projectUsageEn,
        ...ownershipTransferSectionEn,
        ...permissionDeniedEn,
        ...errorRetryEn,
        ...pushNotificationSectionEn,
        ...actorLabelEn,
        ...agentDashboardScreenEn,
        ...decisionCardEn,
        ...filterPopoverEn,
        ...projectNavEn,
        ...loginScreenEn,
        ...installScreenEn,
        ...onboardingScreenEn,
        ...projectListScreenEn,
        ...projectListContentEn,
        ...projectListItemEn,
        ...projectCreateScreenEn,
        ...projectCreateCompleteScreenEn,
        ...giftScreenEn,
        ...projectCreateFormEn,
        ...projectLabelsScreenEn,
        ...projectEpicsScreenEn,
        ...projectStoryMapsScreenEn,
        ...projectMembersScreenEn,
        ...storyMultiPanelScreenEn,
        ...storyEditScreenEn,
        ...storyDeleteConfirmDialogEn,
        ...epicCreateDialogEn,
        ...storyPanelEn,
        ...reviewUrlsEn,
        ...storyAccordionEn,
        ...artifactScreensEn,
        ...iterationProgressChartEn,
        ...projectVelocityScreenEn,
        ...projectHistoryScreenEn,
        ...projectSettingsScreenEn,
        ...projectApiKeysScreenEn,
      },
    },
  },
  lng: resolveInitialLanguage(),
  fallbackLng: DEFAULT_LANGUAGE,
  defaultNS: "common",
  interpolation: {
    escapeValue: false,
  },
});

void i18n.on("languageChanged", (language) => {
  if (typeof window === "undefined") return;
  if (language !== "ja" && language !== "en") return;
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
});

export { i18n };
