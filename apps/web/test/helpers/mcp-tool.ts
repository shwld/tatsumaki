import { env } from "cloudflare:test";
import { expect } from "vitest";
import { handleMcpRequest } from "../../src/presentation/routes/mcp";

export type McpBindings = Parameters<typeof handleMcpRequest>[1];

/** Calls a project's MCP tool as `userId`, without the OAuth layer. */
export function createMcpToolCaller(projectId: () => string, userId: string) {
  return async function callTool(
    name: string,
    args: Record<string, unknown> = {},
    {
      as = userId,
      bindings = env as unknown as McpBindings,
    }: { as?: string; bindings?: McpBindings } = {},
  ) {
    const response = await handleMcpRequest(
      new Request("https://localhost/programmatic-api/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2025-03-26",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: name,
          method: "tools/call",
          params: { name, arguments: { projectId: projectId(), ...args } },
        }),
      }),
      bindings,
      { id: as } as Parameters<typeof handleMcpRequest>[2],
    );
    const raw = await response.text();
    const data = raw.startsWith("{")
      ? raw
      : raw
          .split("\n")
          .filter((line) => line.startsWith("data: "))
          .map((line) => line.slice("data: ".length))
          .join("\n");
    const { result } = JSON.parse(data) as {
      result: { isError?: boolean; content: { text: string }[] };
    };
    const text = result.content[0]!.text;
    return {
      isError: result.isError === true,
      text,
      json: () => {
        expect(result.isError, text).not.toBe(true);
        return JSON.parse(text);
      },
    };
  };
}
