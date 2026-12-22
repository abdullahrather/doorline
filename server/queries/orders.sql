-- name: LockTicketTypes :many
-- The event's ticket types, locked until the transaction ends, so two orders can't both take the last tickets.
SELECT * FROM ticket_types WHERE event_id = $1 ORDER BY id FOR UPDATE;

-- name: TakenTickets :many
-- How many tickets of each of the event's ticket types are confirmed or held by an order that hasn't expired.
SELECT order_items.ticket_type_id, sum(order_items.quantity)::bigint AS taken
FROM order_items
JOIN orders ON orders.id = order_items.order_id
WHERE orders.event_id = $1 AND (orders.status = 'confirmed' OR (orders.status = 'pending' AND orders.expires_at > now()))
GROUP BY order_items.ticket_type_id;

-- name: BuyerTickets :many
-- How many tickets of each of the event's ticket types one buyer has confirmed or held.
SELECT order_items.ticket_type_id, sum(order_items.quantity)::bigint AS taken
FROM order_items
JOIN orders ON orders.id = order_items.order_id
WHERE orders.event_id = $1 AND orders.email = $2 AND (orders.status = 'confirmed' OR (orders.status = 'pending' AND orders.expires_at > now()))
GROUP BY order_items.ticket_type_id;

-- name: CreateOrder :one
INSERT INTO orders (event_id, token_hash, email, name, locale, currency, total_minor, status, expires_at, confirmed_at, promo_code_id, discount_minor,
    tax_rate_ppm, tax_minor, tax_included)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
RETURNING *;

-- name: AddOrderItem :exec
INSERT INTO order_items (order_id, ticket_type_id, quantity, price_minor) VALUES ($1, $2, $3, $4);

-- name: GetOrderByToken :one
SELECT sqlc.embed(orders), events.slug AS event_slug, events.name AS event_name, events.starts_at AS event_starts_at,
    events.ends_at AS event_ends_at, events.time_zone AS event_time_zone, events.ticket_key_seed AS event_ticket_key_seed,
    venues.country AS venue_country
FROM orders
JOIN events ON events.id = orders.event_id
JOIN venues ON venues.id = events.venue_id
WHERE orders.token_hash = $1 OR orders.receipt_token_hash = $1;

-- name: ListOrderItems :many
SELECT order_items.ticket_type_id, ticket_types.name, order_items.quantity, order_items.price_minor
FROM order_items
JOIN ticket_types ON ticket_types.id = order_items.ticket_type_id
WHERE order_items.order_id = $1
ORDER BY ticket_types.id;

-- name: SetPaymentIntent :exec
UPDATE orders SET payment_intent_id = $2 WHERE id = $1;

-- name: LockOrderByPaymentIntent :one
SELECT * FROM orders WHERE payment_intent_id = $1 FOR UPDATE;

-- name: ConfirmOrder :exec
UPDATE orders SET status = 'confirmed', confirmed_at = now() WHERE id = $1;

-- name: MarkOrderRefunded :exec
UPDATE orders SET status = 'refunded', refunded_minor = total_minor WHERE id = $1;

-- name: TakenTicketsBesides :many
-- TakenTickets without one order, to see whether that order's tickets are still free.
SELECT order_items.ticket_type_id, sum(order_items.quantity)::bigint AS taken
FROM order_items
JOIN orders ON orders.id = order_items.order_id
WHERE orders.event_id = $1 AND orders.id <> $2 AND (orders.status = 'confirmed' OR (orders.status = 'pending' AND orders.expires_at > now()))
GROUP BY order_items.ticket_type_id;

-- name: RecordStripeEvent :execrows
INSERT INTO stripe_events (id, type) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING;

-- name: SetReceiptToken :exec
UPDATE orders SET receipt_token_hash = $2 WHERE id = $1;

-- name: GetOrderForReceipt :one
-- An order with its event and venue, for the emails about it.
SELECT sqlc.embed(orders), events.name AS event_name, events.starts_at AS event_starts_at, events.time_zone AS event_time_zone,
    events.ticket_key_seed AS event_ticket_key_seed, venues.name AS venue_name, venues.address AS venue_address, venues.city AS venue_city, venues.country AS venue_country, promo_codes.code AS promo_code
FROM orders
JOIN events ON events.id = orders.event_id
JOIN venues ON venues.id = events.venue_id
LEFT JOIN promo_codes ON promo_codes.id = orders.promo_code_id
WHERE orders.id = $1;

-- name: ListEventOrders :many
-- An event's confirmed and refunded orders, newest first, from the one after the cursor on. query,
-- when not empty, keeps the orders whose name or email contains it; it is a LIKE pattern, so the
-- caller escapes % and _.
SELECT * FROM orders
WHERE orders.event_id = sqlc.arg(event_id) AND orders.status IN ('confirmed', 'refunded')
    AND (sqlc.narg(after)::uuid IS NULL
        OR (orders.created_at, orders.id) < (SELECT cursor.created_at, cursor.id FROM orders AS cursor WHERE cursor.id = sqlc.narg(after) AND cursor.event_id = sqlc.arg(event_id)))
    AND (sqlc.arg(query)::text = '' OR orders.name ILIKE '%' || sqlc.arg(query) || '%' OR orders.email ILIKE '%' || sqlc.arg(query) || '%')
ORDER BY orders.created_at DESC, orders.id DESC
LIMIT sqlc.arg(max);

-- name: ListEventOrderItems :many
SELECT order_items.order_id, order_items.ticket_type_id, ticket_types.name, order_items.quantity, order_items.price_minor
FROM order_items
JOIN ticket_types ON ticket_types.id = order_items.ticket_type_id
WHERE order_items.order_id = ANY(sqlc.arg(order_ids)::uuid[])
ORDER BY ticket_types.id;

-- name: LockEventOrder :one
SELECT * FROM orders WHERE id = $1 AND event_id = $2 FOR UPDATE;

-- name: AddRefund :one
-- Adds a refund to an order; the last of its money going back makes it refunded.
UPDATE orders SET refunded_minor = refunded_minor + sqlc.arg(amount_minor)::bigint,
    status = CASE WHEN refunded_minor + sqlc.arg(amount_minor)::bigint = total_minor THEN 'refunded' ELSE status END
WHERE id = sqlc.arg(id)
RETURNING *;
