export const projectApiKeysScreenJa = {
  projectApiKeysScreen: {
    title: "APIキー管理",
    errors: {
      projectIdMissing: "プロジェクトIDがありません",
      loadFailed: "APIキーの読み込みに失敗しました",
      nameRequired: "キー名は必須です",
      scopeRequired: "権限を1つ以上選んでください",
      issueFailed: "APIキーの発行に失敗しました",
      revokeFailed: "APIキーの失効に失敗しました",
    },
    issued: {
      title: "新しいAPIキーを発行しました",
      description:
        "このキーは再表示できません。必ず今コピーして安全に保管してください。",
    },
    form: {
      title: "新しいキーを発行",
      name: "キー名",
      namePlaceholder: "例: CLI Integration",
      scopes: "権限",
      artifactReadPrompt:
        "「Artifact の書き込み」に読み取りは含まれません。読み取りも付与しますか？",
      addArtifactRead: "読み取りも付与する",
      submit: "発行",
      submitting: "発行中...",
    },
    scopes: {
      storyWrite: {
        name: "ストーリーの書き込み",
        description: "ストーリーの更新・アーカイブ・復元と、ブロッカーの変更",
      },
      storyRead: {
        name: "ストーリーの読み取り",
        description: "APIキーで呼び出せる読み取り操作は、まだありません",
      },
      artifactWrite: {
        name: "Artifact の書き込み",
        description:
          "Artifact のアップロード・更新・アーカイブ・復元（読み取りは含みません）",
      },
      artifactRead: {
        name: "Artifact の読み取り",
        description: "Artifact の一覧・詳細・版の取得とダウンロード",
      },
    },
    list: {
      title: "既存のAPIキー",
      loading: "APIキーを読み込み中...",
      empty: "APIキーはまだありません。",
      scopes: "権限: {{scopes}}",
      scopeSeparator: "、",
      createdAt: "作成日: {{date}}",
      lastUsedAt: "最終利用日: {{date}}",
      neverUsed: "未使用",
      revoke: "失効",
      revoking: "失効中...",
    },
  },
} as const;

export const projectApiKeysScreenEn = {
  projectApiKeysScreen: {
    title: "Manage API keys",
    errors: {
      projectIdMissing: "Project ID is missing",
      loadFailed: "Failed to load API keys",
      nameRequired: "Key name is required",
      scopeRequired: "Select at least one permission",
      issueFailed: "Failed to issue the API key",
      revokeFailed: "Failed to revoke the API key",
    },
    issued: {
      title: "New API key issued",
      description:
        "This key cannot be shown again. Copy it now and store it safely.",
    },
    form: {
      title: "Issue a new key",
      name: "Key name",
      namePlaceholder: "e.g. CLI Integration",
      scopes: "Permissions",
      artifactReadPrompt:
        '"Write artifacts" does not include reading. Also grant read access?',
      addArtifactRead: "Also grant read",
      submit: "Issue",
      submitting: "Issuing...",
    },
    scopes: {
      storyWrite: {
        name: "Write stories",
        description: "Update, archive, and restore stories and change blockers",
      },
      storyRead: {
        name: "Read stories",
        description: "No read operation is available to API keys yet",
      },
      artifactWrite: {
        name: "Write artifacts",
        description:
          "Upload, update, archive, and restore artifacts (no read access)",
      },
      artifactRead: {
        name: "Read artifacts",
        description: "List, view, and download artifacts and their versions",
      },
    },
    list: {
      title: "Existing API keys",
      loading: "Loading API keys...",
      empty: "No API keys yet.",
      scopes: "Permissions: {{scopes}}",
      scopeSeparator: ", ",
      createdAt: "Created: {{date}}",
      lastUsedAt: "Last used: {{date}}",
      neverUsed: "Never",
      revoke: "Revoke",
      revoking: "Revoking...",
    },
  },
} as const;
