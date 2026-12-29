import { err, ok, type Result } from "neverthrow";

export const DECISION_STATUSES = [
  "open",
  "answered",
  "acknowledged",
  "cancelled",
] as const;
export type DecisionStatus = (typeof DECISION_STATUSES)[number];

export const DECISION_LIMITS = {
  components: 10,
  options: 10,
  question: 500,
  context: 10_000,
  label: 500,
  description: 1_000,
  textMaxLength: 10_000,
  textDefaultMaxLength: 2_000,
} as const;

export type DecisionOption = {
  id: string;
  label: string;
  description: string | null;
  recommended: boolean;
};

/** The catalog of form parts an agent may use (ADR-0022). */
export type DecisionComponent =
  | {
      type: "choice";
      id: string;
      label: string;
      multiple: boolean;
      required: boolean;
      options: DecisionOption[];
      allowOther: boolean;
    }
  | {
      type: "text";
      id: string;
      label: string;
      required: boolean;
      multiline: boolean;
      maxLength: number;
    };

export type DecisionChoiceValue = { selected: string[]; other: string | null };
export type DecisionAnswer = {
  values: Record<string, DecisionChoiceValue | string>;
};

export type StoryDecision = {
  number: number;
  storyId: string;
  storyNumber: number;
  status: DecisionStatus;
  question: string;
  /** Markdown; every other text is plain. */
  context: string;
  components: DecisionComponent[];
  answer:
    | (DecisionAnswer & {
        answeredBy: { userId: string | null; name: string | null };
        answeredAt: string;
        /** Grows with every save; sent back when the answer is received. */
        revision: number;
      })
    | null;
  agentName: string | null;
  acknowledgedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

// The ID becomes an object key of the answer, so prototype names are refused.
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const RESERVED_IDS = new Set(["__proto__", "constructor", "prototype"]);

type Parsed<T> = Result<T, string>;
type Fields = Record<string, unknown>;

function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseText(value: unknown, name: string, max: number): Parsed<string> {
  if (typeof value !== "string" || value.trim() === "") {
    return err(`${name} is required`);
  }
  if (value.length > max) {
    return err(`${name} must be at most ${max} characters`);
  }
  return ok(value);
}

function parseFlag(value: unknown, name: string): Parsed<boolean> {
  if (value === undefined) return ok(false);
  return typeof value === "boolean"
    ? ok(value)
    : err(`${name} must be a boolean`);
}

function parseId(
  value: unknown,
  name: string,
  used: Set<string>,
): Parsed<string> {
  if (
    typeof value !== "string" ||
    !ID_PATTERN.test(value) ||
    RESERVED_IDS.has(value)
  ) {
    return err(`${name} must be 1-64 letters, digits, "_" or "-"`);
  }
  if (used.has(value)) return err(`${name} "${value}" is used twice`);
  used.add(value);
  return ok(value);
}

function parseOptions(value: unknown, name: string): Parsed<DecisionOption[]> {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > DECISION_LIMITS.options
  ) {
    return err(`${name} must have 1-${DECISION_LIMITS.options} options`);
  }
  const used = new Set<string>();
  const options: DecisionOption[] = [];
  for (const [index, raw] of value.entries()) {
    const at = `${name}[${index}]`;
    if (!isFields(raw)) return err(`${at} must be an object`);
    const id = parseId(raw.id, `${at}.id`, used);
    if (id.isErr()) return err(id.error);
    const label = parseText(raw.label, `${at}.label`, DECISION_LIMITS.label);
    if (label.isErr()) return err(label.error);
    const recommended = parseFlag(raw.recommended, `${at}.recommended`);
    if (recommended.isErr()) return err(recommended.error);
    let description: string | null = null;
    if (raw.description !== undefined && raw.description !== null) {
      const parsed = parseText(
        raw.description,
        `${at}.description`,
        DECISION_LIMITS.description,
      );
      if (parsed.isErr()) return err(parsed.error);
      description = parsed.value;
    }
    options.push({
      id: id.value,
      label: label.value,
      description,
      recommended: recommended.value,
    });
  }
  return ok(options);
}

