-- +goose Up
-- Codes that take a percentage or an amount off an order for one event. A code can be used up to
-- max_uses times (by confirmed orders and running holds) and until ends_at; ending it early sets ends_at.
CREATE TABLE promo_codes (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    event_id uuid NOT NULL REFERENCES events ON DELETE CASCADE,
    -- Upper case; buyers type it in any case.
    code text NOT NULL,
    percent_off integer CHECK (percent_off BETWEEN 1 AND 100),
    amount_off_minor bigint CHECK (amount_off_minor > 0),
    max_uses integer CHECK (max_uses > 0),
    ends_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((percent_off IS NULL) <> (amount_off_minor IS NULL)),
    UNIQUE (event_id, code)
);

ALTER TABLE orders ADD COLUMN promo_code_id uuid REFERENCES promo_codes;
ALTER TABLE orders ADD COLUMN discount_minor bigint NOT NULL DEFAULT 0 CHECK (discount_minor >= 0);
CREATE INDEX orders_promo_code_id ON orders (promo_code_id);

-- +goose Down
ALTER TABLE orders DROP COLUMN discount_minor;
ALTER TABLE orders DROP COLUMN promo_code_id;
DROP TABLE promo_codes;
