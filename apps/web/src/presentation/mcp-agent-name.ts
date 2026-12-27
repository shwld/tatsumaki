const MAX_LENGTH = 64;
// Claude Code's client metadata document says "Claude Code"; `tm` sends
// "claude-code". One ID keeps them the same agent.
const CLAUDE_CODE_CLIENT_NAME = /^Claude Code( \(.*\))?$/;

/**
 * The agent name recorded for MCP writes, from the OAuth client's self-reported
 * name. Display metadata only; it must not take part in authorization.
 */
export function mcpAgentName(clientName: string | undefined): string | null {
  const name = clientName?.replace(/[\p{Cc}\p{Cf}]/gu, "").trim();
  if (!name) return null;
  if (CLAUDE_CODE_CLIENT_NAME.test(name)) return "claude-code";
  return [...name].slice(0, MAX_LENGTH).join("");
}
