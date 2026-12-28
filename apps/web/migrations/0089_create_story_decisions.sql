CREATE TABLE story_decisions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'answered', 'acknowledged', 'cancelled')),
  question TEXT NOT NULL,
  context TEXT NOT NULL DEFAULT '',
  form_json TEXT NOT NULL,
  answer_json TEXT,
  answered_by_user_id TEXT,
  answered_at TEXT,
  requested_by_user_id TEXT,
  agent_name TEXT,
  actor_channel TEXT,
  acknowledged_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (project_id, number)
);

CREATE INDEX idx_story_decisions_project_status_created
  ON story_decisions(project_id, status, created_at);
CREATE INDEX idx_story_decisions_story_status
  ON story_decisions(story_id, status);
