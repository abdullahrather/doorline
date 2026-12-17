-- +goose Up
-- A paid order's Stripe PaymentIntent. A payment that arrives after the hold ran out, when the
-- tickets are gone, is refunded and the order marked refunded.
ALTER TABLE orders ADD COLUMN payment_intent_id text UNIQUE;
ALTER TABLE orders DROP CONSTRAINT orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN ('pending', 'confirmed', 'refunded'));

-- Stripe sends an event again until it gets an answer; each one is handled once.
CREATE TABLE stripe_events (
    id text PRIMARY KEY,
    type text NOT NULL,
    received_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE stripe_events;
ALTER TABLE orders DROP CONSTRAINT orders_status_check;
ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN ('pending', 'confirmed'));
ALTER TABLE orders DROP COLUMN payment_intent_id;
