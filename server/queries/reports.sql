-- name: ReportTicketTypes :many
-- Each ticket type with its tickets sold (valid tickets), held by orders not paid yet, revenue from
-- confirmed orders before discounts, and tickets checked in.
SELECT ticket_types.id, ticket_types.name, ticket_types.quantity,
    (SELECT count(*) FROM tickets WHERE tickets.ticket_type_id = ticket_types.id AND tickets.status = 'valid')::bigint AS sold,
    (SELECT coalesce(sum(order_items.quantity), 0) FROM order_items JOIN orders ON orders.id = order_items.order_id
        WHERE order_items.ticket_type_id = ticket_types.id AND orders.status = 'pending' AND orders.expires_at > now())::bigint AS held,
    (SELECT coalesce(sum(order_items.quantity * order_items.price_minor), 0) FROM order_items JOIN orders ON orders.id = order_items.order_id
        WHERE order_items.ticket_type_id = ticket_types.id AND orders.status = 'confirmed')::bigint AS revenue_minor,
    (SELECT count(*) FROM check_ins JOIN tickets ON tickets.id = check_ins.ticket_id
        WHERE tickets.ticket_type_id = ticket_types.id AND tickets.status = 'valid')::bigint AS checked_in
FROM ticket_types
WHERE ticket_types.event_id = $1
ORDER BY ticket_types.id;

-- name: ReportMoney :one
-- What the event's orders brought in after discounts and refunds, and what was refunded.
SELECT coalesce(sum(total_minor - refunded_minor), 0)::bigint AS revenue_minor, coalesce(sum(refunded_minor), 0)::bigint AS refunded_minor
FROM orders
WHERE event_id = $1 AND status IN ('confirmed', 'refunded');

-- name: ReportTicketsByDay :many
-- Valid tickets by the day they were issued, as the event's time zone sees it.
SELECT (created_at AT TIME ZONE sqlc.arg(time_zone)::text)::date AS day, count(*)::bigint AS tickets
FROM tickets
WHERE event_id = sqlc.arg(event_id) AND status = 'valid'
GROUP BY day
ORDER BY day;

-- name: ReportRevenueByDay :many
-- Revenue after refunds by the day orders were confirmed, as the event's time zone sees it.
SELECT (confirmed_at AT TIME ZONE sqlc.arg(time_zone)::text)::date AS day, sum(total_minor - refunded_minor)::bigint AS revenue_minor
FROM orders
WHERE event_id = sqlc.arg(event_id) AND status IN ('confirmed', 'refunded') AND confirmed_at IS NOT NULL
GROUP BY day
ORDER BY day;

-- name: ReportCheckIns :many
-- Check-ins of valid tickets per entrance in 15-minute steps; a NULL entrance is none.
SELECT check_ins.entrance_id, date_bin('15 minutes', check_ins.scanned_at, timestamptz '2000-01-01')::timestamptz AS at, count(*)::bigint AS check_ins
FROM check_ins
JOIN tickets ON tickets.id = check_ins.ticket_id
WHERE check_ins.event_id = $1 AND tickets.status = 'valid'
GROUP BY check_ins.entrance_id, at
ORDER BY at, check_ins.entrance_id;

-- name: ReportEvents :many
-- The organisation's events, latest first, each with its tickets on offer and sold, and what its
-- orders brought in after discounts and refunds.
SELECT sqlc.embed(events), venues.name AS venue_name, venues.city AS venue_city,
    (SELECT coalesce(sum(ticket_types.quantity), 0) FROM ticket_types WHERE ticket_types.event_id = events.id)::bigint AS capacity,
    (SELECT count(*) FROM tickets WHERE tickets.event_id = events.id AND tickets.status = 'valid')::bigint AS sold,
    (SELECT coalesce(sum(orders.total_minor - orders.refunded_minor), 0) FROM orders
        WHERE orders.event_id = events.id AND orders.status IN ('confirmed', 'refunded'))::bigint AS revenue_minor
FROM events
JOIN venues ON venues.id = events.venue_id
WHERE events.organisation_id = $1
ORDER BY events.starts_at DESC, events.id
LIMIT $2;
