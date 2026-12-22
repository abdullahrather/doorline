-- +goose Up
-- With TICKET_KEY_SECRET set, the server keeps ticket_key_seed sealed with AES-256-GCM: a 12-byte
-- nonce, the 32-byte seed encrypted, and a 16-byte tag. It seals the seeds from before at start-up.
ALTER TABLE events DROP CONSTRAINT events_ticket_key_seed_check;
ALTER TABLE events ADD CONSTRAINT events_ticket_key_seed_check CHECK (length(ticket_key_seed) IN (32, 60));

-- +goose Down
-- Fails while there are sealed seeds: without them no ticket could be checked.
ALTER TABLE events DROP CONSTRAINT events_ticket_key_seed_check;
ALTER TABLE events ADD CONSTRAINT events_ticket_key_seed_check CHECK (length(ticket_key_seed) = 32);
