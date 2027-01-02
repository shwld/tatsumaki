import { ChevronDown, ChevronRight } from "lucide-react";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type {
  DecisionAnswer,
  DecisionChoiceValue,
  DecisionComponent,
} from "../../domain/entities/story-decision";
import { DECISION_LIMITS } from "../../domain/entities/story-decision";
import type { PendingDecision } from "../../domain/repositories/story-decision-repository";
import { useToast } from "../contexts/toast-context";
import { useAnswerDecision } from "../hooks/use-decisions";
import { MarkdownPreview } from "./markdown-preview";
import { Button } from "./ui/button";

type Values = DecisionAnswer["values"];

const EMPTY_CHOICE: DecisionChoiceValue = { selected: [], other: null };

const FIELD_CLASS =
  "ui-field ui-focus w-full rounded-md border border-gray-300 px-2 py-1 text-sm text-gray-900";

const OPTION_CLASS = "ui-hit-target flex items-start gap-2";

function isFilled(value: Values[string] | undefined): boolean {
  if (typeof value === "string") return value.trim() !== "";
  if (!value) return false;
  return value.selected.length > 0 || Boolean(value.other?.trim());
}

function Choice({
  component,
  value,
  disabled,
  onChange,
}: {
  component: Extract<DecisionComponent, { type: "choice" }>;
  value: DecisionChoiceValue;
  disabled: boolean;
  onChange: (value: DecisionChoiceValue) => void;
}) {
  const { t } = useTranslation();
  const name = useId();
  const type = component.multiple ? "checkbox" : "radio";
  const toggle = (id: string, checked: boolean) => {
    if (!component.multiple) return onChange({ selected: [id], other: null });
    onChange({
      ...value,
      selected: checked
        ? [...value.selected, id]
        : value.selected.filter((selected) => selected !== id),
    });
  };
  return (
    <>
      {component.options.map((option) => (
        <label key={option.id} className={OPTION_CLASS}>
          <input
            type={type}
            name={name}
            className="mt-1"
            disabled={disabled}
            checked={value.selected.includes(option.id)}
            onChange={(event) => toggle(option.id, event.target.checked)}
          />
          <span className="min-w-0 break-words">
            {option.label}
            {option.recommended ? (
              <span className="text-gray-600">
                {t("decisionCard.recommended")}
              </span>
            ) : null}
            {option.description ? (
              <span className="block text-xs text-gray-600">
                {option.description}
              </span>
            ) : null}
          </span>
        </label>
      ))}
      {component.allowOther ? (
        <div className="flex flex-wrap items-center gap-2">
          <label className={OPTION_CLASS}>
            <input
              type={type}
              name={name}
              className="mt-1"
              disabled={disabled}
              checked={value.other !== null}
              onChange={(event) =>
                onChange(
                  component.multiple
                    ? { ...value, other: event.target.checked ? "" : null }
                    : { selected: [], other: "" },
                )
              }
            />
            {t("decisionCard.other")}
          </label>
          {value.other !== null ? (
            <input
              type="text"
              aria-label={t("decisionCard.otherText", {
                label: component.label,
              })}
              className={`${FIELD_CLASS} min-w-40 flex-1`}
              disabled={disabled}
              maxLength={DECISION_LIMITS.textDefaultMaxLength}
              value={value.other}
              onChange={(event) =>
                onChange({ ...value, other: event.target.value })
              }
            />
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** What was answered, in the words the person chose from and wrote. */
function useAnswerSummary(decision: PendingDecision): string {
  const { t } = useTranslation();
  const parts = decision.components.flatMap((component) => {
    const value = decision.answer?.values[component.id];
    if (!isFilled(value)) return [];
    if (typeof value === "string") return [value.trim()];
    if (component.type !== "choice" || !value) return [];
    const chosen = component.options
      .filter((option) => value.selected.includes(option.id))
      .map((option) => option.label);
    const other = value.other?.trim();
    if (other) chosen.push(`${t("decisionCard.other")}: ${other}`);
    return [chosen.join(", ")];
  });
  return parts.join(" / ") || t("decisionCard.noAnswer");
}

/**
 * One decision with its form. Only the parts of the catalog are drawn, and what
 * the person has entered stays while the list is loaded again. An answered one
 * is a single line until it is opened to change the answer.
 */
export function DecisionCard({
  decision,
  canAnswer,
  header,
  summaryHeader,
  actions,
}: {
  decision: PendingDecision;
  canAnswer: boolean;
  /** Which story it is, where the screen does not say so itself. */
  header?: ReactNode;
  /** The same, short enough for the single line of an answered one. */
  summaryHeader?: ReactNode;
  actions?: ReactNode;
}) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const fieldId = useId();
  // Null until the person changes something, so a newer answer shows.
  const [draft, setDraft] = useState<Values | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const values = draft ?? decision.answer?.values ?? {};
  // Null until the person opens or closes it. An answer that arrives while
  // something is typed must not close over it.
  const [opened, setOpened] = useState<boolean | null>(null);
  const answered = decision.status === "answered";
  const expanded = !answered || (opened ?? draft !== null);
  const summary = useAnswerSummary(decision);
  const save = useAnswerDecision(
    decision,
    {
      onSaved: () => {
        setDraft(null);
        setOpened(null);
      },
      onError: (message) => showToast("error", message),
    },
    t("decisionCard.conflict"),
  );
  const disabled = !canAnswer || save.isPending;

  const set = (id: string, value: Values[string]) => {
    setDraft({ ...values, [id]: value });
    setMissing((current) => current.filter((item) => item !== id));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const empty = decision.components
      .filter((c) => c.required && !isFilled(values[c.id]))
      .map((c) => c.id);
    setMissing(empty);
    if (empty.length === 0) save.mutate({ values });
  };

  const formId = `${fieldId}-form`;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const form = (
    <form
      id={formId}
      aria-label={decision.question}
      className={`space-y-2 text-sm text-gray-900 ${answered ? "border-t border-gray-200 p-3" : "rounded-md border border-gray-200 p-3"}`}
      onSubmit={submit}
      noValidate
    >
      {header}
      <p className="font-semibold break-words">{decision.question}</p>
      {decision.context ? <MarkdownPreview content={decision.context} /> : null}
      {decision.components.map((component) => {
        const value = values[component.id];
        const id = `${fieldId}-${component.id}`;
        return (
          <fieldset key={component.id} className="space-y-1">
            <legend className="mb-1 text-xs font-medium text-gray-700">
              {component.label}
              {component.required ? t("decisionCard.required") : null}
            </legend>
            {component.type === "choice" ? (
              <Choice
                component={component}
                value={typeof value === "object" ? value : EMPTY_CHOICE}
                disabled={disabled}
                onChange={(next) => set(component.id, next)}
              />
            ) : component.multiline ? (
              <textarea
                id={id}
                aria-label={component.label}
                className={FIELD_CLASS}
                rows={3}
                disabled={disabled}
                maxLength={component.maxLength}
                value={typeof value === "string" ? value : ""}
                onChange={(event) => set(component.id, event.target.value)}
              />
            ) : (
              <input
                id={id}
                type="text"
                aria-label={component.label}
                className={FIELD_CLASS}
                disabled={disabled}
                maxLength={component.maxLength}
                value={typeof value === "string" ? value : ""}
                onChange={(event) => set(component.id, event.target.value)}
              />
            )}
            {missing.includes(component.id) ? (
              <p role="alert" className="text-xs text-red-600">
                {t("decisionCard.missing")}
              </p>
            ) : null}
          </fieldset>
        );
      })}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {actions}
        {canAnswer ? (
          <Button type="submit" size="compact" disabled={save.isPending}>
            {t("decisionCard.save")}
          </Button>
        ) : null}
      </div>
    </form>
  );
  if (!answered) return form;

  // The story link sits beside the button, since a link cannot be inside it.
  return (
    <div className="rounded-md border border-gray-200 text-sm text-gray-900">
      <div className="flex min-w-0 flex-col px-3 sm:flex-row sm:items-center sm:gap-2">
        {summaryHeader}
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={expanded ? formId : undefined}
          className="ui-focus ui-hit-target flex min-w-0 flex-1 flex-wrap items-center gap-x-2 py-1 text-left sm:flex-nowrap"
          onClick={() => setOpened(!expanded)}
        >
          <Chevron className="size-3.5 shrink-0" aria-hidden="true" />
          {/* On a phone the answer and the state go to a second line. */}
          <span className="min-w-0 flex-1 basis-4/5 truncate sm:basis-0">
            {decision.question}
          </span>
          <span className="min-w-0 flex-1 basis-1/3 truncate font-semibold sm:basis-0">
            {summary}
          </span>
          <span className="shrink-0 text-xs text-gray-600">
            {t("decisionCard.answered")}
          </span>
        </button>
      </div>
      {expanded ? form : null}
    </div>
  );
}
