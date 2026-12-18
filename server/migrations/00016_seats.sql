-- +goose Up
-- A venue's seat map: sections of seats, each seat with its row and number as printed on the
-- ticket and its place on the map. position keeps the order the organiser drew them in.
CREATE TABLE seat_sections (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    venue_id uuid NOT NULL REFERENCES venues ON DELETE CASCADE,
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (venue_id, name)
);
CREATE TABLE seats (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    section_id uuid NOT NULL REFERENCES seat_sections ON DELETE CASCADE,
    row_label text NOT NULL,
    number text NOT NULL,
    x double precision NOT NULL,
    y double precision NOT NULL,
    kind text NOT NULL CHECK (kind IN ('standard', 'wheelchair', 'companion')),
    position integer NOT NULL,
    UNIQUE (section_id, row_label, number)
);

-- A ticket type with sections is seated: each of its tickets is for one seat in them.
CREATE TABLE ticket_type_sections (
    ticket_type_id uuid NOT NULL REFERENCES ticket_types ON DELETE CASCADE,
    section_id uuid NOT NULL REFERENCES seat_sections,
    PRIMARY KEY (ticket_type_id, section_id)
);
CREATE INDEX ticket_type_sections_section_id ON ticket_type_sections (section_id);

-- The seats an order took. One claim per seat and event, so a seat can never be sold twice. A
-- claim whose order expired or was refunded no longer counts and is deleted when the seat is
-- claimed again.
CREATE TABLE seat_claims (
    event_id uuid NOT NULL REFERENCES events ON DELETE CASCADE,
    seat_id uuid NOT NULL REFERENCES seats,
    order_id uuid NOT NULL REFERENCES orders ON DELETE CASCADE,
    ticket_type_id uuid NOT NULL REFERENCES ticket_types,
    PRIMARY KEY (event_id, seat_id)
);
CREATE INDEX seat_claims_order_id ON seat_claims (order_id);
CREATE INDEX seat_claims_seat_id ON seat_claims (seat_id);

ALTER TABLE tickets ADD COLUMN seat_id uuid REFERENCES seats;
CREATE INDEX tickets_seat_id ON tickets (seat_id);

-- +goose Down
ALTER TABLE tickets DROP COLUMN seat_id;
DROP TABLE seat_claims;
DROP TABLE ticket_type_sections;
DROP TABLE seats;
DROP TABLE seat_sections;
