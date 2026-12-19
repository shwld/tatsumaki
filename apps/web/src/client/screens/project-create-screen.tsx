import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router";

import type { AcquisitionChoices } from "../../application/ports/acquisition-choices";
import { ProviderChoiceFieldset } from "../components/provider-choice-fieldset";
import { PermissionDenied } from "../components/permission-denied";
import { ProjectCreateForm } from "../components/project-create-form";
import { useAuthError } from "../contexts/auth-error-context";
import { isAuthError, isForbiddenError } from "../lib/api-error";
import { parseErrorMessage } from "../lib/parse-error-message";
import type { FieldErrors } from "../types/form";

type ProviderNotice = { text: string; url: string };

type Offer =
  | { status: "loading" }
  | { status: "failed" }
  | {
      status: "ready";
      offerId: string | null;
      choices: AcquisitionChoices | null;
      /** The language the offer was shown in. */
      locale: "ja" | "en";
      notice: ProviderNotice | null;
      /** The notice replaced one the user had already acted on. */
      changed: boolean;
    };

export function ProjectCreateScreen() {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage === "en" ? "en" : "ja";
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
  const offerRequestRef = useRef(0);
  const [choiceId, setChoiceId] = useState<string | null>(null);
  const choices = offer.status === "ready" ? offer.choices : null;
  const chosenId = choices ? (choiceId ?? choices.defaultId) : null;

  const loadOffer = useCallback(async (): Promise<void> => {
    const request = ++offerRequestRef.current;
    const isSuperseded = () => request !== offerRequestRef.current;
    setOffer({ status: "loading" });
    try {
      const response = await fetch(
        `/api/project-creation-requests/offer?locale=${locale}`,
      );
      if (isAuthError(response.status)) {
        notifySessionExpired();
      }
      if (!response.ok) {
        if (!isSuperseded()) setOffer({ status: "failed" });
        return;
      }
      const data = (await response.json()) as {
        offer: (ProviderNotice & { id: string }) | null;
        choices?: AcquisitionChoices | null;
      };
      if (isSuperseded()) return;
      setOffer({
        status: "ready",
        locale,
        offerId: data.offer?.id ?? null,
        choices: data.choices ?? null,
        notice: data.offer,
        changed: false,
      });
    } catch {
      if (!isSuperseded()) setOffer({ status: "failed" });
    }
  }, [notifySessionExpired, locale]);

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
        ...(offer.status === "ready" && offer.offerId !== null
          ? { offerId: offer.offerId, locale: offer.locale }
          : {}),
        ...(chosenId && { choiceId: chosenId, locale }),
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
          .catch(() => null)) as {
          code?: string;
          notice?: ProviderNotice;
        } | null;
        if (body?.code === "refused" && body.notice) {
          setRequestError(body.notice.text);
          return;
        }
        if (body?.code === "offer_unavailable" && body.notice) {
          setOffer({
            status: "ready",
            locale,
            choices,
            offerId: null,
            notice: body.notice,
            changed: true,
          });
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
    if (submitLockRef.current) {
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
            // Without the offer the user would move on to terms they were not shown.
            if (offer.status !== "ready") {
              setRequestError(t("projectCreateScreen.offerCheckFailed"));
              if (offer.status === "failed") void loadOffer();
              return;
            }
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
        {offer.status === "ready" && offer.notice ? (
          <p
            className="mt-4 text-sm"
            role={offer.changed ? "alert" : undefined}
          >
            <a
              className="ui-link ui-focus"
              href={offer.notice.url}
              rel="noreferrer noopener"
              target="_blank"
            >
              {offer.notice.text}
            </a>
          </p>
        ) : null}
        <ProjectCreateForm
          terms={
            choices && chosenId ? (
              <ProviderChoiceFieldset
                choices={choices}
                value={chosenId}
                onChange={setChoiceId}
                disabled={isSubmitting}
              />
            ) : null
          }
          name={name}
          fieldErrors={fieldErrors}
          requestError={requestError}
          isSubmitting={isSubmitting}
          onNameChange={handleNameChange}
          onSubmit={handleSubmit}
        />
      </div>
    </main>
  );
}
