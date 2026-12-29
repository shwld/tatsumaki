-- ADR-0022: 'humans_only' lets only the web app move a story to Accepted.
ALTER TABLE projects ADD COLUMN acceptance_policy TEXT NOT NULL DEFAULT 'anyone'
  CHECK (acceptance_policy IN ('anyone', 'humans_only'));
