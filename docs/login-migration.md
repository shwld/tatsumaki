# Cloudflare Access から自前のログインへの移行

Access でログインしていた利用者を、Google(公式ホスト版とセルフホスト)またはメールのコード(セルフホスト)で同じアカウントに入れるようにする手順。方針は [ADR-0023](adr/adr-0023-self-hosted-authentication.md) の §7。

以下の SQL は次の形で実行する。

```bash
bun run wrangler d1 execute <prefix>-db --remote --command "<SQL>"
```

## 順序

1. migration を適用して deploy する。Access でアクセスした利用者の `users.id` と Access が証明したメールが `access_identities` に残る。
2. 利用者がひととおりアクセスするまで待つ。記録がない利用者が Google かメールのコードで入ると、新しい利用者になる。
3. `AUTH_SECRET` とログイン手段を設定する(設定方法は [self-hosting の参照](../.agents/skills/self-hosting-setup/references/cloudflare-cf.md))。
4. [移行の状況](#移行の状況)を確かめ、残った利用者に案内するか、運用者が結び付ける。
5. [Access の受け付けを切る](#access-の受け付けを切る)。

## 利用者が自分で移る方法

| 利用者 | 方法 |
| --- | --- |
| Access と同じ `@gmail.com` の Google を使う | そのまま Google でログインする |
| メールのコードを使う(セルフホスト) | Access と同じメールでログインする |
| Google Workspace、または Access と違うアドレスの Google を使う | 移行期間中に Access でログインし、アカウント画面の「Google でも入れるようにする」から追加する |

プロフィールのメール(`users.email`)は本人が自由に書き換えられるので、照合に使わない。

Google かメールのコードで入れないときは、理由が画面に出て、Worker のログに利用者 ID と Google の `sub` が残る(メールアドレスは残さない)。

| ログの文言 | 意味 |
| --- | --- |
| `Refused a sign-in that needs linking` | そのメールの利用者はいるが、自動では結び付けない。本人が画面から追加するか、運用者が結び付ける |
| `Refused a sign-in that matches several users` | 同じ Access のメールの利用者が複数いる。運用者が本人に確認して結び付ける |

## 移行の状況

Google が結び付いていない利用者の一覧。公式ホスト版では、これが Access でしか入れない利用者である。

```sql
SELECT u.id, u.email, a.email AS access_email, datetime(a.last_seen_at / 1000, 'unixepoch') AS last_access
FROM users u
LEFT JOIN access_identities a ON a.user_id = u.id
WHERE NOT EXISTS (SELECT 1 FROM auth_accounts g WHERE g.user_id = u.id AND g.provider_id = 'google');
```

メールのコードを使うセルフホストでは、自前のログインの記録がない利用者が、まだ移っていない。

```sql
SELECT u.id, u.email, a.email AS access_email
FROM users u
LEFT JOIN access_identities a ON a.user_id = u.id
WHERE NOT EXISTS (SELECT 1 FROM auth_users l WHERE l.id = u.id);
```

件数だけを見るときは、`SELECT` の列を `COUNT(*)` にする。

## 運用者による結び付け

### 本人確認

依頼者が、対象のアカウントの持ち主であることを先に確かめる。アカウントに登録されたプロフィールのメールは本人確認に使わない。次のどれかで確かめる。

- 招待した人やプロジェクトの owner など、依頼者を知っている人を通して確認する
- 支払いの記録など、本人しか示せない情報を照合する
- Access の記録にあるメールアドレス宛てに連絡し、返信を受け取る

アドレスが別の人に再割り当てされたと分かったアカウントは、結び付ける前に `access_status` を `blocked` にする。

### 依頼者のメールを登録する(Access を使ったことがない利用者)

`@gmail.com` の Google かメールのコードを使う場合は、これだけで次のログインから結び付く。

```sql
INSERT INTO access_identities (user_id, email, last_seen_at)
VALUES ('<users.id>', lower('<確認したメール>'), unixepoch() * 1000)
ON CONFLICT(user_id) DO UPDATE SET email = excluded.email, last_seen_at = excluded.last_seen_at;
```

### Google の `sub` を指定して結び付ける

Workspace のアドレスなどは `sub` を指定する。`sub` は、依頼者に一度 Google でのログインを試してもらい、`Refused a sign-in that needs linking` のログから取る。Access の記録がない利用者は、先に上の SQL でメールを登録する。

```sql
INSERT OR IGNORE INTO auth_users (id, name, email, email_verified, created_at, updated_at)
SELECT id, '', lower('<確認したメール>'), 1, unixepoch() * 1000, unixepoch() * 1000
FROM users WHERE id = '<users.id>';

INSERT INTO auth_accounts (id, user_id, account_id, provider_id, created_at, updated_at)
SELECT lower(hex(randomblob(16))), id, '<sub>', 'google', unixepoch() * 1000, unixepoch() * 1000
FROM auth_users WHERE id = '<users.id>';
```

2 つ目の文が 0 行なら、そのメールを別の利用者のログインが使っている。`SELECT id FROM auth_users WHERE email = lower('<確認したメール>')` で調べる。その ID の行が `users` になければ(登録を終えていない)、`DELETE FROM auth_users WHERE id = '<その ID>'` してやり直す。`users` にあれば、依頼者が誤って作った新しいアカウントである。どちらを残すか本人に確認し、不要な方を本人がアカウント画面から削除してから結び付ける。

`UNIQUE constraint failed` になる場合は、その `sub` が別の利用者に結び付いている。

## Access の受け付けを切る

Worker の変数 `ACCESS_SIGN_IN` を `false` にする。Access の JWT で利用者を認証しなくなり、アカウント画面の追加の行も出なくなる。[移行の状況](#移行の状況)に残った利用者は、運用者が結び付けるまでログインできない。

戻すときは、`ACCESS_SIGN_IN` を削除するか `true` にする。利用者のデータと `users.id` は変わらないので、Access でそのまま入れる。

本番の Access application を外す手順は、この切り替えのあとに行う。外すと Access の JWT が付かないので、戻すには application も戻す。
