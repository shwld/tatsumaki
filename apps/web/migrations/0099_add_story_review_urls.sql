-- Where the work of a story is reviewed, such as GitHub pull requests.
CREATE TABLE story_review_urls (
  id TEXT PRIMARY KEY,
  story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  url TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX story_review_urls_story_url ON story_review_urls (story_id, url);
