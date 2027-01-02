# Knowledge Index

エージェントが参照する主要ドキュメントの索引。作業に入る直前に必要なものだけ読む。

## Index

- `AGENTS.md` | [link](../AGENTS.md) | 責務: Codex 向け入口ポインタ | Load when: Codex で作業を開始するとき | 更新責任: リポジトリメンテナ
- `CLAUDE.md` | [link](../CLAUDE.md) | 責務: Claude Code 向け入口ポインタ | Load when: Claude Code で作業を開始するとき | 更新責任: リポジトリメンテナ
- `docs/guidelines/repository-rules.md` | [link](guidelines/repository-rules.md) | 責務: リポジトリ横断ルール | Load when: 命名・共通原則・PR 粒度を確認するとき | 更新責任: リポジトリメンテナ
- `docs/guidelines/implementation-decision-policy.md` | [link](guidelines/implementation-decision-policy.md) | 責務: 実装判断ポリシー | Load when: 短期/長期の方針を決めるとき | 更新責任: リポジトリメンテナ
- `docs/guidelines/documentation-management.md` | [link](guidelines/documentation-management.md) | 責務: ドキュメント管理ルール | Load when: docs や入口ポインタを整理するとき | 更新責任: リポジトリメンテナ
- `docs/guidelines/i18n-translation-rules.md` | [link](guidelines/i18n-translation-rules.md) | 責務: i18n キー命名と翻訳分割ルール | Load when: 翻訳キーや locale ファイルを変更するとき | 更新責任: Web フロントエンド実装者
- `docs/guidelines/web-ui-style.md` | [link](guidelines/web-ui-style.md) | 責務: Web UI の画面づくりの方針と、配色・操作状態・寸法・文字の基準 | Load when: Web の画面、操作、共通部品の見た目を変更するとき | 更新責任: Web フロントエンド実装者 | 最終更新日: 2026-12-29
- `docs/guidelines/project-page-layout.md` | [link](guidelines/project-page-layout.md) | 責務: projects 配下の共通ページレイアウト基準 | Load when: projects 配下の画面の枠・見出し・幅を変更するとき | 更新責任: Web フロントエンド実装者
- `docs/workflow/story-rules.md` | [link](workflow/story-rules.md) | 責務: story 運用規約 | Load when: story と PR を更新するとき | 更新責任: 開発フロー管理者
- `docs/workflow/cli-release-operations.md` | [link](workflow/cli-release-operations.md) | 責務: CLI リリース実行手順 | Load when: CLI をリリースするとき | 更新責任: CLI 運用担当
- `docs/workflow/public-repository-settings-checklist.md` | [link](workflow/public-repository-settings-checklist.md) | 責務: OSS 公開 repository の GitHub 側設定 checklist | Load when: 公開用 repository の設定を確認するとき | 更新責任: リポジトリメンテナ
- `docs/agent-integrations.md` | [link](agent-integrations.md) | 責務: tatsumaki の Codex / Claude Code / Cursor 向け agent integration 配布手順 | Load when: agent 向け plugin や skill の配布を変更するとき | 更新責任: Agent integration メンテナ
- `docs/adr-guide.md` | [link](adr-guide.md) | 責務: ADR 運用ガイド | Load when: アーキテクチャ意思決定を記録するとき | 更新責任: Architecture オーナー
- `docs/adr/adr-0018-hosted-project-trial.md` | [link](adr/adr-0018-hosted-project-trial.md) | 責務: 公式ホスト版の無料試用条件 | Load when: 試用・継続条件を変更するとき | 更新責任: Architecture オーナー | 最終更新日: 2026-12-13
- `docs/adr/adr-0019-regional-pricing.md` | [link](adr/adr-0019-regional-pricing.md) | 責務: 公式ホスト版の地域別料金 | Load when: 料金・通貨・税の扱いを変更するとき | 更新責任: Architecture オーナー | 最終更新日: 2026-12-19
- `docs/adr/adr-0020-retire-legacy-host.md` | [link](adr/adr-0020-retire-legacy-host.md) | 責務: 旧ホストの廃止 | Load when: 公式ホスト版のドメインや旧ホストの互換処理を変更するとき | 更新責任: Architecture オーナー | 最終更新日: 2026-12-24
- `docs/adr/adr-0022-agent-dashboard-and-decisions.md` | [link](adr/adr-0022-agent-dashboard-and-decisions.md) | 責務: エージェント向けダッシュボード、要判断、accept を人だけに限る設定の判断 | Load when: `/agent-dashboard`・要判断・accept の制限を変更するとき | 更新責任: Architecture オーナー | 最終更新日: 2026-12-27
- `docs/adr/adr-0023-self-hosted-authentication.md` | [link](adr/adr-0023-self-hosted-authentication.md) | 責務: Cloudflare Access に代わる自前の認証の方針 | Load when: ログイン、セッション、利用者の識別、認証メールの送信を変更するとき | 更新責任: Architecture オーナー | 最終更新日: 2027-01-01
- `docs/config-guard.md` | [link](config-guard.md) | 責務: config-guard の目的と例外手順 | Load when: hook や保護対象ファイルを変更するとき | 更新責任: リポジトリメンテナ
- `docs/completion-gate.md` | [link](completion-gate.md) | 責務: pre-push 完了ゲート | Load when: push 前チェックを変更するとき | 更新責任: リポジトリメンテナ
- `docs/agent-custom-linter-strategy.md` | [link](agent-custom-linter-strategy.md) | 責務: project custom lint の運用 | Load when: custom lint ルールを変更するとき | 更新責任: Web ドメイン実装者
- `docs/mcp-story-label-tools.md` | [link](mcp-story-label-tools.md) | 責務: MCP のストーリー・ラベルツールと `tm` の対応 | Load when: MCP ツールや対応する CLI コマンドを変更するとき | 更新責任: Web ドメイン実装者 | 最終更新日: 2026-12-13
- `docs/mcp-story-map-tools.md` | [link](mcp-story-map-tools.md) | 責務: MCP のストーリーマップツールと `tm story-map` の対応 | Load when: ストーリーマップの MCP ツールや対応する CLI コマンドを変更するとき | 更新責任: Web ドメイン実装者 | 最終更新日: 2026-12-13
- `docs/mcp-artifact-tools.md` | [link](mcp-artifact-tools.md) | 責務: MCP の Artifact ツールと `tm artifact` の対応 | Load when: Artifact の MCP ツールや対応する CLI コマンドを変更するとき | 更新責任: Web ドメイン実装者 | 最終更新日: 2026-12-13
- `docs/mcp-local-operations.md` | [link](mcp-local-operations.md) | 責務: `tm` の認証・設定・更新・デスクトップ連携・ファイル操作に対する MCP 利用者の方法と制約 | Load when: MCP の認証、`tm` のローカル操作、MCP で代替できない操作を変更するとき | 更新責任: Web ドメイン実装者 | 最終更新日: 2026-12-13
- `docs/desktop-app.md` | [link](desktop-app.md) | 責務: Desktop アプリの実行/設計方針 | Load when: desktop 実装・運用を変更するとき | 更新責任: Desktop 機能の実装者
- `docs/local-cloudflare-access-setup.md` | [link](local-cloudflare-access-setup.md) | 責務: ローカル Cloudflare Access 設定 | Load when: Access 連携や tunnel を扱うとき | 更新責任: Web 運用担当
- `docs/hosted-access-rollout.md` | [link](hosted-access-rollout.md) | 責務: 公式ホスト版の Access 自由登録構成・バイパス確認・ロールバック | Load when: 本番の Access ポリシーや Turnstile 設定を変更するとき | 更新責任: Web 運用担当
- `docs/login-migration.md` | [link](login-migration.md) | 責務: Cloudflare Access から自前のログインへの移行手順(結び付け・状況確認・切り替え・戻し方) | Load when: 利用者をログインに結び付ける、または Access の受け付けを切るとき | 更新責任: Web 運用担当 | 最終更新日: 2027-01-01
- `docs/project-recovery-runbook.md` | [link](project-recovery-runbook.md) | 責務: 公式ホスト版の未完了の作成・削除要求の調査手順 | Load when: 作成の復旧や削除の再試行を扱うとき | 更新責任: Web 運用担当
- `docs/project-write-gate.md` | [link](project-write-gate.md) | 責務: 利用不可のプロジェクトの書き込み拒否の有効化手順・適用経路・利用者の操作の経路 | Load when: 書き込み経路を追加する、または利用制限や操作の経路を調べるとき | 更新責任: Web 運用担当
- `docs/pivotal-tracker-ui-specification.ja.md` | [link](pivotal-tracker-ui-specification.ja.md) | 責務: PivotalTracker 準拠 UI 仕様 | Load when: story UI/UX を変更するとき | 更新責任: Product/UI オーナー
- `docs/stored-object-cleanup.md` | [link](stored-object-cleanup.md) | 責務: 削除後の R2 オブジェクト回収・保存期間・運用上の注意 | Load when: R2 に保存するデータや削除経路を変更するとき、保存期間を文書に書くとき | 更新責任: Web 運用担当 | 最終更新日: 2026-11-26
- `docs/story-delete-and-timeline-entries.md` | [link](story-delete-and-timeline-entries.md) | 責務: story 削除時の timeline 挙動 | Load when: story 削除や timeline を変更するとき | 更新責任: Web ドメイン実装者
- `docs/epic-label-connection-preview.md` | [link](epic-label-connection-preview.md) | 責務: 既存 Epic を同名 Label に接続する migration の適用前 preview と合意手順 | Load when: migration 0061 をデプロイ済み DB に適用するとき | 更新責任: Web 運用担当 | 最終更新日: 2026-11-08
- `docs/label-id-api-migration.md` | [link](label-id-api-migration.md) | 責務: story の Label 所属を ID 参照だけにした変更の破壊的変更(release note)・保存済みフィルター変換結果の確認・デプロイ順 | Load when: story #381 の migration 0062/0063 をデプロイするとき、Label を名前で指定する client を移行するとき | 更新責任: Web 運用担当 | 最終更新日: 2026-11-08
- `docs/web-push.md` | [link](web-push.md) | 責務: 要判断の Web Push の鍵の作り方・入れ方・運用 | Load when: VAPID の鍵を設定する、通知が届かない原因を調べる、Web Push を変更するとき | 更新責任: Web 運用担当 | 最終更新日: 2027-01-02
- `docs/web-e2e-strategy.md` | [link](web-e2e-strategy.md) | 責務: Web E2E 戦略 | Load when: E2E 方針や Playwright tests を変更するとき、登録から tm の利用までを `apps/e2e` で再現確認するとき | 更新責任: Web QA 担当
- `docs/ui-screenshot-test-guide.md` | [link](ui-screenshot-test-guide.md) | 責務: Linux CI を基準とする UI screenshot test 運用 | Load when: screenshot test や baseline を変更するとき | 更新責任: Web QA 担当
- `docs/investigations/pr-34-oauth-provider-upgrade.md` | [link](investigations/pr-34-oauth-provider-upgrade.md) | 責務: PR #34 OAuth provider 更新の原因・仮説・解決方針 | Load when: OAuth resource metadata または provider 依存を変更するとき | 更新責任: Web 認証実装者
- `docs/investigations/pr-44-vitest-compatibility.md` | [link](investigations/pr-44-vitest-compatibility.md) | 責務: PR #44 の Vitest 互換性調査と更新制約 | Load when: Vitest の major を更新するとき | 更新責任: Web QA 担当 | 最終更新日: 2026-09-13
- `docs/investigations/pr-164-playwright-ubuntu26.md` | [link](investigations/pr-164-playwright-ubuntu26.md) | 責務: PR #164 の Playwright と Ubuntu 26.04 の互換性調査 | Load when: Playwright または CI runner を更新するとき | 更新責任: Web QA 担当 | 最終更新日: 2026-11-10
