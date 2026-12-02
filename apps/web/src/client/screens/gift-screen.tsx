import { type FormEvent, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";

import { ProjectCreateForm } from "../components/project-create-form";
import { useAuthError } from "../contexts/auth-error-context";
import { isAuthError } from "../lib/api-error";
import type { FieldErrors } from "../types/form";

export function GiftScreen() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const { notifySessionExpired } = useAuthError();
  const [token, setToken] = useState(() => hash.slice(1));
  const [name, setName] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [requestError, setRequestError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const submitLockRef = useRef(false);

  // 秘密は URL と履歴に残さない。同じタブで別のリンクを開くとフラグメントだけが変わる。
  useEffect(() => {
    if (!hash) return;
    setToken(hash.slice(1));
    setRequestError(null);
    setUnavailable(false);
    navigate("/gift", { replace: true });
  }, [hash, navigate]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitLockRef.current) return;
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
      const response = await fetch(
        "/api/project-creation-requests/invitation",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name, token }),
        },
      );
      if (response.ok) {
        const { projectId } = (await response.json()) as { projectId: string };
        navigate(
          `/projects/new/complete?request=${encodeURIComponent(projectId)}&from=gift`,
        );
        return;
      }
      if (isAuthError(response.status)) {
        notifySessionExpired();
        return;
      }
      if (response.status === 400) {
        setFieldErrors({ name: t("giftScreen.nameInvalid") });
        return;
      }
      if (response.status === 409) {
        setUnavailable(true);
        return;
      }
      setRequestError(t("giftScreen.temporaryError"));
    } catch {
      setRequestError(t("giftScreen.temporaryError"));
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-gray-100 px-4 py-6">
      <div className="mx-auto max-w-xl rounded-md border border-gray-200 bg-white p-4 sm:p-6">
        <h1 className="text-xl font-semibold text-gray-900">
          {t("giftScreen.title")}
        </h1>
        {!token ? (
          <p className="mt-4 text-sm text-gray-700" role="status">
            {t("giftScreen.reopen")}
          </p>
        ) : unavailable ? (
          <p className="mt-4 text-sm text-gray-700" role="alert">
            {t("giftScreen.unavailable")}
          </p>
        ) : (
          <>
            <p className="mt-1 text-sm text-gray-600">
              {t("giftScreen.description")}
            </p>
            <ProjectCreateForm
              name={name}
              fieldErrors={fieldErrors}
              requestError={requestError}
              isSubmitting={isSubmitting}
              submitLabel={t("giftScreen.submit")}
              onNameChange={setName}
              onSubmit={handleSubmit}
            />
          </>
        )}
      </div>
    </main>
  );
}
