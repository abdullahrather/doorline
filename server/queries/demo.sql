-- name: DemoOrderAt :exec
-- Puts an order of the demo data, and its tickets, in the past.
WITH moved AS (
    UPDATE orders SET created_at = sqlc.arg(at), confirmed_at = sqlc.arg(at) WHERE id = sqlc.arg(id)
)
UPDATE tickets SET created_at = sqlc.arg(at) WHERE order_id = sqlc.arg(id);

-- name: DemoEventReminded :exec
-- Keeps the reminder job from writing to the demo's made-up buyers.
UPDATE events SET reminder_sent_at = now() WHERE id = $1;
