ALTER TABLE project_creation_requests ADD COLUMN invitation_digest TEXT;
CREATE UNIQUE INDEX project_creation_requests_active_invitation
ON project_creation_requests(requester_user_id, invitation_digest)
WHERE invitation_digest IS NOT NULL AND stalled_reason IS NULL;
