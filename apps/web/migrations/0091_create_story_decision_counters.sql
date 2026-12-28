-- Decision numbers must never be handed out twice: an agent keeps a number
-- between runs, and deleting a story removes its decisions. The last number is
-- therefore kept per project, apart from the decisions themselves.
CREATE TABLE story_decision_counters (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  last_number INTEGER NOT NULL
);

INSERT INTO story_decision_counters (project_id, last_number)
  SELECT project_id, MAX(number) FROM story_decisions GROUP BY project_id;
