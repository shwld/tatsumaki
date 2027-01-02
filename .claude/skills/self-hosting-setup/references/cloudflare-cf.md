# Cloudflare Self-Hosting with `cf`

`cf` のログインだけで構築・更新・削除する手順。API token は使わない。

## 進め方の規則

- 読み取りコマンドはそのまま実行してよい。
- 変更を伴うコマンド（作成、削除、migration、deploy、Access、secret）は、1つずつ「起こること」「実行するコマンド」「取り消し方」を示し、許可を得てから実行する。まとめて承認を取らない。
- 提示するコマンドの `<...>` は、実際の値に置き換えてから提示する。置き換えが必要な文字列を残さない。
- 削除するのは、この手順で作ったものだけ。ID か完全一致の名前で指定する。
- コマンドの出力を解析できないときは、再実行せず一覧で結果を確かめる。

## 前提

```bash
npm install --global cf
cf auth login
bun install
```

`cf` は Node.js で動かす（Bun は未対応）。`cf` のリソース系コマンドはリポジトリのルートから、`cf deploy` は `apps/web` から実行する。

## 確認（読み取り）

| 確認 | コマンド | 満たさないとき |
| --- | --- | --- |
| ログインとアカウント | `cf auth whoami` | アカウントが複数なら、どれを使うかユーザーに聞く |
| Zero Trust と team domain（`auth_domain`） | `cf zero-trust organization get` | ダッシュボードで Zero Trust を開始してもらう |
| 同名の Worker | `cf workers list --per-page 100` | 下記「ユーザーに聞くこと」 |
| 同名の D1 / KV / R2 | `cf d1 list` / `cf kv namespaces list --per-page 100` / `cf r2 buckets list --name-contains <PREFIX>` | 作らずに、その ID を使う。中身が別用途なら prefix を変える |
| 同名の Access アプリ | `cf zero-trust access applications list` | 作らずに、その ID と `aud` を使う |

Workers の subdomain が未設定のアカウントでは deploy が失敗する。ダッシュボードの Workers & Pages で設定してもらう。

## ユーザーに聞くこと

- prefix（既定 `tatsumaki`）。同名の Worker があれば、更新なのか別の prefix にするのかを確認する。
- Access で許可する email または email domain
- custom domain（任意）
- artifact 配信用の content domain（任意。アプリと別の registrable domain で、同じアカウントの zone にあるもの。ADR-0012）

## 構築

名前はすべて prefix から決まる。

```bash
cf d1 create --name <PREFIX>-db
cf kv namespaces create --title <PREFIX>-oauth-kv
cf r2 buckets create --name <PREFIX>-story-attachments
cf r2 buckets create --name <PREFIX>-user-avatars
cf r2 buckets create --name <PREFIX>-artifacts
cf d1 migrations apply <D1_ID> --dir apps/web/migrations
```

migration は、対話の端末では確認が出る。エージェントの非対話の実行では確認なしで適用される。適用後は `cf d1 migrations list <D1_ID> --dir apps/web/migrations` が `[]` を返すことを確かめる。

### deploy

custom domain は `TATSUMAKI_CUSTOM_DOMAINS` にカンマ区切りで、content domain は `TATSUMAKI_CONTENT_DOMAIN` に指定する。content domain があって custom domain がないときは、`TATSUMAKI_WORKERS_DEV_HOST` に `<PREFIX>.<subdomain>.workers.dev` も指定する。接続先の host に DNS レコードがあると失敗するので、事前に `cf dns records list --zone <ZONE_ID>` で確かめる。

```bash
cd apps/web && TATSUMAKI_NAME_PREFIX=<PREFIX> CLOUDFLARE_D1_DATABASE_ID=<D1_ID> CLOUDFLARE_OAUTH_KV_NAMESPACE_ID=<KV_ID> cf deploy --mode cf --provision=false
```

