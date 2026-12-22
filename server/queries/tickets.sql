-- name: IssueTickets :exec
-- One ticket for each admission in an order that was just confirmed: one per claimed seat for
-- seated ticket types, as many as were ordered for the others.
INSERT INTO tickets (order_id, event_id, ticket_type_id, seat_id)
SELECT issued.order_id, issued.event_id, issued.ticket_type_id, issued.seat_id
FROM (
    SELECT orders.id AS order_id, orders.event_id, order_items.ticket_type_id, NULL::uuid AS seat_id
    FROM orders
    JOIN order_items ON order_items.order_id = orders.id
    CROSS JOIN generate_series(1, order_items.quantity)
    WHERE orders.id = $1
        AND NOT EXISTS (SELECT 1 FROM ticket_type_sections WHERE ticket_type_sections.ticket_type_id = order_items.ticket_type_id)
    UNION ALL
    SELECT seat_claims.order_id, seat_claims.event_id, seat_claims.ticket_type_id, seat_claims.seat_id
    FROM seat_claims
    WHERE seat_claims.order_id = $1
) AS issued
ORDER BY issued.ticket_type_id, issued.seat_id;

-- name: CancelOrderTickets :exec
UPDATE tickets SET status = 'cancelled' WHERE order_id = $1;

-- name: ListOrderTickets :many
-- An order's tickets that still let someone in, with whom each was sent to, if anyone.
SELECT tickets.id, tickets.event_id, tickets.ticket_type_id, tickets.version, tickets.holder_email, ticket_types.name AS ticket_type_name, seat_sections.name AS section_name, seats.row_label AS seat_row, seats.number AS seat_number, seats.kind AS seat_kind
FROM tickets
JOIN ticket_types ON ticket_types.id = tickets.ticket_type_id
LEFT JOIN seats ON seats.id = tickets.seat_id
LEFT JOIN seat_sections ON seat_sections.id = seats.section_id
WHERE tickets.order_id = $1 AND tickets.status = 'valid'
ORDER BY tickets.ticket_type_id, tickets.id;

-- name: LockOrderTicket :one
SELECT * FROM tickets WHERE id = $1 AND order_id = $2 FOR UPDATE;

-- name: LockHeldTicket :one
SELECT * FROM tickets WHERE holder_token_hash = $1 FOR UPDATE;

-- name: TicketIDByHolderToken :one
SELECT id FROM tickets WHERE holder_token_hash = $1;

-- name: TransferTicket :exec
-- Gives a ticket to someone else: a new version, so codes from before stop working, and a new link.
UPDATE tickets SET version = version + 1, holder_name = $2, holder_email = $3, holder_locale = $4, holder_token_hash = $5
WHERE id = $1;

-- name: GetTicketDetails :one
-- A ticket with its event, venue and buyer, for its holder's page and emails.
SELECT sqlc.embed(tickets), ticket_types.name AS ticket_type_name, events.slug AS event_slug, events.name AS event_name,
    events.starts_at AS event_starts_at, events.ends_at AS event_ends_at, events.time_zone AS event_time_zone,
    events.ticket_key_seed AS event_ticket_key_seed, venues.name AS venue_name, venues.address AS venue_address,
    venues.city AS venue_city, orders.name AS buyer_name, seat_sections.name AS section_name, seats.row_label AS seat_row, seats.number AS seat_number, seats.kind AS seat_kind
FROM tickets
JOIN ticket_types ON ticket_types.id = tickets.ticket_type_id
JOIN events ON events.id = tickets.event_id
JOIN venues ON venues.id = events.venue_id
JOIN orders ON orders.id = tickets.order_id
LEFT JOIN seats ON seats.id = tickets.seat_id
LEFT JOIN seat_sections ON seat_sections.id = seats.section_id
WHERE tickets.id = $1;

-- name: ListAccountTickets :many
-- The valid tickets held under an email address for events that haven't ended: those sent to it,
-- and those it bought and hasn't sent on.
SELECT sqlc.embed(tickets), ticket_types.name AS ticket_type_name, COALESCE(tickets.holder_name, orders.name)::text AS holder,
    events.slug AS event_slug, events.name AS event_name, events.starts_at AS event_starts_at, events.ends_at AS event_ends_at,
    events.time_zone AS event_time_zone, events.ticket_key_seed AS event_ticket_key_seed,
    venues.name AS venue_name, venues.address AS venue_address, venues.city AS venue_city, seat_sections.name AS section_name, seats.row_label AS seat_row, seats.number AS seat_number, seats.kind AS seat_kind
FROM tickets
JOIN orders ON orders.id = tickets.order_id
JOIN ticket_types ON ticket_types.id = tickets.ticket_type_id
JOIN events ON events.id = tickets.event_id
JOIN venues ON venues.id = events.venue_id
LEFT JOIN seats ON seats.id = tickets.seat_id
LEFT JOIN seat_sections ON seat_sections.id = seats.section_id
WHERE tickets.status = 'valid' AND events.ends_at > now()
    AND (tickets.holder_email = sqlc.arg(email) OR (tickets.holder_email IS NULL AND orders.email = sqlc.arg(email)))
ORDER BY events.starts_at, tickets.ticket_type_id, tickets.id;

-- name: ListUnsealedTicketKeys :many
SELECT id, ticket_key_seed FROM events WHERE length(ticket_key_seed) = 32;

-- name: SealTicketKey :exec
UPDATE events SET ticket_key_seed = sqlc.arg(sealed) WHERE id = $1 AND ticket_key_seed = sqlc.arg(seed);

-- name: GetSealedTicketKey :one
SELECT id, ticket_key_seed FROM events WHERE length(ticket_key_seed) > 32 LIMIT 1;
