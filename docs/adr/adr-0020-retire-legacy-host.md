# ADR-0020: 旧ホストを廃止する

## Metadata

- **status**: accepted
- **deciders**: shwld
- **date**: 2026-12-24
- **supersedes**: ADR-0017
- **superseded_by**:
- **enforcement**: manual

## Context

ADR-0017 は、公式の hosted の旧ホスト `tatsumaki.shwld.app` を API と OAuth のために並行して配信し、旧ホストへのアクセスが観測上ゼロになるまで廃止しないと決めた。

## Decision

- 旧ホストへのアクセス残量の確認を待たずに、旧ホストを廃止する。
- ブラウザ向けの転送と、環境変数 `LEGACY_APP_ORIGIN` / `CANONICAL_APP_ORIGIN` を削除する。
- CLI とデスクトップが保存済みの旧ホストを `tatsumaki.app` に置き換える処理は残す。

## Consequences

- 旧ホストの URL のブックマークは使えなくなる。
- 旧ホストを指す古い CLI と MCP クライアントは、更新するか `https://tatsumaki.app` で登録し直す必要がある。
- 旧ホスト名の文字列は、CLI とデスクトップの移行用の定数とテストに残る。
