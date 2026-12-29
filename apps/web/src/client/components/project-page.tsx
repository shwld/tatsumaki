import type { ReactNode } from "react";
import { CONTENT_WIDTH_CLASS, type ContentWidth } from "./content-width";

type ProjectPageProps = {
  title: string;
  actions?: ReactNode;
  width?: ContentWidth;
  /** Keeps the h1 for assistive technology only, and tightens the frame. */
  hideTitle?: boolean;
  children: ReactNode;
};

export function ProjectPage({
  title,
  actions,
  width = "readable",
  hideTitle = false,
  children,
}: ProjectPageProps) {
  if (hideTitle) {
    return (
      <main className="px-2 py-2">
        <div className={CONTENT_WIDTH_CLASS[width]}>
          <h1 className="sr-only">{title}</h1>
          {actions}
          {children}
        </div>
      </main>
    );
  }

  return (
    <main className="px-4 py-6">
      <div className={CONTENT_WIDTH_CLASS[width]}>
        {actions ? (
          <div className="mb-6 flex items-center justify-between gap-4">
            <h1 className="text-xl font-semibold text-gray-900">{title}</h1>
            <div className="flex items-center gap-2">{actions}</div>
          </div>
        ) : (
          <h1 className="mb-6 text-xl font-semibold text-gray-900">{title}</h1>
        )}
        {children}
      </div>
    </main>
  );
}
