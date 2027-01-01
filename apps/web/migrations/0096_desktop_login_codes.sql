-- ADR-0023 §9: デスクトップアプリに渡す 1 回限りのコード。コードはハッシュで持つ。
CREATE TABLE desktop_login_codes (
  code_hash TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
