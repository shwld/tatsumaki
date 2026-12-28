export const agentDashboardScreenJa = {
  agentDashboardScreen: {
    title: "エージェントダッシュボード",
    loading: "読み込み中...",
    loadError: "ダッシュボードの取得に失敗しました",
    summary: "accept 待ち {{delivered}} 件・進行中 {{inProgress}} 件",
    filters: {
      project: "プロジェクト",
      agent: "エージェント",
      status: "状態",
      all: "すべて",
      mine: "自分が担当のみ",
    },
    sections: {
      delivered: "accept 待ち（Delivered）",
      inProgress: "進行中",
      projects: "プロジェクト",
    },
    empty: "該当するストーリーはありません。",
    noProjects: "参加しているプロジェクトはありません。",
    noActivity: "履歴なし",
    accept: "Accept",
    reject: "Reject",
    decideConflict:
      "表示後にストーリーの状態が変わったため反映していません。一覧を更新しました。",
    acceptStory: "#{{number}} {{title}} を Accept",
    rejectStory: "#{{number}} {{title}} を Reject",
  },
} as const;

export const agentDashboardScreenEn = {
  agentDashboardScreen: {
    title: "Agent Dashboard",
    loading: "Loading...",
    loadError: "Failed to load the dashboard",
    summary: "{{delivered}} waiting for acceptance, {{inProgress}} in progress",
    filters: {
      project: "Project",
      agent: "Agent",
      status: "Status",
      all: "All",
      mine: "Assigned to me",
    },
    sections: {
      delivered: "Waiting for acceptance (Delivered)",
      inProgress: "In progress",
      projects: "Projects",
    },
    empty: "No stories match.",
    noProjects: "You are not a member of any project.",
    noActivity: "No history",
    accept: "Accept",
    reject: "Reject",
    decideConflict:
      "The story changed after it was shown, so nothing was applied. The list was reloaded.",
    acceptStory: "Accept #{{number}} {{title}}",
    rejectStory: "Reject #{{number}} {{title}}",
  },
} as const;
