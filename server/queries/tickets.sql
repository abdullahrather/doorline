-- name: IssueTickets :exec
-- One ticket for each admission in an order that was just confirmed.
INSERT INTO tickets (order_id, event_id, ticket_type_id)
SELECT orders.id, orders.event_id, order_items.ticket_type_id
FROM orders
JOIN order_items ON order_items.order_id = orders.id
CROSS JOIN generate_series(1, order_items.quantity)
WHERE orders.id = $1
ORDER BY order_items.ticket_type_id;

-- name: CancelOrderTickets :exec
UPDATE tickets SET status = 'cancelled' WHERE order_id = $1;

-- name: ListOrderTickets :many
-- An order's tickets that still let someone in.
SELECT tickets.id, tickets.event_id, tickets.ticket_type_id, tickets.version, ticket_types.name AS ticket_type_name
FROM tickets
JOIN ticket_types ON ticket_types.id = tickets.ticket_type_id
WHERE tickets.order_id = $1 AND tickets.status = 'valid'
ORDER BY tickets.ticket_type_id, tickets.id;
