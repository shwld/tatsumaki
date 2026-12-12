# ADR-0005: イテレーションは自動管理とする

## Metadata

- **status**: accepted
- **deciders**: shwld
- **date**: 2026-04-05
- **enforcement**: ci-check

## Context

tatsumaki では PivotalTracker に倣い、イテレーション（スプリント）を自動管理する設計としている。Cloudflare Workers の cron trigger（毎時）が `ensureCurrentIteration` を呼び出し、今日を含むイテレーションが存在しなければ自動作成する。

しかし、開発初期に手動作成 API（`POST /projects/:projectId/iterations`、`DELETE /projects/:projectId/iterations/:iterationId`）が残っており、以下の問題が発生した:

1. 手動で未来のイテレーションが作成された
2. `ensureCurrentIteration` は「最新イテレーションが未来にある」ケースを想定しておらず、今日をカバーするイテレーションを作成できなかった
3. フロントエンドの DnD（Backlog → Current）が `currentIteration === null` で silent fail した

## Decision

**イテレーションはシステムが自動で作成・削除し、手動の作成・削除 API は提供しない。** 日付に応じた生成は `ensureCurrentIteration` に集約し、cron と、current iteration を必要とするステータス変更から呼ぶ。このほかに作り直すのは、プロジェクトのスプリント期間・開始曜日を変更したときの再構築（`rebuildIterations`）だけである。

具体的には:

- `POST /projects/:projectId/iterations`（手動作成）を削除
- `DELETE /projects/:projectId/iterations/:iterationId`（手動削除）を削除
- `ensureCurrentIteration` に「最新が未来」のケースを追加（未来イテレーションを削除して正しいものを再作成）
- ストーリーのイテレーション割当・解除 API は残す（DnD 用）
- 今日を含むイテレーションがない状態でストーリーを Started / Finished / Delivered / Accepted へ変更する場合は、保存の前に `ensureCurrentIteration` を呼ぶ（Icebox のストーリーと、拒否される変更では呼ばない）
- GET では呼ばない
- 未完了ストーリーを current iteration へ移す処理は cron のみが行う

## Consequences

### 良い点

- 作成・削除のロジックが集約され、不整合が起きにくい
- 日付に応じた生成は `ensureCurrentIteration` のロジックが唯一の正本となり、テスト・検証が容易
- 手動操作による未来イテレーション作成のリスクが排除される

### 注意点

- cron が停止している間、イテレーションはステータス変更があったプロジェクトにしか作成されない（ページ読み込み時の lazy ensure は意図的に入れていない — GET に副作用を持たせない方針）
- cron とステータス変更が同時に作成する場合があるため、呼び出し側は衝突したら続きから作り直す
- 過去のイテレーションを手動で修正する手段がない（必要になった場合は DB 直接操作 or 新しい管理 API を検討）

## Amendment (2026-12-12): ステータス変更時の生成 (tatsumaki story #537)

当初の決定は「作成・削除は cron のみ」だった。cron は毎時のため、作成直後のプロジェクトには今日を含むイテレーションがなく、この間にストーリーを Started 以降へ進めると `iterationId` のない完了ストーリーが保存され、後から割り当て直されなかった。Decision と Consequences は、ステータス変更からも生成する形に改めた。ファイル名は参照を保つため変えていない。
