# MCP の Artifact 操作

MCP server（`/programmatic-api/mcp`）のツールと `tm artifact` コマンドの対応。権限、プロジェクトの書き込み制限、タイトルの検証は CLI と同じ。閲覧者は参照だけできる。

ツールはすべて `projectId` を取る。Artifact は `artifactId` で指定し、`list_artifacts` で調べる。

## 対応表

| `tm artifact` | MCP ツール | 補足 |
| --- | --- | --- |
| `list` | `list_artifacts` | `--archived` は `archived: true` |
| `get` | `get_artifact` | `--files` は `files: true`。ファイルの内容は返さない |
| `versions` | `list_artifact_versions` | |
| `update --title` | `update_artifact` | 新しいバージョンは作らない |
| `archive` | `archive_artifact` | バージョンは残る |
| `unarchive` | `unarchive_artifact` | |

- 応答の項目は `tm artifact ... --json` と同じで、`latestUrl` と `versionUrl` は Web の画面の URL。
- 失敗は `<code>: <message>` で返る（`ARTIFACT_NOT_FOUND`、`INVALID_REQUEST`、`FORBIDDEN` など）。

## CLI だけでできる操作

`tm artifact create`、`update --path`（新しいバージョンの公開）、`download` は、ファイルの受け渡しがあるため MCP では提供していない。
