import type { ToolAnnotations } from "@modelcontextprotocol/server";

// Claude のコネクタディレクトリは、全ツールに title と readOnlyHint /
// destructiveHint のどちらかを求める。クライアントはこの注記で、確認なしで
// 実行してよいツールと、毎回確認するツールを分ける。
export const readOnlyToolAnnotations = {
  readOnlyHint: true,
} as const satisfies ToolAnnotations;

export const writeToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
} as const satisfies ToolAnnotations;
