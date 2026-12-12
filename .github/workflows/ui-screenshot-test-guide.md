# UIスクリーンショットテスト運用ガイド

このガイドは、`apps/web/test/ui-screenshot/` 配下のスクリーンショットテストの失敗を対症療法ではなく根本原因で解消するための標準手順です。
Web E2E 全体の標準方針（accessibility-tree 優先）は `docs/web-e2e-strategy.md` を参照してください。

## 原則

- テストの削除・`skip`・しきい値の安易な緩和で失敗を隠さない。
- 差分が「意図した変更」か「意図しない変更」かを先に判定する。
- 意図した変更ならベースライン更新、意図しない変更ならコード修正を行う。

## 0. 実行環境

スクリーンショットの生成・比較は Linux CI の `ui-screenshot-diff` ジョブのみで行う（比較に失敗したときは、同じジョブがベースラインの作り直しまで行う）。ローカルでの `bun run test:ui` / `bun run test:ui:update` は運用手順に含めない。

## 1. 差分の確認

失敗時は以下を確認する。

- CI: `ui-screenshot-diff` artifact（`test-results/` と `playwright-report/`）
- CI: `ui-screenshot-update` artifact（同じジョブが作り直したベースライン。`before/` が今の画像、`after/` が作り直した画像）

判定基準:

- 仕様どおりのUI変更が写っている -> 意図した変更
- レイアウト崩れ・予期しない文言差分・読み込み途中状態 -> 意図しない変更

## 2-A. 意図した変更の場合（ベースライン更新）

`ui-screenshot-diff` が失敗すると、同じジョブが Linux でベースラインを作り直し、artifact `ui-screenshot-update` に残す。意図した変更なら、手動ワークフロー `UI screenshot baseline update`（`.github/workflows/ui-screenshot-update.yml`）でそれを PR ブランチへ commit する。画像を手元で作らない。

手順:

1. 失敗した CI の artifact `ui-screenshot-update` の `before/` と `after/` を見比べ、変わった画像が意図した変更だけであることを目で確認する（「1. 差分の確認」）
2. GitHub の Actions タブで `UI screenshot baseline update` を開き、**Run workflow** を押す。`Use workflow from` は既定ブランチ（`main`）のまま、`branch` に PR のブランチ名を入れて実行する
3. ワークフローが PR の最新コミットの CI から `ui-screenshot-update` を取り出し、変わった `*-snapshots/*.png` だけを PR ブランチに 1 コミットで積む。コミットは GitHub Actions のボット名義で、署名済み（Verified）になる
4. 続けて `ci.yml` が自動で起動される（`GITHUB_TOKEN` の commit では CI が自動で走らないため、ワークフローが明示的に起動する）。PR にも実行結果のコメントが付く
5. `ui-screenshot-diff` が通ることを確認し、PR 説明に「なぜ画像更新が必要か」を書く

ワークフローの制約:

- 対象は、このリポジトリ内の開いている PR の head ブランチだけ。既定ブランチやフォークのブランチは拒否する
- 使うのは PR の最新コミットで `ui-screenshot-diff` が失敗した CI の画像だけ。CI が終わる前や、その後に push した場合は、新しいコミットの CI が失敗するのを待ってから実行する
- commit するのは `apps/web/test/ui-screenshot/<screen>.spec.ts-snapshots/*.png` の追加・更新だけ
- 実行中に PR ブランチへ別の push があった場合は上書きせずに失敗する。最新の状態でもう一度実行する
- 同じブランチへの実行は同時に 1 つまで（後から起動したものは待つ）
- ワークフローの定義は既定ブランチのものが使われる。既定ブランチにマージされる前は Actions タブに出ない
- このワークフローは PR ブランチのコードを checkout も実行もしない。既定ブランチの権限とキャッシュの範囲で PR のコードを動かさないため、画像の作り直しは PR 自身の CI で行う

ワークフローが使えないときは、CI artifact の actual 画像を目視確認して該当する Linux ベースラインへ反映し、再実行した CI で検証する。

## 2-B. 意図しない変更の場合（根本原因修正）

ベースラインは更新せず、まず原因を修正する。

代表的な確認項目:

- テストデータが固定されているか（APIレスポンスのモック、日時、ID）
- 非決定要素が排除されているか（アニメーション、タイムゾーン、ロケール）
- 画面描画前に十分待てているか（見出し・主要要素の表示確認）
- 変更がスクリーンショット対象外の画面にも影響していないか

修正後に CI の `ui-screenshot-diff` を再実行する。通過後に必要なコードのみコミットする。

## 3. PR 完了前チェック

以下をすべて満たすこと:

- CIの `ui-screenshot-diff` が成功
- 画像更新がある場合、変更意図をPRに記載
- テスト削除や`skip`で回避していない

## ファイル配置ルールと命名規則

テストファイルは `apps/web/test/ui-screenshot/` に配置し、screen の種別（ドメイン領域）ごとに分割する。

```
test/ui-screenshot/
  helpers.ts              # 共通モックデータ・ユーティリティ
  login.spec.ts           # ログイン画面
  projects.spec.ts        # プロジェクト関連画面（一覧・作成）
  stories.spec.ts         # ストーリー関連画面（一覧・作成・編集・バックログ）
  <screen>.spec.ts        # 新しい画面を追加する場合
```

### ルール

- **ファイル名**: `<screen-domain>.spec.ts`（例: `login.spec.ts`, `projects.spec.ts`）
- **スナップショット名**: `<screen-domain>-<action>.png`（例: `projects-new.png`, `stories-list.png`）
- **共通処理**: `helpers.ts` にモックデータ・認証ヘルパーを集約し、各specからimportする
- **1ファイル = 1ドメイン領域**: 関連する画面をまとめ、無関係な画面は別ファイルに分離する
- **スナップショット配置**: Playwrightの `snapshotPathTemplate` により `<spec-file>-snapshots/` に自動配置される
