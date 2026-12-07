import { ArrowDown, ArrowUp } from "lucide-react";
import { flushSync } from "react-dom";
import { useTranslation } from "react-i18next";

import { PANEL_LABELS, type PanelType } from "../lib/panel-visibility";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  DropdownMenuLabel,
} from "./ui/dropdown-menu";

const MOVES = [
  { offset: -1, labelKey: "movePanelUp", testId: "up", Icon: ArrowUp },
  { offset: 1, labelKey: "movePanelDown", testId: "down", Icon: ArrowDown },
] as const;

export function PanelSettingsItems({
  order,
  visibility,
  onToggle,
  onShift,
}: {
  order: readonly PanelType[];
  visibility: Record<PanelType, boolean>;
  onToggle: (panel: PanelType) => void;
  onShift: (panel: PanelType, offset: -1 | 1) => void;
}) {
  const { t } = useTranslation();

  return (
    <>
      <DropdownMenuLabel className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
        {t("storyMultiPanelScreen.panelMenu.panels")}
      </DropdownMenuLabel>
      {order.map((panel, index) => (
        <div key={panel} className="flex items-center">
          <DropdownMenuCheckboxItem
            checked={visibility[panel]}
            className="flex-1 text-xs"
            onCheckedChange={(checked) => {
              if ((checked === true) !== visibility[panel]) onToggle(panel);
            }}
            data-testid={`panel-toggle-${panel}`}
          >
            {PANEL_LABELS[panel]}
          </DropdownMenuCheckboxItem>
          {MOVES.map(({ offset, labelKey, testId, Icon }) => (
            <DropdownMenuItem
              key={testId}
              aria-label={t(`storyMultiPanelScreen.panelMenu.${labelKey}`, {
                panel: PANEL_LABELS[panel],
              })}
              // disabled にすると端へ動かした直後のフォーカスが外れる。
              aria-disabled={!order[index + offset]}
              className="justify-center aria-disabled:text-[var(--color-on-disabled)]"
              data-testid={`panel-move-${testId}-${panel}`}
              onSelect={(event) => {
                event.preventDefault();
                const item = event.currentTarget as HTMLElement;
                // 行の並び替えで DOM が移動するとフォーカスが失われる。
                flushSync(() => onShift(panel, offset));
                item.focus();
              }}
            >
              <Icon className="size-3.5" aria-hidden />
            </DropdownMenuItem>
          ))}
        </div>
      ))}
    </>
  );
}
