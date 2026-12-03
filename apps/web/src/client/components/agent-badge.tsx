import {
  Asterisk,
  Bot,
  Glasses,
  MousePointer2,
  SquareTerminal,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

// Neutral glyphs rather than vendor logos, whose use their owners restrict.
const KNOWN_AGENTS = new Map<string, { label: string; Icon: LucideIcon }>([
  ["claude-code", { label: "Claude Code", Icon: Asterisk }],
  ["codex", { label: "Codex", Icon: SquareTerminal }],
  ["copilot-cli", { label: "GitHub Copilot CLI", Icon: Glasses }],
  ["cursor", { label: "Cursor", Icon: MousePointer2 }],
]);

/**
 * Marks an operation made through an AI agent, on top of the actor avatar. The
 * whole avatar opens the name, so touch and keyboard users can read it too.
 */
export function AgentBadge({ agentName }: { agentName: string }) {
  const { t } = useTranslation();
  const known = KNOWN_AGENTS.get(agentName);
  const Icon = known?.Icon ?? Bot;
  const description = t("actorLabel.viaAgent", {
    agent: known?.label ?? agentName,
  });

  return (
    <Popover>
      <PopoverTrigger
        type="button"
        aria-label={description}
        title={description}
        data-agent={known ? agentName : "unknown"}
        className="ui-focus absolute inset-0 cursor-pointer rounded-full"
      >
        <span className="absolute -right-1 -bottom-1 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-gray-300 bg-white text-gray-700 dark:border-slate-500 dark:bg-slate-800 dark:text-slate-100">
          <Icon aria-hidden="true" className="h-2.5 w-2.5" />
        </span>
      </PopoverTrigger>
      <PopoverContent className="w-auto min-w-0 px-3 py-2 text-xs">
        {description}
      </PopoverContent>
    </Popover>
  );
}