function parseComponent(
  raw: unknown,
  at: string,
  used: Set<string>,
): Parsed<DecisionComponent> {
  if (!isFields(raw)) return err(`${at} must be an object`);
  if (raw.type !== "choice" && raw.type !== "text") {
    return err(`${at}.type must be "choice" or "text"`);
  }
  const id = parseId(raw.id, `${at}.id`, used);
  if (id.isErr()) return err(id.error);
  const label = parseText(raw.label, `${at}.label`, DECISION_LIMITS.label);
  if (label.isErr()) return err(label.error);
  const required = parseFlag(raw.required, `${at}.required`);
  if (required.isErr()) return err(required.error);
  const base = { id: id.value, label: label.value, required: required.value };

  if (raw.type === "choice") {
    const multiple = parseFlag(raw.multiple, `${at}.multiple`);
    if (multiple.isErr()) return err(multiple.error);
    const allowOther = parseFlag(raw.allowOther, `${at}.allowOther`);
    if (allowOther.isErr()) return err(allowOther.error);
    const options = parseOptions(raw.options, `${at}.options`);
    if (options.isErr()) return err(options.error);
    return ok({
      ...base,
      type: "choice",
      multiple: multiple.value,
      options: options.value,
      allowOther: allowOther.value,
    });
  }

  const multiline = parseFlag(raw.multiline, `${at}.multiline`);
  if (multiline.isErr()) return err(multiline.error);
  const maxLength = raw.maxLength ?? DECISION_LIMITS.textDefaultMaxLength;
  if (
    typeof maxLength !== "number" ||
    !Number.isInteger(maxLength) ||
    maxLength < 1 ||
    maxLength > DECISION_LIMITS.textMaxLength
  ) {
    return err(
      `${at}.maxLength must be an integer from 1 to ${DECISION_LIMITS.textMaxLength}`,
    );
  }
  return ok({
    ...base,
    type: "text",
    multiline: multiline.value,
    maxLength,
  });
}

export function parseDecisionRequest(input: {
  question: unknown;
  context?: unknown;
  components: unknown;
}): Parsed<{
  question: string;
  context: string;
  components: DecisionComponent[];
}> {
  const question = parseText(
    input.question,
    "question",
    DECISION_LIMITS.question,
  );
  if (question.isErr()) return err(question.error);
  const context = input.context ?? "";
  if (typeof context !== "string" || context.length > DECISION_LIMITS.context) {
    return err(
      `context must be a string of at most ${DECISION_LIMITS.context} characters`,
    );
  }
  const { components: raw } = input;
  if (
    !Array.isArray(raw) ||
    raw.length === 0 ||
    raw.length > DECISION_LIMITS.components
  ) {
    return err(
      `components must have 1-${DECISION_LIMITS.components} components`,
    );
  }
  const used = new Set<string>();
  const components: DecisionComponent[] = [];
  for (const [index, item] of raw.entries()) {
    const component = parseComponent(item, `components[${index}]`, used);
    if (component.isErr()) return err(component.error);
    components.push(component.value);
  }
  return ok({ question: question.value, context, components });
}

function parseChoiceValue(
  component: Extract<DecisionComponent, { type: "choice" }>,
  value: unknown,
): Parsed<DecisionChoiceValue> {
  const at = `values.${component.id}`;
  const raw = value ?? { selected: [] };
  if (!isFields(raw) || !Array.isArray(raw.selected)) {
    return err(`${at} must be { selected, other }`);
  }
  const known = new Set(component.options.map((option) => option.id));
  const selected: string[] = [];
  for (const id of raw.selected) {
    if (typeof id !== "string" || !known.has(id) || selected.includes(id)) {
      return err(`${at}.selected must list distinct option IDs`);
    }
    selected.push(id);
  }
  const rawOther = raw.other ?? null;
  if (rawOther !== null && typeof rawOther !== "string") {
    return err(`${at}.other must be a string or null`);
  }
  const other = rawOther?.trim() ? rawOther : null;
  if (other !== null && !component.allowOther) {
    return err(`${at}.other is not allowed`);
  }
  if (other !== null && other.length > DECISION_LIMITS.textDefaultMaxLength) {
    return err(`${at}.other is too long`);
  }
  const count = selected.length + (other === null ? 0 : 1);
  if (component.required && count === 0) return err(`${at} is required`);
  if (!component.multiple && count > 1) {
    return err(`${at} accepts only one choice`);
  }
  return ok({ selected, other });
}

function parseTextValue(
  component: Extract<DecisionComponent, { type: "text" }>,
  value: unknown,
): Parsed<string> {
  const at = `values.${component.id}`;
  const text = value ?? "";
  if (typeof text !== "string") return err(`${at} must be a string`);
  if (component.required && text.trim() === "") return err(`${at} is required`);
  if (text.length > component.maxLength) {
    return err(`${at} must be at most ${component.maxLength} characters`);
  }
  if (!component.multiline && /[\r\n]/.test(text)) {
    return err(`${at} must be a single line`);
  }
  return ok(text);
}

/** Checks a person's answer against the form; omitted parts are left empty. */
export function parseDecisionAnswer(
  components: DecisionComponent[],
  input: unknown,
): Parsed<DecisionAnswer> {
  if (!isFields(input) || !isFields(input.values)) {
    return err("values is required");
  }
  const raw = input.values;
  const ids = new Set(components.map((component) => component.id));
  const unknown = Object.keys(raw).find((id) => !ids.has(id));
  if (unknown !== undefined) return err(`values.${unknown} is not in the form`);

  const values: DecisionAnswer["values"] = {};
  for (const component of components) {
    const value = Object.hasOwn(raw, component.id)
      ? raw[component.id]
      : undefined;
    const parsed: Parsed<DecisionChoiceValue | string> =
      component.type === "choice"
        ? parseChoiceValue(component, value)
        : parseTextValue(component, value);
    if (parsed.isErr()) return err(parsed.error);
    values[component.id] = parsed.value;
  }
  return ok({ values });
}
