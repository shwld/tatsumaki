export const projectCreateScreenJa = {
  projectCreateScreen: {
    validation: {
      nameRequired: "プロジェクト名は必須です",
    },
    requestError: "プロジェクトの作成に失敗しました",
    acquisitionCancelled:
      "手続きはキャンセルされました。プロジェクトはまだ作成されていません。",
    permission: {
      nextAction: "プロジェクトOwnerに招待を依頼してください。",
      retryHint: "入力中のプロジェクト名を保持したまま再試行できます。",
      retry: "入力内容を保持して再試行",
    },
    trial: {
      description:
        "このプロジェクトは{{days}}日間無料で試せます。カードの登録が必要で、解約しなければ無料期間の終了後に自動で課金されます。金額と解約方法は次の画面で確認できます。",
      submit: "{{days}}日間無料で始める",
      unavailable:
        "無料期間は利用できませんでした。このまま作成すると、申込と同時に課金が始まります。",
      checkFailed: "無料期間の対象かを確認できないため、まだ作成できません。",
    },
    title: "プロジェクトを作成",
    projects: "プロジェクト",
    description:
      "スプリント計画を始めるために、プロジェクト名を入力してください。",
  },
} as const;

export const projectCreateScreenEn = {
  projectCreateScreen: {
    validation: {
      nameRequired: "Project name is required",
    },
    requestError: "Failed to create project",
    acquisitionCancelled:
      "The action was cancelled. No project has been created yet.",
    permission: {
      nextAction: "Ask a project owner to invite you.",
      retryHint: "You can retry while keeping the project name you entered.",
      retry: "Retry with current input",
    },
    trial: {
      description:
        "You can try this project free for {{days}} days. A card is required, and it is charged automatically after the free period unless you cancel. The next screen shows the price and how to cancel.",
      submit: "Start {{days}}-day free trial",
      unavailable:
        "The free trial is not available. If you continue, you will be charged as soon as you subscribe.",
      checkFailed:
        "We could not check whether the free trial applies, so the project cannot be created yet.",
    },
    title: "Create project",
    projects: "Projects",
    description: "Enter a project name to start planning your sprint.",
  },
} as const;
