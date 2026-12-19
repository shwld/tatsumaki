import { type FormEvent, type ReactNode, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import type { FieldErrors } from "../types/form";
import { Button } from "./ui/button";

type ProjectCreateFormProps = {
  name: string;
  fieldErrors: FieldErrors;
  requestError: string | null;
  isSubmitting: boolean;
  submitLabel?: string;
  /** Asked just before submitting. */
  terms?: ReactNode;
  onNameChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function ProjectCreateForm({
  name,
  fieldErrors,
  requestError,
  isSubmitting,
  submitLabel,
  terms,
  onNameChange,
  onSubmit,
}: ProjectCreateFormProps) {
  const { t } = useTranslation();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const nameError = fieldErrors.name ?? null;
  const hasNameError = nameError !== null;

  useEffect(() => {
    if (hasNameError) {
      nameInputRef.current?.focus();
    }
  }, [hasNameError]);

  return (
    <form
      className="mt-6 space-y-4"
      onSubmit={onSubmit}
      aria-busy={isSubmitting}
    >
      <div>
        <label
          className="mb-1 block text-sm font-medium text-gray-700"
          htmlFor="projectName"
        >
          {t("projectCreateForm.name")}
        </label>
        <input
          ref={nameInputRef}
          id="projectName"
          className={`ui-field ui-focus ui-hit-target w-full rounded-md border px-3 py-2 text-sm ${
            hasNameError ? "border-red-500" : "border-gray-300"
          }`}
          name="projectName"
          value={name}
          onChange={(event) => onNameChange(event.target.value)}
          aria-invalid={hasNameError ? "true" : "false"}
          aria-describedby={hasNameError ? "projectName-error" : undefined}
          disabled={isSubmitting}
        />
        {nameError ? (
          <p
            id="projectName-error"
            className="mt-1 text-sm text-red-700 dark:text-red-300"
            role="alert"
          >
            {nameError}
          </p>
        ) : null}
      </div>

      {terms}

      {requestError ? (
        <p className="text-sm text-red-700 dark:text-red-300" role="alert">
          {requestError}
        </p>
      ) : null}

      <Button
        className="w-full gap-2 sm:w-auto"
        type="submit"
        disabled={isSubmitting}
        aria-disabled={isSubmitting}
      >
        {isSubmitting ? (
          <>
            <span
              className="size-4 animate-spin rounded-full border-2 border-current/30 border-t-current"
              aria-hidden="true"
            />
            <span>{t("projectCreateForm.creating")}</span>
          </>
        ) : (
          (submitLabel ?? t("projectCreateForm.create"))
        )}
      </Button>
    </form>
  );
}
