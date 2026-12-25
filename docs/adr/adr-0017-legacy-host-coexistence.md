# ADR-0017: 旧ホストを API と OAuth のために並行して配信する

## Metadata

- **status**: superseded
- **deciders**: shwld
- **date**: 2026-12-12
- **supersedes**:
- **superseded_by**: ADR-0020
- **enforcement**: manual

## Context

公式の hosted のドメインを `tatsumaki.shwld.app` から `tatsumaki.app` に移す。CLI は各ユーザーの `config.toml` に `base_url` として旧ホストを保存しており、既定値は無い。旧ホストを止めると全員の CLI が接続できなくなる。リダイレクトは POST のメソッドと `Authorization` を失うため使えない。

access token の audience は発行時の origin に束縛される。旧ホストで発行した token は新ホストの `/programmatic-api/v1` で 401 になる(`apps/web/test/legacy-host.route.test.ts`)。

## Decision

- 旧ホストは `/oauth`、`/programmatic-api`、`/.well-known` を直接配信し続ける。それ以外の GET / HEAD は、環境変数 `LEGACY_APP_ORIGIN` と `CANONICAL_APP_ORIGIN` がどちらも設定されているときだけ、新ホストの同じパスへ 308 で飛ばす。未設定ならセルフホストを含め従来どおり。
- CLI は、保存済みの `base_url` が旧ホストなら新ホストに書き換え、`tm login` のやり直しを案内する。`--base-url` で明示した値と旧ホスト以外の値は変えない。
- デスクトップは既定値を新ホストにし、保存済みの旧ホストを新ホストに置き換える。
- `LEGACY_APP_ORIGIN` と `CANONICAL_APP_ORIGIN` は `wrangler.toml` に置かず、本番の origin 切替(story #534)で hosted の環境にだけ設定する。
- 旧ホストの廃止条件と手順は story #534 で扱う。旧ホストへの API と OAuth のアクセスが観測上ゼロになるまで廃止しない。

## Consequences

- 既存の CLI ユーザーは、移行後の初回に `tm login` を一度やり直す。
- 旧ホストの API と OAuth は、廃止までコードと運用の両方で維持する。
- 旧ホスト名の文字列は、CLI とデスクトップの互換用の定数とテストにだけ残る。
