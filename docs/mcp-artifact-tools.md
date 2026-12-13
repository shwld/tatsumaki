# MCP の Artifact 操作

MCP server（`/programmatic-api/mcp`）のツールと `tm artifact` コマンドの対応。権限、プロジェクトの書き込み制限、タイトル・パス・内容の検証は CLI と同じ。閲覧者は参照（ファイルの読み取りを含む）だけできる。

ツールはすべて `projectId` を取る。Artifact は `artifactId` で指定し、`list_artifacts` で調べる。

## 対応表

| `tm artifact` | MCP ツール | 補足 |
| --- | --- | --- |
| `list` | `list_artifacts` | `--archived` は `archived: true` |
| `create` | `create_artifact` | ファイルの内容を引数で渡す |
| `get` | `get_artifact` | `--files` は `files: true`。ファイルの内容は返さない |
| `versions` | `list_artifact_versions` | |
| `update --title` | `update_artifact` | 新しいバージョンは作らない |
| `update --path --base-version` | `publish_artifact_version` | ファイルの内容を引数で渡す |
| `download` | `get_artifact_version`、`read_artifact_file` | ファイルの一覧を取り、1 ファイルずつ読む |
| `archive` | `archive_artifact` | バージョンは残る |
| `unarchive` | `unarchive_artifact` | |

- 応答の項目は `tm artifact ... --json` と同じで、`latestUrl` と `versionUrl` は Web の画面の URL。
- 失敗は `<code>: <message>` で返る（`ARTIFACT_NOT_FOUND`、`INVALID_REQUEST`、`FORBIDDEN` など）。

## ファイルの公開

MCP server は利用者の端末のファイルを読めないので、クライアントがファイルの内容を引数で渡す。

```json
{
  "projectId": "…",
  "title": "Demo",
  "entrypoint": "index.html",
  "idempotencyKey": "3f6c…",
  "files": [
    { "path": "index.html", "content": "<p>demo</p>" },
    { "path": "logo.png", "content": "iVBORw0KGgo…", "encoding": "base64" }
  ]
}
```

- `files` はそのバージョンの全ファイル。前のバージョンから引き継がれない。
- `entrypoint` は引数で指定する。`tatsumaki-artifact.json` と `exclude` は使わない。
- サイズと sha256 はサーバーが内容から計算する。
- `publish_artifact_version` の `baseVersion` が最新でなければ `BASE_VERSION_CONFLICT`。内容が最新と同じなら `noop: true` でバージョンは増えない。
- 応答は `artifactId`、`version`、`noop`、`latestUrl`、`versionUrl`。

### 再試行と失敗

- `idempotencyKey` は公開ごとに新しい値にする。応答を受け取れなかった場合や `STORAGE_ERROR` の後は、同じ値・同じ内容で呼び直す。送信済みのファイルは送り直さず、公開済みなら同じ `version` が返る。
- `SESSION_EXPIRED`（作成から 1 時間）の後は新しい値を使う。
- 完了しなかったアップロードは公開されず、定期実行の cleanup が削除する。

## ファイルの読み取り

`read_artifact_file` は `path` の 1 ファイルを返す。`version` を省くと最新版。テキストは `utf-8`、それ以外は `base64` で返し、どちらかは `encoding` で分かる。

## 上限

| 対象 | MCP | CLI・API |
| --- | --- | --- |
| 1 回の公開のファイル数 | 100 | 1000 |
| 1 回の公開の合計サイズ | 5 MiB | 50 MiB |
| 読み取る 1 ファイル | 5 MiB | 25 MiB |

MCP では内容が 1 回のツール呼び出しに載り、サーバーはそれを丸ごとメモリに持つ。公開は 1 ファイルごとに D1 の query を使い、1 回の呼び出しで使える数には[上限](https://developers.cloudflare.com/d1/platform/limits/)がある。超える場合は `tm artifact` を使う。

アップロード用の署名付き URL は設けていない。認証なしで書き込める経路が増えるため。
