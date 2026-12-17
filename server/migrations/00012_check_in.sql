-- +goose Up
-- Entrances of an event. One that lists ticket types admits only those (a zone); one that lists
-- none admits every ticket.
CREATE TABLE entrances (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    event_id uuid NOT NULL REFERENCES events ON DELETE CASCADE,
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (event_id, name)
);
CREATE TABLE entrance_ticket_types (
    entrance_id uuid NOT NULL REFERENCES entrances ON DELETE CASCADE,
    ticket_type_id uuid NOT NULL REFERENCES ticket_types ON DELETE CASCADE,
    PRIMARY KEY (entrance_id, ticket_type_id)
);

-- One check-in per ticket. Door devices scan offline and send their scans later, so the scan that
-- happened first wins, even when it arrives after another. seq goes up with every change and is the
-- cursor devices sync from; changes are made under a lock per event, so seq is committed in order.
CREATE SEQUENCE check_in_seq;
CREATE TABLE check_ins (
    ticket_id uuid PRIMARY KEY REFERENCES tickets ON DELETE CASCADE,
    event_id uuid NOT NULL REFERENCES events ON DELETE CASCADE,
    scan_id uuid NOT NULL,
    entrance_id uuid REFERENCES entrances ON DELETE SET NULL,
    device_id text NOT NULL,
    scanned_by uuid REFERENCES users ON DELETE SET NULL,
    scanned_at timestamptz NOT NULL,
    seq bigint NOT NULL DEFAULT nextval('check_in_seq')
);
CREATE INDEX check_ins_event_seq ON check_ins (event_id, seq);

-- +goose Down
DROP TABLE check_ins;
DROP SEQUENCE check_in_seq;
DROP TABLE entrance_ticket_types;
DROP TABLE entrances;
