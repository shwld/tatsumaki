-- ADR-0023: Better Auth の表。users とは別に持ち、auth_users.id = users.id とする。
CREATE TABLE auth_users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  email_verified INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE auth_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_auth_sessions_user_id ON auth_sessions(user_id);

CREATE TABLE auth_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  access_token TEXT,
  refresh_token TEXT,
  id_token TEXT,
  access_token_expires_at INTEGER,
  refresh_token_expires_at INTEGER,
  scope TEXT,
  password TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_auth_accounts_user_id ON auth_accounts(user_id);
CREATE UNIQUE INDEX idx_auth_accounts_provider ON auth_accounts(provider_id, account_id);

CREATE TABLE auth_verifications (
  id TEXT PRIMARY KEY,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_auth_verifications_identifier ON auth_verifications(identifier);

CREATE TABLE auth_rate_limits (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  count INTEGER NOT NULL,
  last_request INTEGER NOT NULL
);

-- アカウント削除では、ログインの記録も消す(sessions と accounts は cascade)。
CREATE TRIGGER trg_users_delete_auth AFTER DELETE ON users
BEGIN
  DELETE FROM auth_users WHERE id = OLD.id;
END;

-- 停止した利用者のセッションは残さない。
CREATE TRIGGER trg_users_blocked_sessions AFTER UPDATE OF access_status ON users
WHEN NEW.access_status = 'blocked'
BEGIN
  DELETE FROM auth_sessions WHERE user_id = NEW.id;
END;
