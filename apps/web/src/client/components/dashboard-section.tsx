import type { ReactNode } from "react";

/**
 * One block of the agent dashboard: a single-line heading with the count, then
 * tight rows. Every list on that screen is built from it.
 */
export function DashboardSection({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children?: ReactNode;
}) {
  return (
    <section className="mt-2" aria-label={title}>
      <h2 className="flex items-center gap-2 border-y border-gray-200 bg-gray-50 px-2 py-1 text-xs font-semibold text-gray-900">
        {title}
        {count === undefined ? null : (
          <span className="font-normal text-gray-500">{count}</span>
        )}
      </h2>
      {children}
    </section>
  );
}

export const DASHBOARD_LIST_CLASS =
  "divide-y divide-gray-200 border-b border-gray-200";

export const DASHBOARD_ROW_CLASS = "flex items-center gap-2 px-2 py-1 text-sm";
