# tatsumaki

[English README](README.md)

[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/shwld/tatsumaki/badge)](https://scorecard.dev/viewer/?uri=github.com/shwld/tatsumaki)

tatsumaki is an agile project management tool for small Scrum teams that want a fast, story-centered workflow with point estimation, velocity tracking, and backlog forecasting.

The project is inspired by the workflow strengths of Pivotal Tracker, while being built as self-hostable open source software for modern web, CLI, and automation workflows.

![Story panels screenshot](apps/web/test/ui-screenshot/stories.spec.ts-snapshots/stories-panels.png)

## 特徴

- ユーザーストーリー・タスクの管理（作成・優先順位付け・ステータス移動）
- PivotalTracker式のスプリント管理とベロシティ追跡
- ベロシティに基づく残バックログの完了予測
- CLI提供によりローカル操作と自動化に利用可能
- GitHub Issueとの双方向同期

## Current Status

tatsumaki is pre-1.0 software. It is suitable for evaluation, local development, and early self-hosted use, but deployment and operations still expect familiarity with Cloudflare Workers, D1, KV, R2, and Cloudflare Access.

## Screenshots

| Stories                                                                                                | Velocity                                                                                           |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| ![Story backlog screenshot](apps/web/test/ui-screenshot/stories.spec.ts-snapshots/stories-backlog.png) | ![Velocity screenshot](apps/web/test/ui-screenshot/stories.spec.ts-snapshots/project-velocity.png) |

| Project settings                                                                                                    | API keys                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| ![Project settings screenshot](apps/web/test/ui-screenshot/project-settings.spec.ts-snapshots/project-settings.png) | ![Project API keys screenshot](apps/web/test/ui-screenshot/project-settings.spec.ts-snapshots/project-api-keys.png) |

## 技術スタック

- **API**: Cloudflare Workers + Cloudflare D1
- **CLI**: tatsumakiコマンド
- **デスクトップ**: Electron（viewer shell + CLI refetch IPC）

Desktop 実装手順: [docs/desktop-app.md](docs/desktop-app.md)

## Quick Start

```bash
bash .claude/skills/self-hosting-setup/scripts/safe-local-setup.sh
bun run dev
```

`http://localhost:8787` を開きます。ローカル開発では `apps/web/wrangler.dev.toml` を使い、開発用認証は `dev@localhost.test` です。

ローカル初回起動から Cloudflare self-hosting 準備まで agent に順番に案内させる場合は、リポジトリ内 skill `self-hosting-setup` を使ってください。

## Self-Hosting Outline

1. このリポジトリを clone し、`bun install` で依存をインストールする。
2. 権限を絞った Cloudflare API token を作り、Account ID と Access team domain を確認する。
3. 許可するメールアドレスまたはメールドメインを明示して、下記のセットアップコマンドを実行する。
4. 必要なら Worker dashboard で production custom domain または route を設定する。

## Deployment Configuration

セットアップコマンドは、Worker、D1 database、KV namespace、3個のR2 bucket（story添付、user avatar、artifacts）、Durable Object migration、Cloudflare Access applicationと許可policy、`/artifact-content/*` だけをbypassする2つ目のAccess applicationを作成または再利用し、D1 migration、Worker deploy、Access値と新しく生成した `ARTIFACT_CONTENT_SIGNING_KEY` の設定まで行います。既定はproductionだけです。

```bash
CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_ACCESS_TEAM_DOMAIN=your-team.cloudflareaccess.com bun apps/web/scripts/setup-cloudflare.ts --allow-email you@example.com
```

`--allow-email` の代わり、または追加で `--allow-domain example.com` も指定できます。Cloudflareへ接続せず全操作を確認するには `--dry-run` を付けます。

API tokenには次のAccount権限が必要です。

- D1 Write
- Workers KV Storage Write
- Workers R2 Storage Write
- Workers Scripts Write
- Access: Apps and Policies Write

tokenは環境変数からのみ読み取ります。Account ID、resource ID、Access値、secretをリポジトリへ書き込みません。

### staging環境（任意）

`--with-staging` を付けると、productionと完全分離したstagingを同じ実行で構築します。

```bash
CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_ACCESS_TEAM_DOMAIN=your-team.cloudflareaccess.com bun apps/web/scripts/setup-cloudflare.ts --allow-email you@example.com --with-staging
```

stagingは専用の `tatsumaki-staging` Worker、D1 database、KV namespace、R2 buckets、Durable Object storage、Access application、Access policyを使い、production dataを共有しません。

Artifactのpreviewは `/artifact-content/<token>/...` から配信されます。このpathはAccessのloginを免除され、10分間有効な署名付きtokenだけで認可されます。setupコマンドは実行のたびに `ARTIFACT_CONTENT_SIGNING_KEY` を再生成するため、すでに開いているpreviewは再読み込みが必要です。鍵を手動でrotateするときは、新しい値を展開している間、古い値を `ARTIFACT_CONTENT_SIGNING_KEY_PREVIOUS` に設定します。

Workerをカスタムドメインでも配信している場合は、`--custom-domain <host>`（stagingは `--staging-custom-domain <host>`）を指定します。setupコマンドが `https://<host>/artifact-content/*` のbypassも作成します。カスタムドメイン自体（DNS / route）は事前にWorkerへ割り当てておいてください。手動で設定する場合は、`<host>/artifact-content/*` だけをdestinationに持つAccessのself-hosted applicationを作り、`everyone` を含む `bypass` policyを付けます。確認は無効なtokenへのリクエストで行います。

```bash
curl -i https://<host>/artifact-content/invalid/index.html
curl -i https://<host>/api/projects
```

前者は Access のログインへの 302 ではなく Worker の 404 を返し、後者は引き続き Access のログインへリダイレクトされる必要があります。

### Artifact content を別 site から配信する（公開運用では推奨）

追加の設定をしない場合、previewはアプリ自身のhostからsandbox付きiframeで配信されます。この場合、無限ループするArtifactは、iframeがアプリと同じブラウザprocessで動くため、閲覧したmemberのタブを固めることがあります。これを防ぐには、アプリとは**別のregistrable domain**（アプリのdomainのサブドメインは不可）からcontentを配信します。

```bash
... bun apps/web/scripts/setup-cloudflare.ts --allow-email you@example.com --content-domain content.example.net
```

domainのzoneは同じCloudflare accountにある必要があります。setupコマンドは、そのdomainを同じWorkerへ割り当て、`ARTIFACT_CONTENT_ORIGIN`（`https://<content domain>`）と `ARTIFACT_APP_ORIGIN`（contentをframeできる唯一のorigin、つまりアプリのorigin）を設定し、content domainの `/artifact-content/*` だけにAccess bypassを作ります（Workerを保護するAccess applicationがcapability URLを遮るため）。`ARTIFACT_CONTENT_ORIGIN` を設定すると、content hostは `/artifact-content/*` だけを処理し、アプリのhostはそのpathに404を返します。content domainは他の用途に使わないでください。2つの変数のどちらかが不正だとpreviewは無効になります。手動で設定する場合は、Workerのvariableとして追加します。

公式ホスト版（`ENTITLEMENT_MODE=control-plane`）では、両方を設定するまでpreviewは無効のままです。

既存環境でproductionへ触れずにstagingの作成・修復・再deployだけを行う場合は、`--staging-only` を使います。production resourceの検索、migration、deploy、変更は行いません。

```bash
CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_ACCESS_TEAM_DOMAIN=your-team.cloudflareaccess.com bun apps/web/scripts/setup-cloudflare.ts --allow-email you@example.com --staging-only
```

`--with-staging` と `--staging-only` は同時指定できません。最初に `--dry-run` も付け、`[staging]` planだけが表示されることを確認してください。

ホスト運営者は、staging Workerだけをprivate WorkerEntrypoint RPC serviceへ任意で接続できます。`--staging-only` または `--with-staging` と一緒に `--staging-control-plane-service <worker-name>` を指定してください。production-only setupでは拒否され、この指定を省略するself-hosted環境は従来どおりlocal unlimited entitlementを使います。

コマンドは再実行可能です。同名resourceを検索して再利用するため、network errorや権限修正後は同じコマンドを再度実行してください。同名resourceは重複作成されません。別のインストールが既定名を使用済みなら `--name-prefix` を指定できます。

`apps/web/wrangler.toml` は後続の手動deploy用の公開reference設定として残り、account固有IDやsecretを含みません。既存の `bun run deploy:web` はproduction D1 migrationを適用してから公開し、dashboard管理のvariablesを保持します。

公式ホスト環境の継続deployでは、秘密値ではないbuild環境変数 `CONTROL_PLANE_SERVICE`、`CLOUDFLARE_D1_DATABASE_ID`、`CLOUDFLARE_OAUTH_KV_NAMESPACE_ID` を設定します。`deploy:worker` と `deploy:upload` はhosted resource ID、`CONTROL_PLANE` Service Binding、`ENTITLEMENT_MODE=control-plane` を含む一時configを生成します。account固有IDはGitに残さず、hosted変数を未指定の既存self-hosted configは変更しません。事前確認とCloudflare Builds設定は[詳細手順](.claude/skills/self-hosting-setup/references/cloudflare-self-hosting.md#hosted-continuous-deployment)を参照してください。

References:

- [Cloudflare Access applications API](https://developers.cloudflare.com/api/resources/zero_trust/subresources/access/subresources/applications/methods/create/)
- [Cloudflare D1 database API](https://developers.cloudflare.com/api/resources/d1/subresources/database/methods/create/)
- [Cloudflare KV namespaces API](https://developers.cloudflare.com/api/resources/kv/subresources/namespaces/methods/create/)
- [Cloudflare R2 buckets API](https://developers.cloudflare.com/api/resources/r2/subresources/buckets/methods/create/)
- [Cloudflare Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)

## Artifacts

Artifact は、build 済みの静的サイト（HTML、CSS、JavaScript、画像、font）を project 単位で保存し、project member が tatsumaki 上で開けるようにするものです。公開は CLI だけで行い、Web は一覧と読み取り専用の preview を提供します。

build directory に `tatsumaki-artifact.json` を置きます。

```json
{ "schemaVersion": 1, "entrypoint": "index.html", "exclude": ["**/*.map"] }
```

```bash
tm artifact create --project <project> --title "Release report" --path ./dist
tm artifact update <artifact-id> --project <project> --path ./dist --base-version 1
tm artifact download <artifact-id> --project <project> --version 1 --out ./restored
```

- `--project` は省略できます。`TATSUMAKI_PROJECT_ID`、次に最も近い `tatsumaki.toml` の `project_id` の順に解決します（`apps/cli/README.md` 参照）。
- 更新のたびに不変の version ができ、固定 URL（`/projects/<project>/artifacts/<id>/versions/<n>`）と latest URL で開けます。同一内容の再送は no-op で、title 変更と archive は version を増やしません。
- 更新には `--base-version` が必要です。より新しい version があるときは上書きせず conflict で失敗します。force option と rollback command はありません（古い version を download して、そこから update します）。
- 機密性のある file（`.git`、`.env*`、鍵、証明書、credential 系）、symlink、安全でない path があると、CLI は一部をスキップせず全体を拒否します。上限は合計 50 MiB、1 file 25 MiB、1,000 files です。
- ページは信頼されないコンテンツとして、外部 network（`connect-src none`）、cookie、storage、popup、download を隔離します。クリップボードの挙動はブラウザごとに異なります。Playwright の Firefox と WebKit ではページ内を click した後に `writeText()` で書き込めましたが、実物の Safari では確認していません。閲覧者がブラウザ標準の貼り付け確認に応じる場合、クリップボードの読み取りも可能なことがあります。このテストでは読み取りを確認していません。version は署名付き token の path 配下で配信されるため、asset は相対 path、routing は hash routing（`#/route`）にしてください。外部 CDN、リモート画像、Web font は読み込まれません。
- owner と member は公開でき、viewer は閲覧と download ができます。project API key は `artifact:read` と `artifact:write` の scope を使います。
- preview には `Sec-Fetch-Dest` を送るブラウザが必要です。16.4 より古い Safari では描画できません。sandbox は Chromium、Firefox、WebKit で test しています。Safari では content を別 site にしても、Artifact の無限ループが閲覧者のタブを固めることがあります。

## ターゲット

アジャイル開発を行うスクラムチーム

---

## 開発環境セットアップ

### 初回セットアップ

```bash
# 1. 依存インストール（lefthook の Git hook 登録も自動実行される）
bun install

# 2. lefthook が有効か確認
bunx lefthook run pre-commit  # 正常終了すれば OK
```

> **Note**: `bun install` ではルート `postinstall` により `.agents/skills/*` → `.claude/skills/*` の symlink が同期されます。手動のときは `bun run agent-skills:sync`。また lefthook の `postinstall` で Git hook が登録され、手動の `bunx lefthook install` は不要です。

### 品質チェックの全体像

このリポジトリでは **lefthook** (Git hook) で品質ゲートを構成しています。

| タイミング      | フック         | 実行内容                                                                                                        |
| --------------- | -------------- | --------------------------------------------------------------------------------------------------------------- |
| `git commit` 時 | **pre-commit** | config-guard（設定ファイル保護 / 機密ファイル / 破壊的操作）+ 条件付き `lint:custom` + コードの自動フォーマット |
| `git push` 時   | **pre-push**   | config-guard（push差分の安全性検査）+ lint → openapi-check → test → typecheck（順次実行・fail-fast）            |

### 日常の開発ワークフロー

1. **コード編集** — 通常通りファイルを編集する
2. **コミット** — `git commit` で pre-commit フックが自動実行される
   - 品質ゲート設定ファイル（`lefthook.yml`, `biome.json` 等）への変更がブロックされる
   - 機密ファイル（`.env`, secrets/credential系, 鍵ファイル等）への変更がブロックされる
   - 破壊的操作（危険な削除やデータ破壊コマンド/SQL）を含む差分がブロックされる
   - `apps/web/src/domain/**/*.ts(x)` が staged にある場合のみ `lint:custom` が実行される
   - staged ファイルが biome で自動フォーマットされる
3. **プッシュ** — `git push` で pre-push フックが自動実行される
   - push対象差分に対して config-guard が再検査される（pre-commit バイパス対策）
   - `bun run lint` → `bun run openapi:check` → `bun run test` → `bun run typecheck` が順次実行される
   - すべて通過しないとプッシュできない

### 品質チェック失敗時の対処

#### pre-commit が失敗した場合

```bash
# フォーマットエラーの場合: 自動修正されたファイルを再 stage
git add -u
git commit

# config-guard によるブロックの場合:
# → 正当な変更であれば例外手順に従う（docs/config-guard.md 参照）
```

#### pre-push が失敗した場合

```bash
# 1. どのチェックが失敗したか確認（エラーメッセージに表示される）

# 2. 個別に再実行して原因を特定
bun run typecheck    # 型チェック
bun run lint         # 静的解析
bun run openapi:check  # OpenAPIドリフト検出
bun run test         # テスト

# 3. 原因ファイルを修正し、コミットしてから再度 push
git add <修正ファイル>
git commit -m "fix: ..."
git push
```

#### フックでブロックされた場合

`git commit` / `git push` に `--no-verify` は付けないでください。config-guard が正当な設定変更をブロックした場合は、[docs/config-guard.md](docs/config-guard.md) の例外手順に従ってください。

### 手動での品質チェック実行

```bash
bun run typecheck           # 型チェック (tsc)
bun run lint                # 静的解析 (oxlint + project custom lint)
bun run lint:custom         # project custom lint のみ
bun run test                # テスト (vitest)
bun run format              # 全ファイルフォーマット (biome)
bun run format:staged       # staged ファイルのみフォーマット
```

### ローカルUI検証用データ投入

スクロール確認などでデータ量が必要なときは、以下でローカルD1にダミーデータを投入できます。

```bash
# デフォルト: 20 project x 各40 story
bun run seed:scroll

# 件数指定: 3 project x 各300 story
bun run seed:scroll 3 300
```

再実行時は `seed-scroll-*` プレフィックスの既存シードデータを置き換えます。

カスタムリンター戦略と運用手順は [docs/agent-custom-linter-strategy.md](docs/agent-custom-linter-strategy.md) を参照。

## Web E2E戦略

Web E2E の標準は **accessibility-tree（role/name）優先 + スクリーンショット検証は補助** です。方針と運用分離（エージェントでテスト生成、CIで決定論的実行）の詳細は [Web E2E戦略ガイド](docs/web-e2e-strategy.md) を参照してください。

### UIスクリーンショット差分ワークフロー

PRごとに `.github/workflows/ci.yml` の `ui-screenshot-diff` ジョブが実行され、主要画面のスクリーンショットをベースライン画像と比較します。差分がある場合はジョブが失敗し、`ui-screenshot-diff` artifact に比較結果（actual / expected / diff）が出力されます。

CI はスクリーンショットベースラインを自動更新しません。画像の生成・比較環境は Linux CI のみとし、ローカル実行や macOS 用ベースラインは運用対象外です。意図した UI 変更では、CI artifact の actual 画像を確認して Linux ベースラインを更新し、CI を再実行します。

失敗時の標準手順は [UIスクリーンショットテスト運用ガイド](docs/ui-screenshot-test-guide.md) を参照してください。

### スクリーンショット取得ルール

- UIスクリーンショットは **full page screenshot** を標準とする。
- Playwrightでは `expect(page).toHaveScreenshot(...)` を使い、`apps/web/playwright.config.ts` の `expect.toHaveScreenshot.fullPage: true` を維持する。
- 新しいUIスクリーンショットテストを追加する際は、この設定に従って全画面で比較する。
- スクリーンショット差分エラーを「テスト削除・skip」で解消してはいけない。必ず原因を切り分けて修正する。

### ベースライン更新手順

UI変更を意図している場合は、`ui-screenshot-diff` の CI artifact にある actual 画像を確認してベースラインへ反映し、コミット後に CI の再実行で検証します。

## Sustainability

tatsumaki is developed as open source software. The project is intended to remain self-hostable, while future hosted SaaS offerings may provide managed hosting, operations, backups, updates, and team-oriented convenience features.

If you find tatsumaki useful, you can support ongoing development through GitHub Sponsors.

## Security

Please do not report security vulnerabilities through public GitHub issues. See [SECURITY.md](SECURITY.md) for the private vulnerability reporting process.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) before opening an issue or pull request.

## License

tatsumaki is licensed under the [Apache License 2.0](LICENSE).
