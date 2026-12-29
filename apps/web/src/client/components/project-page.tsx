import type { ReactNode } from "react";
import { CONTENT_WIDTH_CLASS, type ContentWidth } from "./content-width";

type ProjectPageProps = {
  /** Read by assistive technology only; the menu shows where one is. */
  title: string;
  actions?: ReactNode;
  width?: ContentWidth;
  children: ReactNode;
};

export function ProjectPage({
  title,
  actions,
  width = "readable",
  children,
}: ProjectPageProps) {
  return (
    <main className="px-2 py-2">
      <div className={CONTENT_WIDTH_CLASS[width]}>
        <h1 className="sr-only">{title}</h1>
        {actions ? (
          <div className="mb-2 flex flex-wrap items-center justify-end gap-2">
            {actions}
          </div>
        ) : null}
        {children}
      </div>
    </main>
  );
}
