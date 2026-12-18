-- name: CreateSection :one
INSERT INTO seat_sections (venue_id, name) VALUES ($1, $2) RETURNING *;

-- name: ListSections :many
SELECT * FROM seat_sections WHERE venue_id = $1 ORDER BY id;

-- name: ListVenueSeats :many
SELECT seats.* FROM seats
JOIN seat_sections ON seat_sections.id = seats.section_id
WHERE seat_sections.venue_id = $1
ORDER BY seats.section_id, seats.position;

-- name: ListSectionSeats :many
SELECT * FROM seats WHERE section_id = $1 ORDER BY position;

-- name: LockSection :one
SELECT * FROM seat_sections WHERE venue_id = $1 AND id = $2 FOR UPDATE;

-- name: RenameSection :one
UPDATE seat_sections SET name = $3 WHERE venue_id = $1 AND id = $2 RETURNING *;

-- name: DeleteSection :execrows
DELETE FROM seat_sections WHERE venue_id = $1 AND id = $2;

-- name: DeleteStaleSectionClaims :exec
-- Claims on a section's seats that no longer count, so they don't keep its seats from changing.
DELETE FROM seat_claims USING orders, seats
WHERE orders.id = seat_claims.order_id AND seats.id = seat_claims.seat_id AND seats.section_id = $1
    AND (orders.status = 'refunded' OR (orders.status = 'pending' AND orders.expires_at <= now()));

-- name: DeleteSeatsBesides :exec
-- Removes a section's seats that aren't in the new list. A seat that was ever sold stays, so this fails then.
DELETE FROM seats
WHERE section_id = @section_id
    AND (row_label, number) NOT IN (SELECT unnest(@row_labels::text[]), unnest(@numbers::text[]));

-- name: UpsertSeats :exec
-- Adds a section's seats, or moves those it has: a seat keeps its ID while its row and number stay.
INSERT INTO seats (section_id, row_label, number, x, y, kind, position)
SELECT @section_id, unnest(@row_labels::text[]), unnest(@numbers::text[]), unnest(@xs::float8[]), unnest(@ys::float8[]),
    unnest(@kinds::text[]), unnest(@positions::int[])
ON CONFLICT (section_id, row_label, number) DO UPDATE SET x = excluded.x, y = excluded.y, kind = excluded.kind, position = excluded.position;

-- name: CountVenueSections :one
SELECT count(*) FROM seat_sections WHERE venue_id = $1 AND id = ANY(@ids::uuid[]);

-- name: SetTicketTypeSections :exec
INSERT INTO ticket_type_sections (ticket_type_id, section_id) SELECT @ticket_type_id, unnest(@section_ids::uuid[]);

-- name: ClearTicketTypeSections :exec
DELETE FROM ticket_type_sections WHERE ticket_type_id = $1;

-- name: ListEventTicketTypeSections :many
SELECT ticket_type_sections.ticket_type_id, ticket_type_sections.section_id
FROM ticket_type_sections
JOIN ticket_types ON ticket_types.id = ticket_type_sections.ticket_type_id
WHERE ticket_types.event_id = $1
ORDER BY ticket_type_sections.section_id;

-- name: TicketTypeHasOrders :one
SELECT EXISTS (SELECT 1 FROM order_items WHERE ticket_type_id = $1);

-- name: EventHasSections :one
SELECT EXISTS (
    SELECT 1 FROM ticket_type_sections
    JOIN ticket_types ON ticket_types.id = ticket_type_sections.ticket_type_id
    WHERE ticket_types.event_id = $1
);

-- name: SeatSections :many
SELECT id, section_id FROM seats WHERE id = ANY(@ids::uuid[]);

-- name: DeleteStaleSeatClaims :exec
-- Claims on these seats whose order expired or was refunded, so the seats can be claimed again.
DELETE FROM seat_claims USING orders
WHERE orders.id = seat_claims.order_id AND seat_claims.event_id = @event_id AND seat_claims.seat_id = ANY(@seat_ids::uuid[])
    AND (orders.status = 'refunded' OR (orders.status = 'pending' AND orders.expires_at <= now()));

-- name: ClaimedSeats :many
SELECT seat_id FROM seat_claims WHERE event_id = @event_id AND seat_id = ANY(@seat_ids::uuid[]);

-- name: ClaimSeats :exec
INSERT INTO seat_claims (event_id, seat_id, order_id, ticket_type_id)
SELECT @event_id, unnest(@seat_ids::uuid[]), @order_id, unnest(@ticket_type_ids::uuid[]);

-- name: MissingOrderSeats :one
-- How many of an order's seats were claimed again by another order after its hold ran out.
SELECT ((SELECT coalesce(sum(order_items.quantity), 0) FROM order_items
        WHERE order_items.order_id = $1
            AND EXISTS (SELECT 1 FROM ticket_type_sections WHERE ticket_type_sections.ticket_type_id = order_items.ticket_type_id))
    - (SELECT count(*) FROM seat_claims WHERE seat_claims.order_id = $1))::bigint AS missing;

-- name: ListOrderSeats :many
SELECT seat_claims.seat_id, seat_claims.ticket_type_id, seat_sections.name AS section_name, seats.row_label, seats.number, seats.kind
FROM seat_claims
JOIN seats ON seats.id = seat_claims.seat_id
JOIN seat_sections ON seat_sections.id = seats.section_id
WHERE seat_claims.order_id = $1
ORDER BY seat_claims.ticket_type_id, seat_sections.id, seats.position;

-- name: ListEventSections :many
-- The sections an event sells seats in, with the ticket types for each.
SELECT seat_sections.id, seat_sections.name,
    array_agg(ticket_type_sections.ticket_type_id ORDER BY ticket_type_sections.ticket_type_id)::uuid[] AS ticket_type_ids
FROM seat_sections
JOIN ticket_type_sections ON ticket_type_sections.section_id = seat_sections.id
JOIN ticket_types ON ticket_types.id = ticket_type_sections.ticket_type_id
WHERE ticket_types.event_id = $1
GROUP BY seat_sections.id
ORDER BY seat_sections.id;

-- name: ListEventSeats :many
SELECT * FROM seats
WHERE section_id IN (
    SELECT ticket_type_sections.section_id FROM ticket_type_sections
    JOIN ticket_types ON ticket_types.id = ticket_type_sections.ticket_type_id
    WHERE ticket_types.event_id = $1
)
ORDER BY section_id, position;

-- name: TakenSeats :many
-- The event's seats sold or held by an order that hasn't expired.
SELECT seat_claims.seat_id, (orders.status = 'confirmed')::boolean AS sold
FROM seat_claims
JOIN orders ON orders.id = seat_claims.order_id
WHERE seat_claims.event_id = $1 AND (orders.status = 'confirmed' OR (orders.status = 'pending' AND orders.expires_at > now()));
