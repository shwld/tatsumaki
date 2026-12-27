import { describe, expect, it } from "vitest";
import { mcpAgentName } from "../src/presentation/mcp-agent-name";

describe("mcpAgentName", () => {
  it.each([
    [undefined, null],
    ["", null],
    ["  \u0007 ", null],
    ["Claude", "Claude"],
    ["Claude Code", "claude-code"],
    ["Claude Code (tatsumaki)", "claude-code"],
    ["Claude Codex", "Claude Codex"],
    ["My\u202e Client\n", "My Client"],
    ["a".repeat(80), "a".repeat(64)],
  ])("%j -> %j", (clientName, expected) => {
    expect(mcpAgentName(clientName)).toBe(expected);
  });
});
