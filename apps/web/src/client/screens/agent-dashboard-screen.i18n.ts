export const agentDashboardScreenJa = {
  agentDashboardScreen: {
    title: "エージェントダッシュボード",
    loading: "読み込み中...",
    loadError: "ダッシュボードの取得に失敗しました",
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
    backToProjects: "プロジェクト",
    noProjects: "参加しているプロジェクトはありません。",
    noActivity: "履歴なし",
    accept: "Accept",
    reject: "Reject",
    decideConflict:
      "表示後にストーリーの状態が変わったため反映していません。一覧を更新しました。",
    acceptStory: "{{project}} #{{number}} {{title}} を Accept",
    rejectStory: "{{project}} #{{number}} {{title}} を Reject",
    pane: {
      label: "ストーリーの詳細",
      openPage: "詳細ページを開く",
      close: "閉じる",
      loading: "ストーリーを読み込み中です...",
      unavailable: "このストーリーは見つからないか、閲覧できません。",
      loadError: "ストーリーの読み込みに失敗しました。",
    },
  },
} as const;

export const agentDashboardScreenEn = {
  agentDashboardScreen: {
    title: "Agent Dashboard",
    loading: "Loading...",
    loadError: "Failed to load the dashboard",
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
    backToProjects: "Projects",
    noProjects: "You are not a member of any project.",
    noActivity: "No history",
    accept: "Accept",
    reject: "Reject",
    decideConflict:
      "The story changed after it was shown, so nothing was applied. The list was reloaded.",
    acceptStory: "Accept {{project}} #{{number}} {{title}}",
    rejectStory: "Reject {{project}} #{{number}} {{title}}",
    pane: {
      label: "Story details",
      openPage: "Open the story page",
      close: "Close",
      loading: "Loading the story...",
      unavailable: "This story was not found, or you cannot view it.",
      loadError: "Failed to load the story.",
    },
  },
} as const;
