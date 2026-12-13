# MCP のストーリーマップ操作

MCP server（`/programmatic-api/mcp`）のツールと `tm story-map` コマンドの対応。権限、プロジェクトの書き込み制限、入力の検証は CLI と同じ。閲覧者は参照だけできる。

ツールはすべて `projectId` を取る。マップは `mapId` で指定し、`list_story_maps` で調べる。

## 対応表

| `tm story-map` | MCP ツール | 補足 |
| --- | --- | --- |
| `list` | `list_story_maps` | `--include-archived` は `includeArchived: true` |
| `get` | `get_story_map` | 全要素の ID と `position` を返す |
| `create` | `create_story_map` | `--goal` は `achievementGoal` |
| `update` | `update_story_map` | `title` か `achievementGoal` のどちらかは必須 |
| `archive` | `archive_story_map` | アーカイブ中のマップは復元するまで編集できない |
| `restore` | `restore_story_map` | |

`update_story_map`、`archive_story_map`、`restore_story_map` は Web の編集と同じ Durable Object を通るため、編集中の画面にも反映される。

## CLI との違い

- activity、task、slice、card の編集は MCP ではできない。
