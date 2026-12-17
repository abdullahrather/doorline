-- +goose Up
-- A buyer's order for one event. A pending order holds its tickets until expires_at; after that the
-- tickets are free again without anything having to run. Free orders are confirmed at once.
CREATE TABLE orders (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    event_id uuid NOT NULL REFERENCES events,
    -- The buyer's link to the order holds a secret token; only its hash is kept.
    token_hash bytea NOT NULL UNIQUE,
    email text NOT NULL,
    name text NOT NULL,
    -- The buyer's language, for emails about the order.
    locale text NOT NULL,
    currency text NOT NULL,
    total_minor bigint NOT NULL CHECK (total_minor >= 0),
    status text NOT NULL CHECK (status IN ('pending', 'confirmed')),
    expires_at timestamptz NOT NULL,
    confirmed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orders_event_id ON orders (event_id);

-- The tickets in an order, at the price they had when it was made.
CREATE TABLE order_items (
    order_id uuid NOT NULL REFERENCES orders ON DELETE CASCADE,
    ticket_type_id uuid NOT NULL REFERENCES ticket_types,
    quantity integer NOT NULL CHECK (quantity > 0),
    price_minor bigint NOT NULL CHECK (price_minor >= 0),
    PRIMARY KEY (order_id, ticket_type_id)
);
CREATE INDEX order_items_ticket_type_id ON order_items (ticket_type_id);

-- +goose Down
DROP TABLE order_items;
DROP TABLE orders;
