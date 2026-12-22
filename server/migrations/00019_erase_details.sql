-- +goose Up
-- Someone who deletes their account keeps their tickets for events to come, so their details on
-- orders and tickets are marked first and erased (made empty) once the event has ended.
ALTER TABLE orders ADD COLUMN erase_details boolean NOT NULL DEFAULT false;
ALTER TABLE tickets ADD COLUMN erase_holder boolean NOT NULL DEFAULT false;
CREATE INDEX orders_erase_details ON orders (event_id) WHERE erase_details;
CREATE INDEX tickets_erase_holder ON tickets (event_id) WHERE erase_holder;

-- +goose Down
ALTER TABLE tickets DROP COLUMN erase_holder;
ALTER TABLE orders DROP COLUMN erase_details;
