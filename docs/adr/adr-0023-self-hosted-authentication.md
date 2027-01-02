# ADR-0023: Cloudflare Access に代えて自前の認証を持つ

## Metadata

- **status**: proposed
- **deciders**: shwld
- **date**: 2027-01-01
- **supersedes**: ADR-0011 の「Registration」のうち、認証を Cloudflare Access のメール OTP に限る決定
- **superseded_by**:
- **enforcement**: manual

## Context

アプリのログインは Cloudflare Access のメール OTP だけで、利用者は Access JWT の `sub` で決まる(`users.id = sub`、`apps/web/src/presentation/middleware/access-auth.ts`)。Access の無料枠は 50 人で、超えると 1 人月 7 ドルかかるため、誰でも登録できる公開サービスには使えない。

2027-01-01 に shwld が次を決めた。本 ADR はこれを前提にする。

- 認証は自前で持つ。OSS なので外部の認証サービス(Clerk、Auth0 など)は使わない。
- 本番(公式ホスト版)は Google ログインだけにする。セルフホストは設定で Google とメールのコードを選べる。
- メールの送信は差し替えられるようにする。本番相当では Cloudflare Email Service(本番は Workers の有料プラン)、開発ではログに出す。
- Better Auth のような OSS ライブラリを使う方向で、採否と Workers + D1 との相性を調べて決める。
- 既存の利用者は、初めて Google で入ったときにメールアドレスで今のアカウントへ結び付ける。移行期間は Access と両方を受け付け、全員が移ったら本番の Access を外す。
- ステージングとプレビューは Access を残し、関係者だけが見られるままにする。

## Decision

### 1. ライブラリは Better Auth を使う

`better-auth` 1.7.32 以上を版を固定して使う。自前で書くと、OAuth の state と PKCE、ID トークンの検証、コードの試行回数、セッションの失効を自分たちで保守することになる。Better Auth はこれらと Google、email OTP を標準で持つ(MIT ライセンス)。

2027-01-01 に、リポジトリの外で Miniflare(ローカルの D1、`compatibility_date = "2025-03-05"`)を使って次を確かめた。

| 確認したこと | 結果 |
| --- | --- |
| `nodejs_compat` なし、または `nodejs_als` のみ | 起動に失敗する(`No such module "node:crypto"`) |
| `nodejs_compat` あり | 起動し、D1 と drizzle adapter でメールのコードによる登録とログインが動く |
| `id` を Access の `sub` にした行を先に入れて、同じメールでログイン | 同じ `id` のままログインする |
| Google ログインの開始 | Google の認可 URL(PKCE S256)を返す。コールバックは確かめていない |
| cookie | `__Host-` 接頭辞、`Secure`、`HttpOnly`、`SameSite=Lax` で出せる |

- 依存の大きさ: Better Auth と drizzle-orm を含む最小の Worker は、minify と gzip の後で約 240 KB だった。drizzle-orm は既に依存にある。Better Auth の drizzle-orm の peer dependency は `^0.45.2` 以上で、`bun.lock` の版は満たしている。
- メンテナンス: 2026 年 12 月まで月に複数回リリースされている。
- 脆弱性: 公開されている勧告は多く、2026-11-03 には 12 件をまとめて修正した。email OTP の試行回数を並行リクエストで超えられる問題と、未確認のメールを確認済みと扱う問題を含む(1.7.16 で修正)。Better Auth の更新は、セキュリティリリースを優先して取り込む。

### 2. Workers の設定

- `compatibility_flags` に `nodejs_compat` を足す。対象は `wrangler.toml`、`wrangler.dev.toml`、`wrangler.test.toml`、`cloudflare.config.ts`。互換日付 2026-08-04 以降は既定で有効になるが、日付は本 ADR では変えない。
- この互換日付では `process.env` に変数と secret が入らないため、`secret`、`baseURL`、Google の client ID と secret は binding から明示して渡す。
- 追加する設定は `AUTH_SECRET`(secret)、`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`(secret)、`AUTH_METHODS`、`AUTH_ALLOWED_EMAILS`、`ACCESS_SIGN_IN`、`EMAIL_FROM` と `send_email` binding `EMAIL`。
- Better Auth の telemetry は無効にする。

### 3. 利用者の識別

