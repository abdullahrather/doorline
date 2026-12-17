-- +goose Up
-- The receipt email links to the order with a token of its own, made when the order is confirmed,
-- because only the hash of the buyer's first token is kept. Either token opens the order.
ALTER TABLE orders ADD COLUMN receipt_token_hash bytea UNIQUE;

-- +goose Down
ALTER TABLE orders DROP COLUMN receipt_token_hash;
