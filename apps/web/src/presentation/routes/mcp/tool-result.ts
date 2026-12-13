export type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

export function toolJson(value: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(value) }] };
}

export function toolFailure(message: string): ToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}
