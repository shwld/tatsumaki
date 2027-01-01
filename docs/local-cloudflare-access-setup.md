# ローカル開発でCloudflare Accessログインを検証する

ローカルの開発サーバー（`wrangler dev` on `localhost:8787`）を **Cloudflare Tunnel** 経由で公開し、
Cloudflare Access 保護下のドメインでログインフローを検証する手順。

> **ローカル開発専用の手順です。CI・本番環境には影響しません。**

ふだんのローカル開発に Access は要らない。`wrangler.dev.toml` の設定で、`DEV_AUTH_EMAIL` の利用者として自動でログインする。この手順は、ステージングやプレビューと同じ Access の受け付けを手元で確かめるときに使う。

---

## 前提条件

| 項目 | 詳細 |
|------|------|
| `cloudflared` CLI | `brew install cloudflared` でインストール |
| Cloudflare アカウント | Zero Trust ダッシュボードへのアクセス権 |
| Cloudflare に登録済みのドメイン | Tunnel の公開ホスト名に使用 |
| `bun` | アプリのローカル起動に必要 |

---

## 初期セットアップ（初回のみ）

### 1. cloudflared にログイン

```bash
cloudflared tunnel login
```

ブラウザが開き、Cloudflare アカウントを選択して認証する。
`~/.cloudflared/cert.pem` が保存される。

### 2. Named Tunnel を作成

```bash
cloudflared tunnel create tatsumaki-local
```

出力される Tunnel ID（UUID）を控える。
`~/.cloudflared/<TUNNEL_ID>.json` にクレデンシャルが保存される。

### 3. DNS レコードを設定

```bash
cloudflared tunnel route dns tatsumaki-local <hostname>
```

例: `cloudflared tunnel route dns tatsumaki-local local-dev.example.com`

これにより `<hostname>` に CNAME レコードが作成され、Tunnel 経由でルーティングされる。

### 4. Tunnel 設定ファイルを作成

`~/.cloudflared/config.yml` を作成（または追記）:

```yaml
tunnel: <TUNNEL_ID>
credentials-file: /Users/<username>/.cloudflared/<TUNNEL_ID>.json

ingress:
  - hostname: <hostname>
    service: http://localhost:8787
  - service: http_status:404
```

### 5. Cloudflare Access Application を設定

[Cloudflare Zero Trust ダッシュボード](https://one.dash.cloudflare.com/) で:

1. **Access → Applications → Add an application**
2. **Self-hosted** を選択
3. **Application domain** にステップ 3 で設定した `<hostname>` を入力
4. **Policy** は、自分だけが使うなら `Include: Emails` で自分のメールアドレスに限定する
5. 作成後、Application の **Audience (AUD) tag** を控える

Cloudflare Access は本人確認だけを担当し、tatsumaki の利用可否はアプリ内のオンボーディング(規約同意と Turnstile)で判定する。特定ユーザーを Access Policy に事前登録して招待を表現しない。

ローカル Tunnel は開発機に直結するため、公式ホスト版の自由登録ポリシー(Include: Everyone)を付けない。公式ホスト版の Access 構成と手順は [hosted-access-rollout.md](hosted-access-rollout.md) を参照する。

---

## 起動方法

次の順に進める。Tunnel は最後に起動する。

### 1. Access 検証用の環境変数を設定する

```bash
# apps/web/.dev.vars に記載する（.gitignore 済み）
ACCESS_AUD=<Application の AUD tag>
ACCESS_TEAM_DOMAIN=<your-team>.cloudflareaccess.com
# 開発用の設定は Access を受け付けず、自動ログインするので、切り替える
ACCESS_SIGN_IN=true
DEV_AUTH_EMAIL=
# 開発用ログインの入口を閉じる
DEV_LOGIN=false
# 自前のセッションを無効にする。空にしないと、発行済みのセッションが Access より先に使われる
AUTH_SECRET=
```

`DEV_LOGIN=true` のまま公開すると、Tunnel に到達できる人が任意のメールの利用者としてログインできる。

> `apps/web/.dev.vars` は wrangler が自動で読み込む。秘密情報のため Git にコミットしない。検証が終わったら、追加した行を消す。

### 2. アプリを起動する

```bash
bun run dev
```

`wrangler dev` が `localhost:8787` で起動する。起動済みの場合は、再起動して設定を読み直す。

### 3. 開発用ログインが閉じていることを確かめる

別のターミナルで実行し、`404` が返ることを確認する。

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST http://localhost:8787/api/identity/dev-login \
  -H 'content-type: application/json' -H 'origin: http://localhost:8787' \
  -d '{"email":"check@localhost.test"}'
```

### 4. Tunnel を起動する

```bash
cloudflared tunnel run tatsumaki-local
```

---

## 検証手順

1. ブラウザで `https://<hostname>` にアクセス
2. Cloudflare Access のログイン画面が表示される
3. IdP(メール OTP 等)で認証する
4. 初回はオンボーディング画面で規約に同意する(Turnstile を設定している場合は bot 確認も行う)
5. 完了後にアプリのトップ画面へ遷移する。プロジェクトへの参加は、Owner が発行した `https://<hostname>/invite#<token>` を開く
6. `https://<hostname>/api/auth/me` にアクセスし、`{"email":"your@email.com"}` が返ることを確認

---

## トラブルシュート

### Access ログイン後に 403 が返る

- **AUD 不一致**: `.dev.vars` の `ACCESS_AUD` が Access Application の Audience tag と一致しているか確認
- **TEAM_DOMAIN 不一致**: `ACCESS_TEAM_DOMAIN` が Zero Trust ダッシュボードのチーム名と一致しているか確認
- **`ONBOARDING_REQUIRED`**: Access の認証は成功しているが、tatsumaki の `users` 行がまだ無い(onboarding 未完了)。アプリを開くとオンボーディング画面(規約同意・Turnstile)が表示されるので、完了すると `users` 行が作られる。画面が出ない場合は `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` の設定を確認する
- **`ACCOUNT_BLOCKED`**: アカウントが運用者により停止されている(`users.access_status = 'blocked'`)。運用者に確認する

### JWT 検証エラー

- **トークン期限切れ**: ブラウザの Cookie をクリアして再ログイン
- **JWKS 取得失敗**: `cloudflared` が正常に動作しているか確認。`cloudflared tunnel info tatsumaki-local` で状態を確認

### Tunnel に接続できない

- `cloudflared tunnel run` が起動しているか確認
- `~/.cloudflared/config.yml` の `hostname` と DNS 設定が一致しているか確認
- `localhost:8787` でアプリが起動しているか確認

### Cookie / ドメイン問題

- Cloudflare Access の JWT は Access が管理するドメインの Cookie に設定される
- ローカルの `localhost` では Cookie が設定されないため、必ず Tunnel 経由のホスト名でアクセスする

---

## 注意事項

- **この手順はローカル開発環境専用です。** CI/CD パイプラインや本番デプロイには影響しません
- `cloudflared` の設定ファイル（`~/.cloudflared/`）はローカルマシンにのみ存在します
- `.dev.vars` は `.gitignore` に含まれているため、リポジトリにコミットされません
- Named Tunnel のクレデンシャルは個人の Cloudflare アカウントに紐づきます
