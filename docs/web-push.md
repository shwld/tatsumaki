# Web Push の設定と運用

要判断が出たとき、アカウント画面で「このブラウザに通知する」を押したブラウザに通知する(ADR-0022)。VAPID の鍵を設定していない環境では、通知の機能を出さない。

## 設定する値

| 名前 | 種類 | 内容 |
| --- | --- | --- |
| `VAPID_PUBLIC_KEY` | 変数(secret でもよい) | 公開鍵。P-256 の非圧縮点(65 バイト)の base64url |
| `VAPID_PRIVATE_KEY` | secret | 秘密鍵。32 バイトの base64url |
| `VAPID_SUBJECT` | 変数(任意) | 配信サービスからの連絡先。`mailto:` か `https://` の URL。無ければアプリの origin |

鍵は 2 つそろったときだけ使う。環境(ステージング、本番、セルフホスト)ごとに別の鍵を作る。

## 鍵の作り方

Node.js で次を実行する。出力の秘密鍵はリポジトリ、Issue、チャットに貼らない。

```bash
node -e 'const {generateKeyPairSync}=require("crypto");const k=generateKeyPairSync("ec",{namedCurve:"P-256"}).privateKey.export({format:"jwk"});console.log("VAPID_PUBLIC_KEY="+Buffer.concat([Buffer.from([4]),Buffer.from(k.x,"base64url"),Buffer.from(k.y,"base64url")]).toString("base64url"));console.log("VAPID_PRIVATE_KEY="+k.d)'
```

## 入れ方

- **Cloudflare のダッシュボード(公式ホスト版のステージングと本番):** 対象の Worker の Settings → Variables and Secrets に追加して deploy する。
- **`cf` で構築したセルフホスト:** deploy の設定に無い変数は次の deploy で残らないことがあるので、公開鍵も secret として登録する。

  ```bash
  cf workers secrets bulk-edit --worker <PREFIX> --secrets '{"VAPID_PUBLIC_KEY":{"type":"secret_text","name":"VAPID_PUBLIC_KEY","text":"<公開鍵>"},"VAPID_PRIVATE_KEY":{"type":"secret_text","name":"VAPID_PRIVATE_KEY","text":"<秘密鍵>"}}'
  ```

- **`wrangler.toml` で deploy する環境:** `apps/web` で `bunx wrangler secret put VAPID_PUBLIC_KEY` と `bunx wrangler secret put VAPID_PRIVATE_KEY` を実行する。
- **ローカル開発:** `apps/web/.dev.vars` に書く。

DB の migration `0100_create_push_subscriptions.sql` を適用してから deploy する。

## 確認

1. アカウント画面で「このブラウザに通知する」を押し、ブラウザの許可を与える。
2. そのプロジェクトで要判断を作る。
3. タブを閉じた状態でも通知が届き、押すとストーリーが開くことを確かめる。

macOS では、システム設定の「通知」でブラウザの通知も許可しておく。

## 運用

- **鍵を入れ替える:** 購読は古い公開鍵に結び付いているので、入れ替えると届かなくなる。利用者はアカウント画面で一度オフにしてオンにし直す。漏えいがなければ入れ替えない。
- **届かないとき:** Worker のログの `Push service refused a notification`(状態コード付き)と `Failed to send a push notification` を調べる。endpoint と鍵はログに出さない。
- **消える購読:** 配信サービスが 404 か 410 を返した購読、オフにしたブラウザ、そのブラウザでのログアウト、同じブラウザで別の利用者がログインしたとき、アカウントの削除。1 人あたり新しい 10 件まで残す。
- **別の利用者がログイン中のブラウザに届いたとき:** 配信サービスが預かっていた通知が後から届いても、`public/push-sw.js` がログイン中の利用者を確かめ、宛先と違えば件名と質問を出さず「要判断があります」だけを表示する。確かめられないとき(ログインの失効中、オフライン)は、そのまま表示する。
- **受け付ける配信サービス:** Chrome(`fcm.googleapis.com`、非 Stable 版の `jmt17.google.com`)、Firefox(`updates.push.services.mozilla.com`)、Safari(`*.push.apple.com`)、Edge(`*.notify.windows.com`)。増やすときは `apps/web/src/domain/entities/push-subscription.ts` を変える。
