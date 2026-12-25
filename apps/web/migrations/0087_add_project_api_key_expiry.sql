-- NULL means no expiry: keys issued before this column keep working.
ALTER TABLE project_api_keys ADD COLUMN expires_at text;
