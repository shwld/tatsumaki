# Project Page Layout

## 目的
プロジェクト一覧（`/projects`）と `/projects/:projectId/*` 配下の画面で、ヘッダ（Layout + ProjectNav）直下の枠を統一する。

## 基準レイアウト

- 基準は stories / history（story #325）。共通コンポーネント `ProjectPage`（`apps/web/src/client/components/project-page.tsx`）を使う
- ヘッダ直下に背景カード・灰背景無しでコンテンツを置く（ページ枠は `px-2 py-2`）
- ページタイトルは画面に出さず、今いる画面はメニューのハイライトで示す（[画面づくりの方針](web-ui-style.md#画面づくりの方針) 3）。`ProjectPage` の h1 は支援技術向けに `sr-only` で残る。ブラウザのタイトルは `PageTitle` が出す
- 例外は、メニューのない画面（ログイン、招待の受け入れ、ギフト、オンボーディング、プロジェクト作成とその完了、ページ全体の権限エラー）で、今いる場所が分かるように見出しを出す。Artifact と Story Map の画面の名前は、ページタイトルではなく表示している対象の名前として行と同じ大きさで出す
- アクション領域（`actions`）は右側に置く
- ローディング / エラー / 空状態も `ProjectPage` の本文内に置く

## 本文の幅と配置（story #501）

- ページ枠（`main`）は常に全幅にし、`max-w-*` を付けない
- 本文の幅は `ProjectPage` の `width` で画面ごとに決める。幅と配置の定義は `apps/web/src/client/components/content-width.ts` を正とする
- `width="readable"`（既定）はフォーム・設定・通常の一覧・詳細の画面。見出し・アクション・本文をまとめて `max-w-3xl` の列にして中央に置き、列の中身は左揃えのままにする。列の中では子要素に `max-w-*` を付けない
- `width="full"` は表・グラフ・タイムライン・プレビュー・作業領域の画面（Project History、Velocity、Epics のタイムライン、Artifact preview、Story Map）
- 読み込み・エラー・空状態は、読み込み後の画面と同じ `width` にする
- `ProjectPage` を使わない非ボード画面（アカウント、インストール）も同じ列の定義で中央に置く

## セクションと部品（story #388）

- Stories 以外の画面は、共通コンポーネント `ProjectSection`（`apps/web/src/client/components/project-section.tsx`）でセクションを組む
- 見出しは下線つきの 1 行の h2 `text-xs font-semibold`、枠は `rounded-md border px-2 pb-2`、セクション間は `mt-2`
- 絞り込みは `FilterPopover`（`apps/web/src/client/components/filter-popover.tsx`）に畳む
- `width="readable"`（既定）は読み取りと入力が中心のセクションで、上記の readable と同じ列にする。`width="full"` は表・グラフなど広さが要るセクションで使う
- `tone` は `notice`（一度きりの通知）と `danger`（破壊的操作）のみ。画面ごとに色を複製しない

## ADR-0002 との整合

PivotalTracker 準拠（[ADR-0002](../adr/adr-0002-pivotaltracker-ui-design.md)）では、projects 配下の画面は全幅のワークスペースとして扱う。本ガイドはその枠組みを画面間で揃えるための基準であり、画面固有の挙動は ADR-0002 に従う。

readable の本文を中央に置くのは、大画面で左に固まって見えるというユーザー要望に基づく差分（story #501）。ページ枠、ボード、Story Map の作業領域の全幅と、既存の画面構成は変えない。
