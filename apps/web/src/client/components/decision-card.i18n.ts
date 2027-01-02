export const decisionCardJa = {
  decisionCard: {
    title: "要判断",
    awaiting: "要判断",
    recommended: "（推奨）",
    required: "（必須）",
    other: "その他",
    otherText: "{{label}} のその他の内容",
    missing: "入力してください",
    save: "回答を保存",
    answered: "回答済み・エージェント未受信",
    noAnswer: "入力なし",
    openStory: "ストーリーを開く",
    conflict:
      "回答は保存されていません。すでにエージェントが受け取ったか、取り下げられています。",
    loadError: "要判断の取得に失敗しました",
  },
} as const;

export const decisionCardEn = {
  decisionCard: {
    title: "Needs your decision",
    awaiting: "Needs decision",
    recommended: " (recommended)",
    required: " (required)",
    other: "Other",
    otherText: "Other text for {{label}}",
    missing: "Please fill this in",
    save: "Save answer",
    answered: "Answered, not yet received by the agent",
    noAnswer: "Nothing entered",
    openStory: "Open story",
    conflict:
      "The answer was not saved. The agent has already received it, or it was withdrawn.",
    loadError: "Failed to load the decisions",
  },
} as const;
