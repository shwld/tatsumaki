import { useEffect, useState, type ReactNode } from "react";

import { cn } from "../lib/utils";

const ANNOUNCE_DELAY_MS = 100;

export function LoadingSkeleton({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  // 中身を持ったまま現れた live region は読み上げられないことがあるため、後から入れる。
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setAnnouncement(label), ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [label]);

  return (
    <div role="status" className={cn("flex flex-col", className)}>
      <span className="sr-only">{announcement}</span>
      <div aria-hidden="true" className="contents" data-testid="skeleton-shape">
        {children}
      </div>
    </div>
  );
}

export function SkeletonBlock({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "rounded bg-[var(--color-skeleton)] motion-safe:animate-pulse forced-colors:border",
        className,
      )}
    />
  );
}

const TEXT_WIDTHS = ["w-3/4", "w-1/2", "w-2/3"];

function items(count: number) {
  return Array.from({ length: count }, (_, index) => index);
}

export function SkeletonText({ lines = 3 }: { lines?: number }) {
  return (
    <div className="space-y-2 py-1">
      {items(lines).map((line) => (
        <SkeletonBlock
          key={line}
          className={cn("h-3", TEXT_WIDTHS[line % TEXT_WIDTHS.length])}
        />
      ))}
    </div>
  );
}

export function SkeletonList({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3">
      {items(rows).map((row) => (
        <div
          key={row}
          className="rounded-md border border-[var(--color-border)] p-3"
        >
          <SkeletonText lines={2} />
        </div>
      ))}
    </div>
  );
}

export function SkeletonForm({ fields = 3 }: { fields?: number }) {
  return (
    <div className="space-y-4">
      {items(fields).map((field) => (
        <div key={field} className="space-y-2">
          <SkeletonBlock className="h-3 w-24" />
          <SkeletonBlock className="h-9 w-full" />
        </div>
      ))}
      <SkeletonBlock className="h-9 w-24" />
    </div>
  );
}

export function SkeletonTable({
  rows = 5,
  columns = 5,
}: {
  rows?: number;
  columns?: number;
}) {
  return (
    <div className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
      {items(rows + 1).map((row) => (
        <div key={row} className="flex gap-4 px-4 py-3">
          {items(columns).map((column) => (
            <SkeletonBlock key={column} className="h-3 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function SkeletonStats() {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {items(3).map((card) => (
        <div
          key={card}
          className="space-y-3 rounded-lg border border-[var(--color-border)] p-4"
        >
          <SkeletonBlock className="h-3 w-24" />
          <SkeletonBlock className="h-8 w-16" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonStoryRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-1">
      {items(rows).map((row) => (
        <div
          key={row}
          className="flex items-center gap-2 rounded border border-[var(--color-border)] px-2 py-2"
        >
          <SkeletonBlock className="size-4 shrink-0" />
          <SkeletonBlock
            className={cn("h-3", TEXT_WIDTHS[row % TEXT_WIDTHS.length])}
          />
        </div>
      ))}
    </div>
  );
}

export function SkeletonBoard() {
  return (
    <div className="grid min-h-0 w-full flex-1 content-start gap-2 p-2 md:grid-cols-3">
      {items(3).map((column) => (
        <div
          key={column}
          className={cn("space-y-2", column > 0 && "hidden md:block")}
        >
          <SkeletonBlock className="h-6 w-28" />
          <SkeletonStoryRows rows={5} />
        </div>
      ))}
    </div>
  );
}