- `users` テーブルと `users.id` は変えない。
- Better Auth の表は別に作る(`auth_users`、`auth_accounts`、`auth_sessions`、`auth_verifications`、`auth_rate_limits`)。列の型(時刻は整数)と必須列が `users` と違うためである。また Better Auth は初回ログインで利用者の行を作るので、`users` を対応づけると「オンボーディングの前に `users` 行を作らない」(ADR-0011)が崩れる。
- `auth_users.id` と `users.id` は同じ値にする。オンボーディングは、ログイン中の `auth_users.id` を `id` にして `users` 行を作る。
- ログイン手段ごとの識別子は次のとおり。Google の `sub` は `auth_accounts`、確認済みのメールは `auth_users.email`、移行期間の Access の `sub` は後述の `access_identities` に持つ。
- 新しい利用者の ID は `crypto.randomUUID()` で作る。既存の利用者の ID は Access の `sub` のままにする。
- Google の access token と refresh token は使わないので、保存しない。

### 4. セッションと Hono への組み込み

- セッションは D1 に置く。KV は原子的な更新ができず、Better Auth の secondary storage の条件を満たさない。失効をすぐ反映するため、cookie cache は使わない。認証済みのリクエストは D1 を読む。
- cookie は `__Host-tm_session` とする。`Domain` を付けないので本体の host だけに届き、Artifact を配信する別 site(ADR-0012)には届かない。`Secure`、`HttpOnly`、`SameSite=Lax`。有効期限は 30 日で、使っていれば 1 日ごとに延長する。Better Auth は `useSecureCookies` を有効にすると名前の前に `__Secure-` を足すため、無効にして属性を明示する。
- 書き込みは既存の `rejectCrossOriginWrites`(ADR-0021)と WebSocket の Origin 確認で守る。
- ハンドラーは `/api/identity/*` に置く。`/api/auth/*` は既存の利用者 API が使っている。`protectedApi` の認証より前に登録する。
- インスタンスは、`env` と origin ごとに isolate 内で使い回す。D1 の binding は接続を保持しないので、module scope に置いても問題ない。`baseURL` は、既存の `createOAuthProvider` と同じくリクエストの origin から決める。
- `@cloudflare/workers-oauth-provider` はそのまま使う。`/oauth/authorize` の利用者の確認をセッションに替え、未ログインなら同一 origin の戻り先を付けて `/login` に送る。CLI と MCP の Bearer トークン、project API key は変わらない。
- ログアウトはセッションの行を削除する。アカウント削除は `users` に加えて `auth_*` と `access_identities` の行も削除する。
- `blocked` は今までどおり `requireAppEntitlement` がリクエストごとに拒否する。運用者は停止するときに `auth_sessions` の行も削除する。
- オンボーディングしないまま残った `auth_users` の行は、定期処理で削除する。

### 5. ログイン手段の設定

- `AUTH_METHODS` は `google`、`email_code` をカンマで並べる。セルフホストの既定は `email_code`。
- 公式ホスト版(`isHostedDeployment`)は、変数にかかわらず Google だけにする。ステージングとプレビューは同じ deploy 設定を通るので、それらの deploy だけが `AUTH_NONPRODUCTION=true` を設定してメールのコードを許可する。本番の Worker には設定しない(既存の `ONBOARDING_CHALLENGE_BYPASS` と同じ扱い)。
- セルフホストでは、Access を外すと、メールを受け取れる人なら誰でも登録できてしまう。そこで、新規登録は `AUTH_ALLOWED_EMAILS`(アドレスまたは `@ドメイン`)に一致するメールと、有効な招待を持つ人に限る。未設定なら招待以外は登録できない。公式ホスト版はこの制限を使わない。
- Google は `email_verified` が真のときだけ受け付ける。偽なら利用者を作らない。
- 初回ログイン後のオンボーディング(Turnstile と規約の同意、ADR-0011)は変えない。

### 6. メールのコード

- 送信は application 層の port にし、アダプタを 2 つ持つ。Cloudflare Email Service(`send_email` binding)と、開発用のログ出力である。ログ出力は、公式ホスト版では起動を拒否する。送信に失敗したらログインを失敗にする。
- コードは 6 桁、有効期限 5 分、試行 3 回まで。D1 にはハッシュで保存する(`storeOTP: "hashed"`。既定は平文)。
- レート制限は、メールごと(60 秒に 1 回、1 時間に 5 回)と IP ごと(1 時間に 20 回)。Better Auth の既定の保存先はメモリで Workers では効かないため、D1 に置く。IP は `cf-connecting-ip` だけを読む。
- Email Service の Email Sending は beta で、送信元のドメインは Cloudflare DNS が必要である。Workers の無料プランは、アカウントで確認済みの宛先にしか送れない。有料プランは月 3,000 通を含み、超過は 1,000 通あたり 0.35 ドル。

