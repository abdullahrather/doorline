-- +goose Up
-- At most this many of a ticket type per buyer (email address), over all their orders for the event.
ALTER TABLE ticket_types ADD COLUMN max_per_buyer integer CHECK (max_per_buyer > 0);

-- +goose Down
ALTER TABLE ticket_types DROP COLUMN max_per_buyer;
