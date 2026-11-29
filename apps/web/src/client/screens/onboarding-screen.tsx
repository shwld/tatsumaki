import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { TurnstileWidget } from "../components/turnstile-widget";
import { Button } from "../components/ui/button";
import { useTheme } from "../hooks/use-theme";
import { SUPPORTED_LANGUAGES } from "../i18n/config";
import type { OnboardingState } from "../types/onboarding";

const ONBOARDING_ACTION = "onboarding";

type OnboardingScreenProps = {
  state: OnboardingState;
  onCompleted: () => void;
};

export function OnboardingScreen({
  state,
  onCompleted,
}: OnboardingScreenProps) {
  const { t, i18n } = useTranslation();
  useTheme();
  const [widgetAttempt, setWidgetAttempt] = useState(0);
  const [widgetFailed, setWidgetFailed] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const challengeEnabled = state.challenge.kind === "enabled";
  const challengeUnavailable = state.challenge.kind === "unavailable";
  const canSubmit =
    acceptedTerms &&
    !submitting &&
    !challengeUnavailable &&
    (!challengeEnabled || token !== null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ acceptedTerms, turnstileToken: token ?? "" }),
      });
      if (response.ok) {
        onCompleted();
        return;
      }
      const body = (await response.json().catch(() => ({}))) as {
        code?: string;
      };
      setToken(null);
      setWidgetAttempt((attempt) => attempt + 1);
      setError(
        body.code === "CHALLENGE_FAILED"
          ? t("onboardingScreen.challengeFailed")
          : body.code === "TERMS_NOT_ACCEPTED"
            ? t("onboardingScreen.termsRequired")
            : body.code === "ONBOARDING_UNAVAILABLE"
              ? t("onboardingScreen.unavailable")
              : body.code === "RATE_LIMITED"
                ? t("onboardingScreen.rateLimited")
                : t("onboardingScreen.submitError"),
      );
    } catch {
      setToken(null);
      setWidgetAttempt((attempt) => attempt + 1);
      setError(t("onboardingScreen.submitError"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-md px-4 py-10">
      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-md border border-gray-200 bg-white p-4 sm:p-6"
      >
        <div className="flex justify-end gap-2">
          {SUPPORTED_LANGUAGES.map((language) => (
            <Button
              key={language}
              variant="ghost"
              size="compact"
              aria-pressed={i18n.language === language}
              className="aria-pressed:font-semibold aria-pressed:underline aria-pressed:underline-offset-2"
              onClick={() => void i18n.changeLanguage(language)}
            >
              {language === "ja" ? "日本語" : "English"}
            </Button>
          ))}
        </div>
        <h1 className="text-xl font-semibold text-gray-900">
          {t("onboardingScreen.title")}
        </h1>
        <p className="text-sm text-gray-600">
          {t("onboardingScreen.description")}
        </p>
        {state.email ? (
          <p className="text-xs text-gray-500">
            {t("onboardingScreen.account", { email: state.email })}
          </p>
        ) : null}
        {state.challenge.kind === "enabled" ? (
          // Remount after a failed attempt: a Turnstile token is single use.
          <TurnstileWidget
            key={`${widgetAttempt}:${error ?? ""}`}
            siteKey={state.challenge.siteKey}
            action={ONBOARDING_ACTION}
            onToken={setToken}
            onError={() => setWidgetFailed(true)}
          />
        ) : null}
        {widgetFailed ? (
          <div className="space-y-2" role="alert">
            <p className="text-sm text-red-700 dark:text-red-300">
              {t("onboardingScreen.widgetError")}
            </p>
            <Button
              variant="secondary"
              onClick={() => {
                setWidgetFailed(false);
                setWidgetAttempt((attempt) => attempt + 1);
              }}
            >
              {t("onboardingScreen.widgetRetry")}
            </Button>
          </div>
        ) : null}
        <div>
          <label className="ui-hit-target flex items-center gap-3 text-sm text-gray-800">
            <input
              type="checkbox"
              className="ui-field ui-focus size-4 shrink-0"
              checked={acceptedTerms}
              onChange={(event) => setAcceptedTerms(event.target.checked)}
            />
            <span>{t("onboardingScreen.terms")}</span>
          </label>
          {state.termsUrl || state.privacyUrl ? (
            <div className="flex flex-wrap gap-x-4 gap-y-1 pl-7 text-sm">
              {state.termsUrl ? (
                <a
                  href={state.termsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ui-link ui-focus ui-hit-target inline-flex items-center"
                >
                  {t("onboardingScreen.termsLink")}
                </a>
              ) : null}
              {state.privacyUrl ? (
                <a
                  href={state.privacyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ui-link ui-focus ui-hit-target inline-flex items-center"
                >
                  {t("onboardingScreen.privacyLink")}
                </a>
              ) : null}
            </div>
          ) : null}
        </div>
        {challengeUnavailable ? (
          <p className="text-sm text-red-700 dark:text-red-300" role="alert">
            {t("onboardingScreen.unavailable")}
          </p>
        ) : null}
        {error ? (
          <p className="text-sm text-red-700 dark:text-red-300" role="alert">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={!canSubmit}>
          {submitting
            ? t("onboardingScreen.submitting")
            : t("onboardingScreen.submit")}
        </Button>
      </form>
    </main>
  );
}
