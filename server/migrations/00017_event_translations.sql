-- +goose Up
-- An event's name and description in the website's languages, shown to visitors instead of the
-- original. source_hash is taken from the original when a version is saved: when it no longer
-- matches, the original has changed since.
CREATE TABLE event_translations (
    event_id uuid NOT NULL REFERENCES events ON DELETE CASCADE,
    language text NOT NULL CHECK (language IN ('en', 'de')),
    name text NOT NULL,
    description text NOT NULL,
    source_hash text NOT NULL,
    PRIMARY KEY (event_id, language)
);

-- +goose Down
DROP TABLE event_translations;
