-- +goose Up
-- Each event signs its tickets' QR codes with an Ed25519 key made from this 32-byte seed, so a
-- scanner holding only the event's public key can tell a real ticket from a forged one offline.
-- The seed is kept here in the database, unencrypted, for now.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
ALTER TABLE events ADD COLUMN ticket_key_seed bytea NOT NULL DEFAULT gen_random_bytes(32) CHECK (length(ticket_key_seed) = 32);

-- One ticket per admission, issued when its order is confirmed. A full refund cancels the order's
-- tickets. version goes up when a ticket changes hands, so codes signed for an older version stop working.
CREATE TABLE tickets (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    order_id uuid NOT NULL REFERENCES orders ON DELETE CASCADE,
    event_id uuid NOT NULL REFERENCES events,
    ticket_type_id uuid NOT NULL REFERENCES ticket_types,
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    status text NOT NULL DEFAULT 'valid' CHECK (status IN ('valid', 'cancelled')),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tickets_order_id ON tickets (order_id);
CREATE INDEX tickets_event_id ON tickets (event_id);

-- Orders confirmed before tickets existed get theirs now.
INSERT INTO tickets (order_id, event_id, ticket_type_id)
SELECT orders.id, orders.event_id, order_items.ticket_type_id
FROM orders
JOIN order_items ON order_items.order_id = orders.id
CROSS JOIN generate_series(1, order_items.quantity)
WHERE orders.status = 'confirmed'
ORDER BY orders.id, order_items.ticket_type_id;

-- +goose Down
DROP TABLE tickets;
ALTER TABLE events DROP COLUMN ticket_key_seed;