利用者と D1 が遠くて応答が遅いときは、[Placement](https://developers.cloudflare.com/workers/configuration/placement/) で Worker を D1 の近くで動かせる。`apps/web/cloudflare.config.ts` の `worker` に `placement: { region: "aws:<D1 に近い region>" }` を足して deploy する。

Access を設定するまで URL は誰でも開ける。認証が必要な API は、secret が入るまでエラーになる。deploy の後は、間を空けずに次へ進む。

### Access

`cf workers list --per-page 100` で Worker の `id` と `subdomain.url` を取る。

```bash
cf zero-trust access applications create --body '{"name":"<PREFIX>","type":"self_hosted","domain":"<HOST>","destinations":[{"type":"worker","worker_id":"<WORKER_ID>"},{"type":"public","uri":"<HOST>"}],"session_duration":"24h","app_launcher_visible":true,"same_site_cookie_attribute":"lax","http_only_cookie_attribute":true,"policies":[{"name":"<PREFIX> allowed users","decision":"allow","include":[{"email":{"email":"<EMAIL>"}}]}]}'
```

`type: worker` の destination があるので、custom domain と content domain もこのアプリで保護される。

email domain を許可するときは `include` に `{"email_domain":{"domain":"<DOMAIN>"}}` を使う。

artifact のプレビューは署名付き URL だけで認可するので、`/artifact-content/*` は Access を bypass する。

```bash
cf zero-trust access applications create --body '{"name":"<PREFIX> artifact content","type":"self_hosted","domain":"<HOST>/artifact-content/*","destinations":[{"type":"public","uri":"<HOST>/artifact-content/*"}],"session_duration":"24h","app_launcher_visible":false,"policies":[{"name":"<PREFIX> artifact content bypass","decision":"bypass","include":[{"everyone":{}}]}]}'
```

- content domain がないとき: `workers.dev` の host と、custom domain があればその host に作る。
- content domain があるとき: content domain の host にだけ作る。

### secret

署名鍵はコマンド内で生成し、画面や履歴に値を残さない。

```bash
cf workers secrets bulk-edit --worker <PREFIX> --secrets "$(jq -nc --arg k "$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')" '{ACCESS_AUD:{type:"secret_text",name:"ACCESS_AUD",text:"<AUD>"},ACCESS_TEAM_DOMAIN:{type:"secret_text",name:"ACCESS_TEAM_DOMAIN",text:"<AUTH_DOMAIN>"},ARTIFACT_CONTENT_SIGNING_KEY:{type:"secret_text",name:"ARTIFACT_CONTENT_SIGNING_KEY",text:$k}}')"
```

### 動作確認

```bash
curl -s -o /dev/null -w "%{http_code}" https://<HOST>/api/projects
curl -s -o /dev/null -w "%{http_code}" https://<HOST>/artifact-content/invalid/index.html
```

前者は 302（Access のログインへ）、後者は 404。ログイン後の画面はユーザーに確認してもらう。新しい project の Current への作成は、毎時 0 分の cron がイテレーションを作ってから可能になる。

## 更新

この手順で作った環境に `bun run deploy:web` を使わない。`wrangler.toml` の設定で deploy される。

廃止した setup script で作った環境への適用は未検証。適用する前に、ユーザーに未検証であることを伝える。

1. `git pull` と `bun install`
2. D1 と KV の ID を一覧から名前で調べる。
3. `cf d1 migrations list <D1_ID> --dir apps/web/migrations` で未適用を確認し、あれば apply する。
4. 「deploy」のコマンドを実行する。`TATSUMAKI_CUSTOM_DOMAINS` と `TATSUMAKI_CONTENT_DOMAIN` は前回と同じ値を指定する。省くと接続や content host の分離が失われる。

secret は deploy で消えない。署名鍵は作り直さない。鍵を入れ替えるときは、古い値を `ARTIFACT_CONTENT_SIGNING_KEY_PREVIOUS` に登録してから新しい値にする。

`AUTH_SECRET`(自前のセッションの署名鍵、ADR-0023)は任意。未設定なら Cloudflare Access だけで利用者を認証する。`ACCESS_SIGN_IN` に `false` を設定すると Access の受け付けを止める。

Google でのログインを使うときは、Google Cloud で OAuth クライアント(ウェブアプリケーション)を作り、承認済みのリダイレクト URI に `https://<本体の host>/api/identity/callback/google` を登録する。Worker に `AUTH_SECRET`、`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` を secret で、`AUTH_METHODS=google` を変数で設定する。値が欠けている間はボタンを出さず、ログに欠けている名前を出す。ログインできるのは Gmail か Google Workspace のアドレスの Google アカウントだけである。新しく登録できるのは、`AUTH_ALLOWED_EMAILS`(アドレスか `@ドメイン` をカンマで並べる)に一致するメールと、そのメール宛ての招待がある人だけである。招待リンクだけを持つ人は、許可リストにも入れる。

### ブラウザ通知(Web Push)

任意。要判断をブラウザに通知するときは、[Web Push の設定](../../../../docs/web-push.md)に従って VAPID の鍵を作り、secret に登録する。未設定なら通知の機能を出さない。

### メールのコードでのログイン

`AUTH_METHODS` の既定は `email_code` で、`google,email_code` のように併用できる。Cloudflare Email Service(beta)で送る。Workers の無料プランは、アカウントで確認済みの宛先にしか送れない。

1. Cloudflare DNS にある送信元ドメインを Email Service の Email Sending に登録し、案内される DNS レコードを追加する。
2. deploy に使う設定に `send_email` binding を足す(`wrangler.toml` なら `[[send_email]]` と `name = "EMAIL"`、`cloudflare.config.ts` なら同じ名前の binding)。設定に無い binding は次の deploy で外れる。
3. Worker に `AUTH_SECRET` を secret で、`EMAIL_FROM`(送信元のアドレス)と `AUTH_ALLOWED_EMAILS` を変数で設定する。

binding か `EMAIL_FROM` が欠けている間は入力欄を出さず、ログに理由を出す。コードは 6 桁で 5 分間有効、3 回まで試せる。送信はメールごとに 60 秒に 1 回と 1 時間に 5 回、IP ごとに 1 時間に 20 回まで。ローカル開発では `EMAIL_SENDER=log` でコードをログに出す(公式ホスト版では使えない)。Google で登録した利用者は、メールのコードではログインできない(Google を無効にした後も同じ)。Access でログインしていた利用者がいる場合は、[移行の手順](../../../../docs/login-migration.md)に従ってから Access を外す。

## 削除

データは戻せないことを先に伝える。次の順で、1つずつ許可を得る。Worker を先に消すと、URL が Access なしで開く時間ができない。

```bash
cf workers delete <PREFIX> --force
cf zero-trust access applications delete <APP_ID> --force
cf kv namespaces delete <KV_ID> --force
cf d1 delete <D1_ID> --force
cf r2 buckets delete <BUCKET> --force
```

非対話の実行では、`--force` がないと削除されずに終了コード 0 になる。`--force` は確認を省くので、許可を得る前に対象の名前と ID を示す。削除後は一覧で確認する。

中身のある bucket は削除できない。`cf r2 objects list` と `cf r2 objects bulk-delete` で空にする（引数は実行前に `--help` で確認する）。
