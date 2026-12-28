-- status_changed_at has second precision, so it cannot tell that a story left a
-- status and came back within one second. This counter can.
ALTER TABLE stories ADD COLUMN status_revision INTEGER NOT NULL DEFAULT 0;

CREATE TRIGGER trg_stories_status_revision
AFTER UPDATE OF status ON stories
WHEN OLD.status IS NOT NEW.status
BEGIN
  UPDATE stories SET status_revision = status_revision + 1 WHERE id = NEW.id;
END;