### 7. 既存の利用者の結び付け

`users.email` は本人が `PATCH /api/auth/me` で自由に書き換えられ、確認されていない。照合に使う値は、結び付けの story で shwld に確認して確定する。

| 案 | 内容 | 評価 |
| --- | --- | --- |
| A(推奨) | Access JWT が証明したメールだけで照合する | 本人がメールを受け取れたことが確認済み。移行前にメールを記録する手順が要る |
| B | `users.email` でも照合する | 他人のアドレスを書いた利用者のアカウントに、そのアドレスの持ち主が入る。採らない |
| C | 自動では結び付けず、Access で入った画面から本人が Google を追加する | 最も安全だが、初回の Google ログインで結び付けるという決定に合わない |

#### 暗黙のアカウントリンクは無効にする

`account.accountLinking.disableImplicitLinking: true` を設定する。Better Auth の標準では、メールが一致して `email_verified` が真なら、既に別の Google `sub` を持つ利用者にも新しい `sub` が結び付く。アドレスが別の人に再割り当てされると、その人が元の利用者のプロジェクトと課金の権限を得る。無効にすると、メールが一致するだけの Google ログインは `account_not_linked` で拒否される。

移行の結び付けは、自分たちのコードで明示的に行う。次をすべて満たすときだけ、`auth_accounts` の行を 1 つの文で(条件の確認と挿入を分けずに)作る。

- その利用者に Google の `sub` がまだ 1 つも結び付いていない。
- 同じ確認済みメールを持つ既存の利用者が 1 人だけである。
- アドレスが再割り当てできないもの(`@gmail.com`)である。それ以外(`hd` がある Google Workspace を含む)は、Google の判定だけでは旧利用者と同じ人かを区別できない。Access で一度ログインし、その `sub` が対象の `users.id` と一致したときだけ、そのセッションから `linkSocial` で結び付ける。一致しなければ運用者の対応に回す。

Access の `sub` はメールアドレスに対して発行されるため、再割り当て後の持ち主も同じ `sub` を得ることがある([ADR-0011](adr-0011-open-registration-free-plan.md) の Billing identity)。この確認は、今の Access ログインより危険を増やさないが、再割り当てを検出するものではない。再割り当てが分かったアカウントは、運用者が結び付ける前に `blocked` にする。

次の場合は自動で結び付けず、新しい利用者も作らず、本人確認か運用者の対応に回す。

- 同じメールの利用者が複数いる(Access の `sub` が変わった場合)。最後に確認した行を自動で選ばない。
- 利用者に別の Google `sub` が結び付いている。
- アドレスの再割り当てが疑われる。

ログイン済みの本人が `linkSocial` で Google を追加する操作は、本人の明示的な操作なので許可する。

メールのコードは、今そのアドレスで受信できる証明で、Access の一回限りのコードと同じ強さである。Access が証明したメールが一致する利用者が 1 人なら、アドレスの種類によらずその利用者の ID でログインする。

結び付けの書き込みは、照合した利用者が停止されておらず、そのメールの唯一の利用者のままであることを、同じトランザクションで確かめる。`auth_users.email` は招待などの認可に使うので、結び付いた Google でログインするたびに、今回確認できたアドレスに合わせる(追加の操作では変えない)。そのアドレスを別の利用者が使っていれば拒否する。

#### 案 A の手順

1. Access がまだ全体を保護している段階で、`access_identities`(`users.id`、Access が証明したメール、最終確認日時)の記録を先に出荷する。
2. 記録を元に、メールが 1 人に定まる利用者の `auth_users`(`id = users.id`、`emailVerified = true`)を作る。
3. その利用者の初回の Google ログインで、上の条件を確認して結び付ける。実装は Google provider の `getUserInfo` を包んで行う想定で、動作は結び付けの story で確かめる。
4. `@gmail.com` 以外の利用者と、記録がない利用者は、Access で一度ログインすれば `sub` で結び付く(次節)。

### 8. 移行期間

Access は保護しているパスにだけ `Cf-Access-Jwt-Assertion` を付ける。そこで移行期間は、アプリのすべてのリクエストで Access JWT を受け付けるのではなく、Access を通る入口を 1 つ残す。

- `ACCESS_SIGN_IN=true` のとき、`/api/identity/access` が Access JWT を検証し、`sub` の利用者のセッションを発行する。`sub` の利用者がおらず、同じメールの利用者がいる場合は、メールだけで自動では結び付けず、本人確認か運用者の対応に回す。どちらもいなければ新規登録になる。
- 本番の Access application は、アプリ全体からこのパスだけに絞る。以後の認証はすべてセッションで行う。
- 全員が移ったら `ACCESS_SIGN_IN` を外し、本番の Access application を削除する。

