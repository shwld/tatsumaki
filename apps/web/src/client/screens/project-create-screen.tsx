import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router";

import { PermissionDenied } from "../components/permission-denied";
import { ProjectCreateForm } from "../components/project-create-form";
import { Button } from "../components/ui/button";
import { useAuthError } from "../contexts/auth-error-context";
import { isAuthError, isForbiddenError } from "../lib/api-error";
import { parseErrorMessage } from "../lib/parse-error-message";
import type { FieldErrors } from "../types/form";

type Offer =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; trialDays: number | null };

export function ProjectCreateScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { notifySessionExpired } = useAuthError();
  const [name, setName] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [requestError, setRequestError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [forbidden, setForbidden] = useState<string | null>(null);
  const retryRequestRef = useRef<null | (() => Promise<void>)>(null);
  const submitLockRef = useRef(false);
  const idempotencyKeyRef = useRef(crypto.randomUUID());
  const [searchParams] = useSearchParams();
  const acquisitionCancelled = searchParams.get("acquisition") === "cancel";
  const [offer, setOffer] = useState<Offer>({ status: "loading" });
  const trialDays = offer.status === "ready" ? offer.trialDays : null;
  // Outlives request errors: the button charges at once for as long as this screen is open.
  const [trialRefused, setTrialRefused] = useState(false);

  // Submitting before the offer is known could start a charge the user was not told about.
  const loadOffer = useCallback(async (): Promise<void> => {
    setOffer({ status: "loading" });
    try {
      const response = await fetch("/api/project-creation-requests/offer");
      if (isAuthError(response.status)) {
        notifySessionExpired();
      }
      if (!response.ok) {
        setOffer({ status: "failed" });
        return;
      }
      const data = (await response.json()) as { trialDays: number | null };
      setOffer({ status: "ready", trialDays: data.trialDays });
    } catch {
      setOffer({ status: "failed" });
    }
  }, [notifySessionExpired]);

  useEffect(() => {
    void loadOffer();
  }, [loadOffer]);

  const handleNameChange = (value: string) => {
    idempotencyKeyRef.current = crypto.randomUUID();
    setName(value);
  };

  const startAcquisition = async (): Promise<void> => {
    const response = await fetch("/api/project-creation-requests", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name,
        idempotencyKey: idempotencyKeyRef.current,
        ...(trialDays === null ? {} : { offer: "trial" }),
      }),
    });
    if (!response.ok) {
      if (isAuthError(response.status)) {
        notifySessionExpired();
        return;
      }
      if (response.status === 409) {
        const body = (await response
          .clone()
          .json()
          .catch(() => null)) as { code?: string } | null;
        if (body?.code === "trial_unavailable") {
          setOffer({ status: "ready", trialDays: null });
          setTrialRefused(true);
          return;
        }
      }
      const errorMessage = await parseErrorMessage(response);
      if (response.status === 400) {
        setFieldErrors({ name: errorMessage });
        return;
      }
      setRequestError(errorMessage);
      return;
    }
    const data = (await response.json()) as {
      kind?: "redirect" | "ready";
      projectId?: string;
      url?: string;
    };
    if (data.kind === "redirect" && data.url) {
      window.location.assign(data.url);
      return;
    }
    if (data.kind === "ready" && data.projectId) {
      navigate(
        `/projects/new/complete?request=${encodeURIComponent(data.projectId)}`,
      );
      return;
    }
    setRequestError(t("projectCreateScreen.requestError"));
  };

  const submitProject = async () => {
    retryRequestRef.current = submitProject;
    if (submitLockRef.current || offer.status !== "ready") {
      return;
    }
    setFieldErrors({});
    setRequestError(null);

    if (!name.trim()) {
      setFieldErrors({
        name: t("projectCreateScreen.validation.nameRequired"),
      });
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({ name }),
      });

      if (!response.ok) {
        if (isAuthError(response.status)) {
          notifySessionExpired();
          return;
        }
        if (isForbiddenError(response.status)) {
          setForbidden(await parseErrorMessage(response));
          return;
        }
        if (response.status === 409) {
          const body = (await response
            .clone()
            .json()
            .catch(() => null)) as { code?: string } | null;
          if (body?.code === "acquisition_required") {
            await startAcquisition();
            return;
          }
        }
        const errorMessage = await parseErrorMessage(response);
        if (response.status === 400) {
          setFieldErrors({ name: errorMessage });
          return;
        }

        setRequestError(errorMessage);
        return;
      }

      navigate("/projects");
    } catch {
      setRequestError(t("projectCreateScreen.requestError"));
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await submitProject();
  };

  if (forbidden) {
    return (
      <PermissionDenied
        message={forbidden}
        nextAction={t("projectCreateScreen.permission.nextAction")}
        retryHint={t("projectCreateScreen.permission.retryHint")}
        onRetry={() => {
          setForbidden(null);
          void retryRequestRef.current?.();
        }}
        retryLabel={t("projectCreateScreen.permission.retry")}
        backTo="/projects"
      />
    );
  }

  return (
    <main className="min-h-screen bg-gray-100 px-4 py-6">
      <div className="mx-auto max-w-xl rounded-md border border-gray-200 bg-white p-4 sm:p-6">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-xl font-semibold text-gray-900">
            {t("projectCreateScreen.title")}
          </h1>
          <Link
            className="ui-link ui-focus ui-hit-target inline-flex shrink-0 items-center justify-center text-sm font-medium"
            to="/projects"
          >
            {t("projectCreateScreen.projects")}
          </Link>
        </div>
        <p className="mt-1 text-sm text-gray-600">
          {t("projectCreateScreen.description")}
        </p>
        {acquisitionCancelled ? (
          <p className="mt-4 text-sm text-gray-700" role="status">
            {t("projectCreateScreen.acquisitionCancelled")}
          </p>
        ) : null}
        {trialDays === null ? null : (
          <p className="mt-4 text-sm text-gray-700">
            {t("projectCreateScreen.trial.description", { days: trialDays })}
          </p>
        )}
        {trialRefused ? (
          <p
            className="mt-4 text-sm text-red-700 dark:text-red-300"
            role="alert"
          >
            {t("projectCreateScreen.trial.unavailable")}
          </p>
        ) : null}
        {offer.status === "failed" ? (
          <div className="mt-4 space-y-2">
            <p className="text-sm text-red-700 dark:text-red-300" role="alert">
              {t("projectCreateScreen.trial.checkFailed")}
            </p>
            <Button variant="secondary" onClick={() => void loadOffer()}>
              {t("projectCreateScreen.permission.retry")}
            </Button>
          </div>
        ) : null}
        <ProjectCreateForm
          name={name}
          fieldErrors={fieldErrors}
          requestError={requestError}
          isSubmitting={isSubmitting}
          isUnavailable={offer.status !== "ready"}
          submitLabel={
            trialDays === null
              ? undefined
              : t("projectCreateScreen.trial.submit", { days: trialDays })
          }
          onNameChange={handleNameChange}
          onSubmit={handleSubmit}
        />
      </div>
    </main>
  );
}
