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

## 要素の操作

| `tm story-map` | MCP ツール | 補足 |
| --- | --- | --- |
| `activity add` / `rename` / `move` / `delete` | `add_story_map_activity` / `rename_story_map_activity` / `move_story_map_activity` / `delete_story_map_activity` | 削除すると配下の task と card も消える |
| `task add` / `rename` / `move` / `delete` | `add_story_map_task` / `rename_story_map_task` / `move_story_map_task` / `delete_story_map_task` | 削除すると配下の card も消える |
| `slice add` / `rename` / `move` / `delete` | `add_story_map_slice` / `rename_story_map_slice` / `move_story_map_slice` / `delete_story_map_slice` | 削除すると配下の card は未計画の行に移る |
| `card add` | `add_story_map_card` | `ideaTitle` か `storyId` が必要。`sliceId` を省くと未計画の行に置く |
| `card update` | `update_story_map_card` | `--clear-idea-title` は `ideaTitle: null` |
| `card move` | `move_story_map_card` | `sliceId` は必須。未計画の行は `null` |
| `card set-story` | `set_story_map_card_story` | `--clear` は `storyId: null` |
| `card create-story` | `create_story_from_story_map_card` | `--to-top` などは `placement` |
| `card delete` | `delete_story_map_card` | 連携した story は残る |

- 位置は `afterActivityId`、`afterTaskId`、`afterSliceId`、`afterCardId` で直前の要素を指定し、省くと先頭に置く。
- `storyId` は story の番号ではなく ID（`get_story` で調べる）。
- 応答は `{ seq, result }`。追加系は `result.id` が追加した要素の ID。
- 連続して呼べるのは 1 秒に 20 回まで。超えると `rate_limited` になる。

`create_story_map` 以外の書き込みは Web の編集と同じ Durable Object を通るため、編集中の画面にも反映される。
