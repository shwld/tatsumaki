# ADR-0021: Cookie 認証の書き込みは同一 origin に限る

## Metadata

- **status**: accepted
- **deciders**: shwld
- **date**: 2026-12-27
- **enforcement**: ci-check

## Context

`/api` と `/programmatic-api` は、Cloudflare Access がセッション Cookie から付ける JWT で利用者を認証する。Cookie の SameSite はデプロイごとの Access の設定に依存し、同一サイトの別 origin は SameSite では防げない。

## Decision

- `/api` と `/programmatic-api` の GET / HEAD / OPTIONS 以外のリクエストは、`Origin` がリクエストの origin と一致しない場合に 403 にする(`Origin: null` を含む)。
- `Origin` がない場合は、`Sec-Fetch-Site` が `same-origin` / `none` 以外なら 403 にする。どちらもない場合はブラウザではないクライアントとして通す。
- CSRF トークンは使わない。画面、CLI、MCP のクライアントを変えずに済むため。
- Bearer だけで認証する経路(`/api-key`、OAuth が有効な `/programmatic-api/mcp` と `/programmatic-api/v1`)は対象外。`/oauth/authorize` と WebSocket は個別の Origin 検証を続ける。

## Consequences

- 別 origin のページから、利用者の Cookie を使った書き込みはできない。
- `/api` と `/programmatic-api` をブラウザの別 origin から呼ぶことはできない。
- リクエストの origin を書き換えるプロキシの後ろに置くと、画面の書き込みが 403 になる。
