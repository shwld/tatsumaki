-- How many times the decision has been answered, so that an agent cannot mark
-- an answer as received that it has not read.
ALTER TABLE story_decisions ADD COLUMN answer_revision INTEGER NOT NULL DEFAULT 0;
