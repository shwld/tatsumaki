import { type ReactNode, useId } from "react";
import { useSectionIndexEntry } from "../contexts/section-index-context";
import { CONTENT_WIDTH_CLASS, type ContentWidth } from "./content-width";

type ProjectSectionTone = "default" | "notice" | "danger";

type ProjectSectionProps = {
  title: string;
  tone?: ProjectSectionTone;
  width?: ContentWidth;
  anchorId?: string;
  children: ReactNode;
};

const TONE_CLASS: Record<ProjectSectionTone, string> = {
  default: "border-gray-200",
  notice:
    "border-yellow-300 bg-yellow-50 dark:border-yellow-800 dark:bg-yellow-950",
  danger: "border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950",
};

const TITLE_CLASS: Record<ProjectSectionTone, string> = {
  default: "text-gray-900",
  notice: "text-yellow-900 dark:text-yellow-200",
  danger: "text-red-900 dark:text-red-200",
};

export function ProjectSection({
  title,
  tone = "default",
  width = "readable",
  anchorId,
  children,
}: ProjectSectionProps) {
  const headingId = useId();
  useSectionIndexEntry(anchorId, title);
  return (
    <section
      id={anchorId}
      // ページ内リンクの移動先がフォーカスを受け取り、キーボード操作をそのセクションから続けられるようにする。
      tabIndex={anchorId ? -1 : undefined}
      aria-labelledby={headingId}
      // scroll-mt は、移動直後に畳まれるアプリヘッダーの高さ分だけ見出しが画面外へ出るのを防ぐ。
      className={`ui-focus mt-2 scroll-mt-16 rounded-md border px-2 pb-2 ${TONE_CLASS[tone]} ${CONTENT_WIDTH_CLASS[width]}`.trimEnd()}
    >
      <h2
        id={headingId}
        className={`-mx-2 mb-1 border-b border-inherit px-2 py-1 text-xs font-semibold ${TITLE_CLASS[tone]}`}
      >
        {title}
      </h2>
      {children}
    </section>
  );
}
