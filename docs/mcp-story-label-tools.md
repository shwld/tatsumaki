# MCP のストーリー・ラベル操作

MCP server（`/programmatic-api/mcp`）のツールと `tm` コマンドの対応。権限、プロジェクトの書き込み制限、入力の検証は CLI と同じ。viewer は読むだけで、ストーリーの作成・更新・ステータス変更・並べ替え・コメント・blocker・アーカイブは MCP、`tm`、Web のどこからも拒否する。

ツールはすべて `projectId` を取る。ストーリーは `storyNumber`（`42` または `"#42"`）か `storyId` のどちらかで指定する。

ストーリーを返すツールと `tm` の story 系コマンド（`--json` を含む）は、各ストーリーに `url` を付ける。`url` は Web の詳細画面の URL。

## 対応表

| `tm` | MCP ツール | 補足 |
| --- | --- | --- |
| `project get` | `get_project` | 呼び出した人の `currentUserRole` も返す |
| `story list` | `list_stories` | `--iteration current` は `iterationScope: "current"`、`--icebox` は `icebox: true`、`--label` は `labelIds` |
| `story get` | `get_story` | |
| `story create` | `create_story` | `storyPoint`、`releaseDate`、`placement` を指定できる。`--review-url` は `reviewUrls`（`{ type, url }` の配列） |
| `story update` | `update_story` | 担当者は `ownerIds`（空配列で全解除）。`--add-review-url` は `addReviewUrls`（`{ type, url }` の配列）、`--remove-review-url` は `removeReviewUrls`（URL の配列） |
| `story status` | `update_story_status` | |
| `story comment` | `create_story_comment` | |
| `story comments` | `list_story_comments` | 既定は古い順で30件（最大100件）。`hasMore` の間は、`nextCursor` を `cursor`（`tm` は `--cursor`）に渡し、同じ順で続きを取る |
| `story archive` / `unarchive` | `archive_story` / `unarchive_story` | |
| `story block` / `unblock` | `block_story` / `unblock_story` | `--by N` は `relation: "blockedBy"`、`--blocks N` は `relation: "blocks"` と `targetStoryNumber: N` |
| `story reorder` | `reorder_stories` | `orderedIds`、または `storyNumber` と `placement` |
| `story unassign-iteration` | `unassign_story_iteration` | |
| `label list` | `list_labels` | |
| `label create` | `create_label` | |
| `label deletion-impact` | `get_label_deletion_impact` | |
| `epic list` / `get` / `progress` | `list_epics` / `get_label_epic` / `list_epic_progress`、`get_label_epic_progress` | |
| `epic enable` / `disable` / `update` | `enable_label_epic` / `disable_label_epic` / `update_label_epic_plan` | |
| `decision request` | `request_decision` | フォームは `components`（`choice` と `text`、最大10個）。`context` だけが Markdown |
| `decision list` / `get` | `list_decisions` / `get_decision` | `status: "answered"` で未受信の回答を取る。`hasMore` の間は最後の番号を `after` に渡す |
| `decision ack` / `cancel` | `acknowledge_decision` / `cancel_decision` | ack は回答済みのみで、読んだ回答の `answer.revision` を渡す（省略すると、上書きされた回答は受信済みにできない）。cancel は未回答と回答済みのみ。同じ操作の繰り返しは成功する |
| `decision wait` | なし | `tm` が API をポーリングする。MCP では次の実行で `list_decisions` を呼ぶ |

エージェントが decision をいつ出し、回答をどう拾うかは [tatsumaki スキルの「Decisions」節](../agent-integrations/shared/skills/tatsumaki/SKILL.md#decisions)を参照する。MCP ではサーバーの instructions とツールの説明で同じ指針を返す。

`placement` は Icebox 外での位置で、CLI の位置指定と次のように対応する。

| CLI | `placement` |
| --- | --- |
| `--to-top` | `{"position": "top"}` |
| `--to-end` | `{"position": "end"}` |
| `--after N` | `{"position": "after", "relativeToStoryNumber": N}` |
| `--before N` | `{"position": "before", "relativeToStoryNumber": N}` |

## CLI との違い

- ラベルは ID で指定する（[ADR-0013](adr/adr-0013-label-bound-epic-planning.md)）。名前からは `list_labels` で ID を調べる。
- `update_story` の `isIcebox: false` は優先順位を変えない。`tm story update --no-icebox` と同じく先頭に置くには `placement: {"position": "top"}` を併せて指定する。
- `list_stories` は件数の上限がなく、優先順位順で説明も返す。`tm story list` は既定 100 件（最大 500 件）で、パネルの表示順。

## accept を人だけに限る設定

プロジェクトの `acceptancePolicy` が `humans_only` のとき、ストーリーを Accepted にできるのは人だけになる（[ADR-0022](adr/adr-0022-agent-dashboard-and-decisions.md)）。`get_project`（`tm project get`）で事前に確認できる。

- Web 画面と、利用者のログインで入りエージェント名を送らない `tm`（`User-Agent: tm/<版>`）からの accept は通す。
- MCP、エージェント名を送る `tm`、API キー（`tm` からでも）、API キー用の API からの accept は、403 とエラーコード `ACCEPTANCE_REQUIRES_HUMAN` で拒否する。MCP はエラー文の先頭にコードを付ける。途中の状態（Finished など）からの accept でも、状態は1段も進まない。
- Reject とほかの状態変更は制限しない。
- エージェント名は呼び出し側の自己申告のため、名乗らないエージェントは人の操作として通る。
- 設定を変えられるのは owner だけで、Web のプロジェクト設定画面から行う。
