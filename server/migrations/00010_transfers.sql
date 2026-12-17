-- +goose Up
-- A ticket sent to someone else belongs to them: they open it with the token in their link, which
-- only its hash is kept of. Sending it raises its version, so codes from before stop working.
ALTER TABLE tickets ADD COLUMN holder_name text;
ALTER TABLE tickets ADD COLUMN holder_email text;
ALTER TABLE tickets ADD COLUMN holder_locale text;
ALTER TABLE tickets ADD COLUMN holder_token_hash bytea UNIQUE;
ALTER TABLE tickets ADD CONSTRAINT tickets_holder CHECK (
    (holder_token_hash IS NULL) = (holder_email IS NULL) AND (holder_email IS NULL) = (holder_name IS NULL)
    AND (holder_email IS NULL) = (holder_locale IS NULL));

-- +goose Down
ALTER TABLE tickets DROP CONSTRAINT tickets_holder;
ALTER TABLE tickets DROP COLUMN holder_token_hash;
ALTER TABLE tickets DROP COLUMN holder_locale;
ALTER TABLE tickets DROP COLUMN holder_email;
ALTER TABLE tickets DROP COLUMN holder_name;