切り替えの順序は、(1) メールの記録、(2) 自前の認証の出荷、(3) Access の保護範囲を入口のパスに縮小、(4) Access の削除とする。(3) の前に、自由登録の公開面の確認(`docs/hosted-access-rollout.md`)をやり直す。

### 9. デスクトップアプリ

Google は 2021-09-30 から、埋め込みブラウザ(webview)での OAuth を `disallowed_useragent` で拒否している。Electron の画面内の Google ログインはできない前提にし、システムのブラウザでログインする。

1. アプリは verifier を作り、`127.0.0.1` の空きポートで待ち受け、challenge と state を付けてブラウザで開く。
2. ブラウザでログインし、利用者が確認画面で承認すると、サーバーは challenge に結び付いた 1 回限りのコード(60 秒)を発行し、loopback に戻す。
3. アプリはコードと verifier を自分の session から送り、その画面用のセッション cookie を受け取る。

カスタム URI scheme は他のアプリが横取りできるので使わない。`@better-auth/electron` はカスタム URI scheme を使うため採らない。セルフホストのメールのコードは、画面内でそのまま使える。

### 10. ステージングとプレビュー

- Access は外側の囲いとして残し、アプリのログインは自前の認証にする。アプリは Access JWT を利用者の識別に使わない。
- メールのコードを有効にし、Email Service で送る。エージェントがプレビューを確認できるように、エージェント用の受信アドレスを宛先にする。デプロイした環境ではコードをログに出さない。
- プレビューの host はデプロイごとに変わり、Google の redirect URI に登録できないので、プレビューでは Google を使わない。

### 11. テストと開発

- 単体テストと結合テストは、Better Auth の `testUtils` plugin でセッションを作る。plugin はテストの構成だけに入れる。
- E2E は、ローカルのログ出力アダプタからコードを読んでログインする。
- `DEV_AUTH_EMAIL` は、そのメールのセッションを作る形に置き換える。公式ホスト版では値があっても無効にする。

## Consequences

- 利用者数に比例する Access の費用がなくなる。
- 認証の安全性は自分たちの責任になる。Better Auth のセキュリティリリースの追従、`AUTH_SECRET` と Google の secret の管理、レート制限の監視が増える。
- 認証済みのリクエストごとに D1 の読み取りが増える。
- `nodejs_compat` が全環境で必要になる。
- セルフホストの利用者は、更新時に `AUTH_SECRET`、ログイン手段、`AUTH_ALLOWED_EMAILS` の設定が必要になる。
- 移行が終わるまで、本番には Access とセッションの 2 つの入口がある。

## 出典

すべて 2027-01-01 に確認した。

- Better Auth の Cloudflare ガイド: https://better-auth.com/docs/guides/cloudflare
- Better Auth の email OTP: https://better-auth.com/docs/plugins/email-otp
- Better Auth のレート制限: https://better-auth.com/docs/concepts/rate-limit
- Better Auth の勧告: https://github.com/better-auth/better-auth/security/advisories
- Better Auth の 2026-11-03 のセキュリティリリース: https://better-auth.com/blog/security-release-2026-11-03
- Cloudflare Email Service の Workers API: https://developers.cloudflare.com/email-service/api/send-emails/workers-api/
- Cloudflare Email Service の料金: https://developers.cloudflare.com/email-service/platform/pricing/
- Cloudflare Email Service の文書全体(beta、Cloudflare DNS の条件): https://developers.cloudflare.com/email-service/llms-full.txt
- Cloudflare Access のパス単位の保護: https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/
- Google の埋め込みブラウザでの OAuth 停止: https://developers.googleblog.com/en/upcoming-security-changes-to-googles-oauth-20-authorization-endpoint-in-embedded-webviews/
- Google のデスクトップアプリ向け OAuth: https://developers.google.com/identity/protocols/oauth2/native-app
- Google の ID トークン検証(メールの扱い): https://developers.google.com/identity/gsi/web/guides/verify-google-id-token

## Amendment 2027-01-02 (story #613)

Electron のデスクトップアプリは破棄した。「9. デスクトップアプリ」の決定は、破棄したアプリを対象にしたものである。通知と要判断への回答に絞った新しいアプリ(Android と Mac)のログイン方式は、その設計で改めて決める。
