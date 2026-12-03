import type { FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  formatAttachmentFileSize,
  isImageAttachmentMime,
} from "../lib/story-timeline-ui";
import { projectStoryAttachmentContentApiPath } from "../lib/story-routes";
import type { StoryAttachment } from "../types/story";
import { Button } from "./ui/button";
import { LoadingSkeleton, SkeletonText } from "./loading-skeleton";

export type StoryAccordionAttachmentsSectionProps = {
  storyId: string;
  projectId: string;
  attachments: StoryAttachment[];
  attachmentsError: string | null;
  isAttachmentsLoading: boolean;
  selectedAttachmentFile: File | null;
  onAttachmentFileChange: (file: File | null) => void;
  isUploadingAttachment: boolean;
  onUploadSubmit: (event: FormEvent<HTMLFormElement>) => void;
  deletingAttachmentId: string | null;
  onDeleteAttachment: (attachmentId: string) => void;
  readOnly?: boolean;
};

export function StoryAccordionAttachmentsSection({
  storyId,
  projectId,
  attachments,
  attachmentsError,
  isAttachmentsLoading,
  selectedAttachmentFile,
  onAttachmentFileChange,
  isUploadingAttachment,
  onUploadSubmit,
  deletingAttachmentId,
  onDeleteAttachment,
  readOnly = false,
}: StoryAccordionAttachmentsSectionProps) {
  const { t } = useTranslation();
  return (
    <section className="mt-6" aria-labelledby={`story-attachments-${storyId}`}>
      <h4
        id={`story-attachments-${storyId}`}
        className="text-base font-semibold text-gray-700 dark:text-slate-200"
      >
        {t("storyAccordion.attachments.title")}
      </h4>
      <form
        className="mt-2 rounded border border-gray-200 bg-gray-50 p-2 dark:border-slate-700 dark:bg-slate-900/60"
        onSubmit={(e) => {
          void onUploadSubmit(e);
        }}
      >
        <input
          id={`story-attachment-${storyId}`}
          className="ui-focus ui-hit-target mt-1 block w-full text-xs"
          type="file"
          disabled={readOnly}
          onChange={(event) => {
            onAttachmentFileChange(event.target.files?.[0] ?? null);
          }}
        />
        <Button
          size="compact"
          className="mt-2"
          type="submit"
          disabled={
            !selectedAttachmentFile || isUploadingAttachment || readOnly
          }
        >
          {isUploadingAttachment
            ? t("storyAccordion.attachments.uploading")
            : t("storyAccordion.attachments.upload")}
        </Button>
      </form>
      {attachmentsError ? (
        <p className="mt-2 text-xs text-red-700 dark:text-red-300" role="alert">
          {attachmentsError}
        </p>
      ) : null}
      {isAttachmentsLoading ? (
        <LoadingSkeleton
          label={t("storyAccordion.attachments.loading")}
          className="mt-2"
        >
          <SkeletonText lines={2} />
        </LoadingSkeleton>
      ) : null}
      {!isAttachmentsLoading && attachments.length === 0 ? (
        <p className="mt-2 text-xs text-gray-500 dark:text-slate-400">
          {t("storyAccordion.attachments.empty")}
        </p>
      ) : null}
      {attachments.length > 0 ? (
        <ul className="mt-2 space-y-2">
          {attachments.map((attachment) => {
            const contentPath = projectStoryAttachmentContentApiPath(
              projectId,
              storyId,
              attachment.id,
            );
            return (
              <li
                key={attachment.id}
                className="rounded border border-gray-200 bg-gray-50 p-2 dark:border-slate-700 dark:bg-slate-900/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-xs font-medium text-gray-900 dark:text-slate-100">
                    {attachment.fileName}
                  </span>
                  <span className="text-xs text-gray-500 dark:text-slate-400">
                    {formatAttachmentFileSize(attachment.fileSize)}
                  </span>
                </div>
                {isImageAttachmentMime(attachment.mimeType) ? (
                  <img
                    className="mt-2 max-h-40 w-auto rounded border border-gray-200 object-contain"
                    src={contentPath}
                    alt=""
                    loading="lazy"
                  />
                ) : null}
                <div className="mt-2 flex gap-2">
                  <a
                    href={`${contentPath}?download=1`}
                    className="ui-link ui-focus ui-hit-target inline-flex items-center text-xs font-medium"
                  >
                    {t("storyAccordion.attachments.download")}
                  </a>
                  <Button
                    variant="danger"
                    size="compact"
                    type="button"
                    disabled={
                      deletingAttachmentId === attachment.id || readOnly
                    }
                    onClick={() => {
                      void onDeleteAttachment(attachment.id);
                    }}
                  >
                    {deletingAttachmentId === attachment.id
                      ? t("storyAccordion.attachments.deleting")
                      : t("storyAccordion.attachments.delete")}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
