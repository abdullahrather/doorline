-- name: ExportOrders :many
-- An event's confirmed and refunded orders, oldest first, each with its items as text and its promo code.
SELECT orders.id, orders.created_at, orders.confirmed_at, orders.name, orders.email, orders.status,
    orders.total_minor, orders.refunded_minor, orders.discount_minor, orders.tax_minor,
    coalesce(promo_codes.code, '')::text AS promo_code,
    (SELECT string_agg(order_items.quantity || ' × ' || ticket_types.name, '; ' ORDER BY ticket_types.name)
        FROM order_items JOIN ticket_types ON ticket_types.id = order_items.ticket_type_id
        WHERE order_items.order_id = orders.id)::text AS items
FROM orders
LEFT JOIN promo_codes ON promo_codes.id = orders.promo_code_id
WHERE orders.event_id = $1 AND orders.status IN ('confirmed', 'refunded')
ORDER BY orders.created_at, orders.id;

-- name: ListAttendees :many
-- An event's tickets with whom each is for and its check-in, in ticket order after the cursor.
-- query, when not empty, keeps the tickets whose holder's name or email, or whose order's,
-- contains it; it is a LIKE pattern, so the caller escapes % and _.
SELECT tickets.id, tickets.status, tickets.order_id, ticket_types.name AS ticket_type,
    coalesce(tickets.holder_name, orders.name)::text AS name, coalesce(tickets.holder_email, orders.email)::text AS email,
    check_ins.scanned_at AS checked_in_at, entrances.name AS entrance,
    seat_sections.name AS section_name, seats.row_label AS seat_row, seats.number AS seat_number, seats.kind AS seat_kind
FROM tickets
JOIN orders ON orders.id = tickets.order_id
JOIN ticket_types ON ticket_types.id = tickets.ticket_type_id
LEFT JOIN check_ins ON check_ins.ticket_id = tickets.id
LEFT JOIN entrances ON entrances.id = check_ins.entrance_id
LEFT JOIN seats ON seats.id = tickets.seat_id
LEFT JOIN seat_sections ON seat_sections.id = seats.section_id
WHERE tickets.event_id = sqlc.arg(event_id) AND tickets.id > sqlc.arg(after)::uuid
    AND (sqlc.arg(query)::text = ''
        OR tickets.holder_name ILIKE '%' || sqlc.arg(query) || '%' OR tickets.holder_email ILIKE '%' || sqlc.arg(query) || '%'
        OR orders.name ILIKE '%' || sqlc.arg(query) || '%' OR orders.email ILIKE '%' || sqlc.arg(query) || '%')
ORDER BY tickets.id
LIMIT sqlc.arg(max);
