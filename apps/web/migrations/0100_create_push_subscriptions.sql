-- ADR-0022: 要判断の Web Push の宛先。ブラウザごとに 1 行。
CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  -- ログアウトで消すときの目印。登録し直すたびに変わる。
  id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_push_subscriptions_user_id ON push_subscriptions(user_id);
