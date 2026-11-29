import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Button, buttonClassName } from "./ui/button";

type PermissionDeniedProps = {
  message?: string;
  nextAction?: string;
  retryHint?: string;
  onRetry?: () => void;
  retryLabel?: string;
  backTo?: string;
  backLabel?: string;
};

export function PermissionDenied({
  message,
  nextAction,
  retryHint,
  onRetry,
  retryLabel,
  backTo = "/projects",
  backLabel,
}: PermissionDeniedProps) {
  const { t } = useTranslation();
  const resolvedMessage = message ?? t("permissionDenied.defaultMessage");
  const resolvedNextAction =
    nextAction ?? t("permissionDenied.defaultNextAction");
  const resolvedRetryHint = retryHint ?? t("permissionDenied.defaultRetryHint");
  const resolvedRetryLabel = retryLabel ?? t("permissionDenied.retry");
  const resolvedBackLabel = backLabel ?? t("permissionDenied.backToProjects");

  return (
    <main className="min-h-screen bg-gray-100 px-4 py-6">
      <div className="mx-auto max-w-lg rounded-2xl bg-white p-6 shadow-sm sm:p-8">
        <span className="inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
          {t("permissionDenied.status")}
        </span>
        <h1 className="mt-4 text-xl font-semibold text-gray-900">
          {t("permissionDenied.title")}
        </h1>
        <p className="mt-3 text-sm leading-6 text-gray-700">
          {resolvedMessage}
        </p>
        <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm font-semibold text-amber-900">
            {t("permissionDenied.nextActionTitle")}
          </p>
          <p className="mt-2 text-sm leading-6 text-amber-900">
            {resolvedNextAction}
          </p>
          <p className="mt-2 text-sm leading-6 text-amber-900">
            {resolvedRetryHint}
          </p>
        </div>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          {onRetry ? (
            <Button className="w-full sm:w-auto" onClick={onRetry}>
              {resolvedRetryLabel}
            </Button>
          ) : null}
          <Link
            to={backTo}
            className={buttonClassName(
              { variant: "secondary" },
              "w-full sm:w-auto",
            )}
          >
            {resolvedBackLabel}
          </Link>
        </div>
      </div>
    </main>
  );
}
