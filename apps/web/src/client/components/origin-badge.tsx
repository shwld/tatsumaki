import {
  Asterisk,
  Bot,
  Glasses,
  Globe,
  KeyRound,
  MousePointer2,
  Plug,
  SquareTerminal,
  Terminal,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ActorChannel } from "../../domain/entities/story-timeline";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

// Neutral glyphs rather than vendor logos, whose use their owners restrict.
const KNOWN_AGENTS = new Map<string, { label: string; Icon: LucideIcon }>([
  ["claude-code", { label: "Claude Code", Icon: Asterisk }],
  ["codex", { label: "Codex", Icon: SquareTerminal }],
  ["copilot-cli", { label: "GitHub Copilot CLI", Icon: Glasses }],
  ["cursor", { label: "Cursor", Icon: MousePointer2 }],
]);

const CHANNELS: Record<ActorChannel, { label: string; Icon: LucideIcon }> = {
  web: { label: "Web", Icon: Globe },
  cli: { label: "tm", Icon: Terminal },
  mcp: { label: "MCP", Icon: Plug },
};

export function agentLabel(agentName: string): string {
  return KNOWN_AGENTS.get(agentName)?.label ?? agentName;
}

/**
 * Marks how an operation was made, on top of the actor avatar: the AI agent,
 * else the API key, else the channel. The whole avatar opens the name, so touch
 * and keyboard users can read it too.
 */
export function OriginBadge({
  agentName,
  apiKeyName,
  actorChannel,
  children,
}: {
  agentName?: string | null;
  apiKeyName?: string | null;
  actorChannel?: ActorChannel | null;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const agent = agentName ? KNOWN_AGENTS.get(agentName) : undefined;
  const channel = actorChannel ? CHANNELS[actorChannel] : undefined;

  let Icon: LucideIcon;
  let description: string;
  let kind: string;
  if (agentName) {
    Icon = agent?.Icon ?? Bot;
    description = t("actorLabel.viaAgent", {
      agent: agent?.label ?? agentName,
    });
    kind = agent ? agentName : "unknown";
  } else if (apiKeyName) {
    Icon = KeyRound;
    description = t("actorLabel.viaApiKey", { name: apiKeyName });
    kind = "api-key";
  } else if (channel) {
    Icon = channel.Icon;
    description = t("actorLabel.viaChannel", { channel: channel.label });
    kind = `channel-${actorChannel}`;
  } else {
    return children;
  }

  return (
    <Popover>
      <PopoverTrigger
        type="button"
        aria-label={description}
        title={description}
        data-agent={kind}
        className="ui-focus ui-hit-target inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full"
      >
        <span className="relative inline-flex">
          {children}
          <span className="absolute -right-1 -bottom-1 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-gray-300 bg-white text-gray-700 dark:border-slate-500 dark:bg-slate-800 dark:text-slate-100">
            <Icon aria-hidden="true" className="h-2.5 w-2.5" />
          </span>
        </span>
      </PopoverTrigger>
      <PopoverContent
        aria-label={description}
        collisionPadding={8}
        className="w-auto min-w-0 max-w-[var(--radix-popover-content-available-width)] px-3 py-2 text-xs break-all whitespace-normal"
      >
        {description}
      </PopoverContent>
    </Popover>
  );
}
