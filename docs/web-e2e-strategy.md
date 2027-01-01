# Web E2E戦略ガイド（accessibility-tree優先）

このガイドは Web E2E の標準方針を定義する。基本方針は **構造化テキスト優先（アクセシビリティツリー）** とし、スクリーンショット検証は補助的に扱う。

## 方針

- 画面操作・検証は `getByRole` / `getByLabel` / `getByText` などアクセシビリティツリー由来の locator を優先する
- `page.locator(".class")` や DOM 構造依存の selector は、role/name で表現できない場合を除いて使わない
- 期待値は意味のある UI 状態（見出し、フォーム送信結果、遷移、エラー表示）を検証する

## 標準パターン（role/name ベース）

1. 事前条件を API モックで固定する（データ、日時、順序）
2. `page.goto()` 後、`getByRole` / `getByLabel` で操作する
3. 完了条件は `toHaveURL`、`toBeVisible`、`toHaveText` で確認する
4. テスト名でユーザー行動を表現する（例: `project create flow`）

実装例は `apps/web/test/ui-screenshot/projects.a11y-flow.spec.ts` を参照。

## スクリーンショット検証を使う条件

スクリーンショットは次のケースで使う。

- 視覚回帰: 主要画面の見た目崩れ・余白・色・タイポグラフィの退行検知
- canvas / chart: role/name だけでは意味差分を表現しづらい描画
- 複合レイアウト: レスポンシブ切り替えや複数領域のレイアウト整合性

運用手順は `docs/ui-screenshot-test-guide.md` を参照。

## スクリーンショット検証の非推奨条件

次の用途ではスクリーンショットを主手段にしない。

- フォーム送信成功・失敗、権限エラー、遷移などの振る舞い検証
- ボタン活性/非活性や文言変化など、role/name/assertion で決定論的に検証できる状態
- 一時的なロード状態に依存する flaky な確認

これらは accessibility-tree ベースの assertion へ置き換える。

## エージェント生成と CI 実行の分離

### 役割

- エージェント（開発時）
  - 仕様から role/name ベースのシナリオを生成・更新する
  - CI の失敗 artifact を確認し、原因を修正する
  - 意図した UI 変更の場合のみ Linux のスクリーンショットベースラインを更新する
- CI（検証時）
  - Linux で既存テストを決定論的設定で実行する
  - 成否判定のみを担当し、テスト生成や仕様判断は行わない

### 手順

1. エージェントがテストコードを更新する
2. Linux CI の `ui-screenshot-diff` を実行し、失敗時は artifact の actual / expected / diff を確認する
3. 意図した UI 変更なら CI artifact の actual 画像を確認して Linux ベースラインへ反映し、CI を再実行する。ローカルでの画像生成・比較は運用対象外とする
4. 失敗時はテストを緩和せず、モック・待機条件・UI実装の根本原因を修正する

## 参考情報源

- Harness Engineering Best Practices 2026
  - https://nyosegawa.com/posts/harness-engineering-best-practices-2026/

## Artifact sandbox の実 browser テスト

`apps/web/test/artifact-sandbox/` は、実際の Worker（`wrangler dev`）と実 Chromium / Firefox / WebKit で Artifact の隔離を検証する。スクリーンショットのスイート（Vite preview + API モック）では、サーバーが実際に返す CSP / Fetch Metadata / CORS が見えないため、別の Playwright 設定（`playwright.artifact-sandbox.config.ts`）と CI job（`artifact-sandbox`）に分けている。

- 隔離の各項目は、同じプローブを隔離なしでも実行する「正の対照」を持ち、拒否は例外ではなく CSP 違反イベントやネットワーク未到達で確認する
- `Sec-Fetch-*` と、Playwright の route を通らない request は、Worker の前段の記録用 proxy（`support/recording-proxy.ts`）で観測する
- ブラウザごとに期待値が違う項目は `support/browser.ts` にまとめる
- 結果と判断は ADR-0010 の Amendment（story #314、#321）に記録する

## ローカルで通しで実行する E2E（`e2e` ライブラリ）

`apps/e2e/` は [`e2e`](https://e2e.com) ライブラリで書いた、実際の Worker（`wrangler dev`、ローカル D1）、ブラウザ、実際の `tm` を通しで動かすテスト。CI と git hook では実行しないので、登録、`tm` の認証、`/programmatic-api/v1` の権限判定を変えたときに手元で実行する。locator だけで書き、モデルと API キーは使わない。

- `tests/registration.e2e.ts`: 新規ユーザーの登録から、プロジェクト作成、ストーリー追加、API キー発行、`tm` での参照と更新、Web での確認まで
- `tests/tm-api-key.e2e.ts`: API キーの権限、対象プロジェクト、期限切れ、失効

前提は Rust toolchain、`openssl`、Node.js 22.22.3 以上、`apps/web` の依存。Chromium は初回の実行時に取得する。リポジトリのルートで次を実行すると、`tm` のビルドからテストまで行う。

```bash
bash scripts/test-e2e.sh
```

- D1 は毎回 `apps/web/test-results/e2e-state` に作り直す。本番と preview には接続しない
- Worker の OAuth 経路は HTTPS が必要なので、ブラウザと `tm` は `apps/e2e/start-server.ts` の HTTP 中継に接続する
- ログインは開発用の入口 `POST /api/identity/dev-login` でセッションを作り、その cookie をブラウザに入れる。この入口は `DEV_LOGIN=true` の設定(`wrangler.dev.toml`)だけで有効で、公式ホスト版では使えない
- `tm` は一時ディレクトリを `HOME` にして実行するので、手元の設定やログイン情報を読み書きしない
- `tm` は拒否の理由にかかわらず `Not logged in` と表示するため、拒否の理由（401 / 403）はサーバーの応答で確認する
- 対象外: Turnstile、control plane の有料プロジェクト作成、招待
