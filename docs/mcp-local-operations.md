# MCP と CLI のローカル操作

`tm` の認証・設定・更新・デスクトップ連携・ローカルファイルの操作を、MCP の利用者がどう実現するか。業務操作のツールの対応は[ストーリー・ラベル](mcp-story-label-tools.md)、[ストーリーマップ](mcp-story-map-tools.md)、[Artifact](mcp-artifact-tools.md) を参照。

MCP server は利用者の端末の外で動くため、端末のファイル・認証情報・プロセスには触れない。これらはクライアント(MCP クライアントとその agent)側で扱う。

## 認証

| `tm` | 目的 | MCP での方法 | 制約・未対応 |
| --- | --- | --- | --- |
| `login` | 本人として認可する | クライアントに `<配置先>/programmatic-api/mcp` を登録し、ブラウザの OAuth で許可する。クライアント登録は動的登録か Client ID Metadata Document | ブラウザが必要。プロジェクト API キーは MCP の認証に使えない |
| `TATSUMAKI_TOKEN` | 取得済みのトークン、または `cli` scope のプロジェクト API キー([CLI README](../apps/cli/README.md#api-key-environments-without-a-browser))を使う | クライアントが Bearer トークンを送る | MCP 用の固定トークンは発行しない。`tm` 用のトークンは MCP では使えない(認可の対象が別) |
| `logout` | 端末からの利用をやめる | クライアントで接続を削除するか認証を取り消し、保存されたトークンを消す | tatsumaki の画面に接続を一覧・取り消す機能はない。`tm logout` も端末の認証情報を消すだけ |
| `whoami` | 認可した本人を確認する | `get_current_user` が `tm --json whoami` と同じ `id` / `email` / `displayName` を返す。`id` は `update_story` の `ownerIds` に指定できる | プロジェクト内の役割は `get_project` の `currentUserRole` で分かる |

認可後の権限は `tm` と同じで、プロジェクトのメンバーだけが操作でき、閲覧者は参照だけできる。プロジェクトの書き込み制限も同じ。

## 設定

| `tm` | 目的 | MCP での方法 | 制約・未対応 |
| --- | --- | --- | --- |
| `config set base-url` / `--base-url` | 接続先を選ぶ | クライアントの接続先 URL で指定する。配置先が複数なら接続を複数登録する | 旧ホスト `tatsumaki.shwld.app` は廃止した。登録が残っていれば `https://tatsumaki.app` で登録し直す |
| `config get` / `config show` | 使っている設定を確認する | クライアントの MCP 設定を見る | server が返す設定はない |
| `--project` / `TATSUMAKI_PROJECT_ID` / `tatsumaki.toml` | 対象のプロジェクトを決める | 毎回ツールの `projectId` に渡す。ファイルを読める agent は `tatsumaki.toml` の `project_id` を使い、読めなければ Web の URL `/projects/<projectId>` から調べる。`get_project` で権限を確認できる | 既定のプロジェクトは持たない。プロジェクトを一覧するツールはない(`tm` にもない) |

## 更新と互換性

| `tm` | 目的 | MCP での方法 | 制約・未対応 |
| --- | --- | --- | --- |
| `update` / `update --check` | 新しい機能を使う | 不要。ツールは配置先の server が提供する。一覧が古ければクライアントで接続し直す | 版を固定できない |
| 起動時の版の確認 | 古いクライアントに気付く | 不要。引数は `tools/list` で配布される | |

## デスクトップ連携

| `tm` | 目的 | MCP での方法 | 制約・未対応 |
| --- | --- | --- | --- |
| `desktop refetch` | 開いている画面に変更を反映する | 画面を再読み込みするか、いったん隠して表示し直す。同じ端末で shell を使える agent は `tm desktop refetch` を併用できる。ストーリーマップの編集は、作成を除き編集中の画面にそのまま届く | ローカル IPC のため server からは呼べない。画面が表示されたままでは自動で更新されない |

## ローカルファイル

| `tm` | 目的 | MCP での方法 | 制約・未対応 |
| --- | --- | --- | --- |
| `artifact create --path` / `update --path` | ディレクトリを公開する | クライアントがファイルを読み、`create_artifact` / `publish_artifact_version` に内容を渡す | [上限](mcp-artifact-tools.md#上限)を超える場合は `tm` を使う |
| `tatsumaki-artifact.json` の `entrypoint` / `exclude` | 公開するファイルを決める | `entrypoint` は引数で指定し、除外するファイルは渡さない | |
| 公開前の検査 | 秘密情報や壊れた構成を公開しない | server が秘密情報らしい名前、許可外の形式、大文字小文字だけ違う名前、NFC でないパス、Windows で保存できない名前を拒否する。パスは NFC にして渡す | シンボリックリンクはクライアントが判断する |
| `artifact download --out` | 版をディレクトリに復元する | `get_artifact_version` でファイル一覧を取り、`read_artifact_file` で読んでクライアントが書き込む | 上書きの防止、パスの確認、`sha256` の照合はクライアントが行う。1 ファイル 5 MiB を超えると読めない |

## CLI との挙動の違い

- 出力は `--json` 相当の JSON だけで、表形式はない。
- 失敗は終了コードではなく、`isError` の付いたテキストで返る。
- `tm` が AI agent 上で送る agent 名は、MCP の操作では記録されず、本人の操作として表示される(tatsumaki #554 で扱いを決める)。
