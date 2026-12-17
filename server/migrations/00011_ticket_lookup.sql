-- +goose Up
-- A signed-in person's tickets are found by email: those sent to them and those they bought.
CREATE INDEX tickets_holder_email ON tickets (holder_email) WHERE holder_email IS NOT NULL;
CREATE INDEX orders_email ON orders (email);

-- +goose Down
DROP INDEX orders_email;
DROP INDEX tickets_holder_email;
