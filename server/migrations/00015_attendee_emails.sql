-- +goose Up
-- Messages organisers sent to everyone with a ticket, kept as a history.
CREATE TABLE event_messages (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    event_id uuid NOT NULL REFERENCES events ON DELETE CASCADE,
    sent_by uuid REFERENCES users ON DELETE SET NULL,
    subject text NOT NULL,
    body text NOT NULL,
    recipients integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_messages_event_id ON event_messages (event_id, created_at);

-- When the reminder a day before went out; none yet while NULL.
ALTER TABLE events ADD COLUMN reminder_sent_at timestamptz;

-- +goose Down
ALTER TABLE events DROP COLUMN reminder_sent_at;
DROP TABLE event_messages;
