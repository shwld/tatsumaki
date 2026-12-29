import { ListFilter } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

/** Filters stay folded behind one small button that tells when they apply. */
export function FilterPopover({
  activeCount,
  children,
}: {
  activeCount: number;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="compact"
          variant={activeCount > 0 ? "primary" : "secondary"}
        >
          <ListFilter className="size-3.5" aria-hidden="true" />
          {activeCount > 0
            ? t("filterPopover.active", { total: activeCount })
            : t("filterPopover.open")}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        aria-label={t("filterPopover.open")}
        className="flex max-w-[var(--radix-popover-content-available-width)] flex-col gap-2 text-sm"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
