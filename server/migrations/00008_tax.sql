-- +goose Up
-- The tax on an event's tickets in millionths, so 70000 is 7 % and 88750 is 8.875 %. In the US and
-- Canada it is added at checkout; everywhere else ticket prices include it.
ALTER TABLE events ADD COLUMN tax_rate_ppm integer NOT NULL DEFAULT 0 CHECK (tax_rate_ppm BETWEEN 0 AND 500000);

-- An order's tax as it was when the order was made; total_minor includes it either way.
ALTER TABLE orders ADD COLUMN tax_rate_ppm integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN tax_minor bigint NOT NULL DEFAULT 0 CHECK (tax_minor >= 0);
ALTER TABLE orders ADD COLUMN tax_included boolean NOT NULL DEFAULT true;

-- +goose Down
ALTER TABLE orders DROP COLUMN tax_included;
ALTER TABLE orders DROP COLUMN tax_minor;
ALTER TABLE orders DROP COLUMN tax_rate_ppm;
ALTER TABLE events DROP COLUMN tax_rate_ppm;
