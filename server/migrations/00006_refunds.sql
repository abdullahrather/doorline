-- +goose Up
-- How much of an order's payment went back, in minor units. Once all of it has, the order is
-- refunded and its tickets are free again.
ALTER TABLE orders ADD COLUMN refunded_minor bigint NOT NULL DEFAULT 0;
UPDATE orders SET refunded_minor = total_minor WHERE status = 'refunded';
ALTER TABLE orders ADD CONSTRAINT orders_refunded_minor CHECK (refunded_minor BETWEEN 0 AND total_minor);

-- +goose Down
ALTER TABLE orders DROP COLUMN refunded_minor;
