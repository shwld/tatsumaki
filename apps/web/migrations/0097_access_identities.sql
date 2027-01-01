-- ADR-0023 §7: Access が証明したメール。移行の結び付けはこの値だけで照合する。
CREATE TABLE access_identities (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  last_seen_at INTEGER NOT NULL
);
CREATE INDEX idx_access_identities_email ON access_identities(email);
