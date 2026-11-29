import { Button } from "./ui/button";
import { type RefObject } from "react";
import { AutoGrowSingleLineTextarea } from "./auto-grow-single-line-textarea";
import { useTranslation } from "react-i18next";

type StoryTitleEditPopoverFieldsProps = {
  titleDraft: string;
  onTitleDraftChange: (value: string) => void;
  originalTitle: string;
  isSaving: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onSave: () => void;
  onCancel: () => void;
};

export function StoryTitleEditPopoverFields({
  titleDraft,
  onTitleDraftChange,
  originalTitle,
  isSaving,
  inputRef,
  onSave,
  onCancel,
}: StoryTitleEditPopoverFieldsProps) {
  const { t } = useTranslation();
  const trimmed = titleDraft.trim();
  return (
    <>
      <p className="mb-2 text-xs font-medium text-gray-600">
        {t("storyMultiPanelScreen.editTitle.heading")}
      </p>
      <div className="flex gap-2">
        <AutoGrowSingleLineTextarea
          ref={inputRef}
          rows={1}
          className="ui-field ui-focus ui-hit-target min-w-0 flex-1 resize-none rounded border border-gray-200 px-2 py-1 text-sm"
          value={titleDraft}
          onChange={onTitleDraftChange}
          onEnterKey={() => {
            if (!isSaving) void onSave();
          }}
          onEscapeKey={onCancel}
        />
        <Button
          type="button"
          disabled={!trimmed || trimmed === originalTitle.trim() || isSaving}
          onClick={() => void onSave()}
        >
          {t("storyMultiPanelScreen.editTitle.save")}
        </Button>
      </div>
    </>
  );
}
