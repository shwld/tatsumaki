import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Pencil, Trash2, X } from "lucide-react";
import { useProjectLabelMutations } from "../hooks/use-project-label-mutations";
import type { ProjectLabel } from "../types/project-label";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { UNKNOWN_LABEL_COLOR } from "./story-label-chips";

const DEFAULT_COLOR = "#6b7280";

const PRESET_COLORS = [
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#06b6d4",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#6b7280",
  "#1e293b",
] as const;

type LabelMultiSelectProps = {
  projectId: string;
  selectedLabelIds: string[];
  projectLabels: ProjectLabel[];
  disabled?: boolean;
  onSelectedLabelIdsChange: (labelIds: string[]) => void;
};

export function LabelMultiSelect({
  projectId,
  selectedLabelIds,
  projectLabels,
  disabled,
  onSelectedLabelIdsChange,
}: LabelMultiSelectProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState(DEFAULT_COLOR);
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(DEFAULT_COLOR);

  const {
    createLabel,
    updateLabel,
    deleteLabel,
    isSubmitting,
    error,
    setError,
  } = useProjectLabelMutations(projectId);

  const unknownLabelIds = selectedLabelIds.filter(
    (id) => !projectLabels.some((pl) => pl.id === id),
  );

  const handleToggle = useCallback(
    (labelId: string) => {
      const next = selectedLabelIds.includes(labelId)
        ? selectedLabelIds.filter((id) => id !== labelId)
        : [...selectedLabelIds, labelId];
      onSelectedLabelIdsChange(next);
    },
    [selectedLabelIds, onSelectedLabelIdsChange],
  );

  const handleRemoveChip = useCallback(
    (labelId: string) => {
      onSelectedLabelIdsChange(selectedLabelIds.filter((id) => id !== labelId));
    },
    [selectedLabelIds, onSelectedLabelIdsChange],
  );

  const handleCreate = useCallback(async () => {
    if (!newName.trim()) return;
    const label = await createLabel({ name: newName.trim(), color: newColor });
    if (label) {
      onSelectedLabelIdsChange([...selectedLabelIds, label.id]);
      setNewName("");
      setNewColor(DEFAULT_COLOR);
    }
  }, [
    createLabel,
    newName,
    newColor,
    selectedLabelIds,
    onSelectedLabelIdsChange,
  ]);

  const handleStartEdit = useCallback(
    (label: ProjectLabel) => {
      setEditingLabelId(label.id);
      setEditName(label.name);
      setEditColor(label.color);
      setError(null);
    },
    [setError],
  );

  const handleSaveEdit = useCallback(
    async (label: ProjectLabel) => {
      if (!editName.trim()) return;
      const updated = await updateLabel(label.id, {
        name: editName.trim(),
        color: editColor,
      });
      if (updated) {
        setEditingLabelId(null);
      }
    },
    [updateLabel, editName, editColor],
  );

  const handleDelete = useCallback(
    async (label: ProjectLabel) => {
      if (
        !window.confirm(
          t("storyAccordion.labels.deleteConfirm", { name: label.name }),
        )
      ) {
        return;
      }
      const success = await deleteLabel(label.id);
      if (success && selectedLabelIds.includes(label.id)) {
        onSelectedLabelIdsChange(
          selectedLabelIds.filter((id) => id !== label.id),
        );
      }
    },
    [deleteLabel, selectedLabelIds, onSelectedLabelIdsChange, t],
  );

  const visibleChips = selectedLabelIds.slice(0, 3);
  const extraCount = selectedLabelIds.length - 3;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        {visibleChips.map((labelId) => {
          const meta = projectLabels.find((pl) => pl.id === labelId);
          const name = meta?.name ?? labelId;
          return (
            <span
              key={labelId}
              className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-xs font-medium text-white"
              style={{
                backgroundColor: meta?.color ?? UNKNOWN_LABEL_COLOR,
              }}
            >
              {name}
              {!disabled && (
                <button
                  type="button"
                  className="ui-focus ui-hit-target inline-flex size-6 items-center justify-center rounded-full"
                  onClick={() => handleRemoveChip(labelId)}
                  aria-label={t("storyAccordion.labels.remove", { name })}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          );
        })}
        {extraCount > 0 && (
          <span className="inline-flex items-center rounded-full bg-gray-300 px-1.5 py-0.5 text-xs font-medium text-gray-700 dark:bg-slate-600 dark:text-slate-200">
            +{extraCount}
          </span>
        )}
        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            aria-label={
              selectedLabelIds.length === 0
                ? undefined
                : t("storyAccordion.labels.select")
            }
            className="ui-focus ui-hit-target flex min-h-7 min-w-24 flex-1 items-center any-pointer-coarse:min-h-11 rounded-md border border-gray-300 bg-white px-2 py-0.5 text-left text-xs text-gray-500 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600"
          >
            {selectedLabelIds.length === 0 ? (
              t("storyAccordion.labels.select")
            ) : (
              <Pencil className="h-3 w-3" aria-hidden="true" />
            )}
          </button>
        </PopoverTrigger>
      </div>
      <PopoverContent className="w-72 p-2" align="start">
        <div className="max-h-64 overflow-y-auto">
          {projectLabels.length === 0 && (
            <p className="px-1 py-1 text-xs text-gray-500">
              {t("storyAccordion.labels.empty")}
            </p>
          )}
          {projectLabels.map((label) =>
            editingLabelId === label.id ? (
              <div
                key={label.id}
                className="mb-1 space-y-1 rounded border border-gray-200 p-2 dark:border-slate-600"
              >
                <input
                  className="ui-field ui-focus ui-hit-target w-full rounded-md border border-gray-300 px-2 py-1 text-sm dark:border-slate-600 dark:text-slate-100"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder={t("storyAccordion.labels.name")}
                  disabled={isSubmitting}
                />
                <div className="flex flex-wrap gap-1">
                  {PRESET_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className="ui-focus ui-hit-target inline-flex size-6 items-center justify-center rounded-full"
                      onClick={() => setEditColor(color)}
                      aria-label={color}
                      aria-pressed={editColor === color}
                    >
                      <span
                        aria-hidden
                        className={`size-4 rounded-full border-2 ${editColor === color ? "border-[var(--color-text)]" : "border-transparent"}`}
                        style={{ backgroundColor: color }}
                      />
                    </button>
                  ))}
                </div>
                <div className="flex justify-end gap-1">
                  <Button
                    variant="ghost"
                    size="compact"
                    type="button"
                    onClick={() => setEditingLabelId(null)}
                    disabled={isSubmitting}
                  >
                    {t("storyAccordion.labels.cancel")}
                  </Button>
                  <Button
                    size="compact"
                    type="button"
                    onClick={() => void handleSaveEdit(label)}
                    disabled={isSubmitting || !editName.trim()}
                  >
                    {t("storyAccordion.labels.save")}
                  </Button>
                </div>
              </div>
            ) : (
              <div
                key={label.id}
                className="group flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-gray-50 dark:hover:bg-slate-800"
              >
                <button
                  type="button"
                  className="ui-focus ui-hit-target flex flex-1 items-center gap-1.5 rounded text-left"
                  onClick={() => handleToggle(label.id)}
                  disabled={disabled || isSubmitting}
                >
                  <span
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: label.color }}
                  />
                  <span className="flex-1 truncate text-xs text-gray-700 dark:text-slate-200">
                    {label.name}
                  </span>
                  {selectedLabelIds.includes(label.id) && (
                    <Check className="h-3 w-3 shrink-0 text-[var(--color-link)]" />
                  )}
                </button>
                <div className="flex shrink-0 items-center gap-0.5 opacity-0 focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                  <Button
                    variant="ghost"
                    size="compact"
                    type="button"
                    onClick={() => handleStartEdit(label)}
                    disabled={disabled || isSubmitting}
                    aria-label={t("storyAccordion.labels.edit", {
                      name: label.name,
                    })}
                  >
                    <Pencil className="h-3 w-3" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="compact"
                    type="button"
                    onClick={() => void handleDelete(label)}
                    disabled={disabled || isSubmitting}
                    aria-label={t("storyAccordion.labels.delete", {
                      name: label.name,
                    })}
                  >
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            ),
          )}
          {unknownLabelIds.length > 0 && (
            <>
              <hr className="my-1 border-gray-100 dark:border-slate-700" />
              <p className="px-1 py-0.5 text-xs text-gray-500">
                {t("storyAccordion.labels.undefined")}
              </p>
              {unknownLabelIds.map((labelId) => (
                <div
                  key={labelId}
                  className="flex items-center gap-1.5 rounded px-1 py-0.5"
                >
                  <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-gray-400" />
                  <span className="flex-1 truncate text-xs text-gray-500 dark:text-slate-400">
                    {labelId}
                  </span>
                  <Check className="h-3 w-3 shrink-0 text-[var(--color-link)]" />
                </div>
              ))}
            </>
          )}
        </div>

        <hr className="my-2 border-gray-100 dark:border-slate-700" />

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-gray-500 dark:text-slate-400">
            {t("storyAccordion.labels.addNew")}
          </p>
          <input
            className="ui-field ui-focus ui-hit-target w-full rounded-md border border-gray-300 px-2 py-1 text-sm dark:border-slate-600 dark:text-slate-100"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t("storyAccordion.labels.name")}
            disabled={isSubmitting}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleCreate();
              }
            }}
          />
          <div className="flex flex-wrap gap-1">
            {PRESET_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                className="ui-focus ui-hit-target inline-flex size-6 items-center justify-center rounded-full"
                onClick={() => setNewColor(color)}
                aria-label={color}
                aria-pressed={newColor === color}
              >
                <span
                  aria-hidden
                  className={`size-4 rounded-full border-2 ${newColor === color ? "border-[var(--color-text)]" : "border-transparent"}`}
                  style={{ backgroundColor: color }}
                />
              </button>
            ))}
          </div>
          {error && (
            <p className="text-xs text-red-700 dark:text-red-300" role="alert">
              {error}
            </p>
          )}
          <Button
            size="compact"
            className="w-full"
            type="button"
            onClick={() => void handleCreate()}
            disabled={isSubmitting || !newName.trim()}
          >
            {isSubmitting
              ? t("storyAccordion.labels.processing")
              : t("storyAccordion.labels.add")}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
