-- +goose Up
-- With a rate, buyers wait in the event's queue and this many a minute are let in to order.
ALTER TABLE events ADD COLUMN admit_per_minute integer CHECK (admit_per_minute BETWEEN 1 AND 100000);

-- +goose Down
ALTER TABLE events DROP COLUMN admit_per_minute;
