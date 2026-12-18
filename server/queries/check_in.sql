-- name: CreateEntrance :one
INSERT INTO entrances (event_id, name) VALUES ($1, $2)
RETURNING *;

-- name: RenameEntrance :one
UPDATE entrances SET name = $3 WHERE id = $1 AND event_id = $2
RETURNING *;

-- name: DeleteEntrance :execrows
DELETE FROM entrances WHERE id = $1 AND event_id = $2;

-- name: ClearEntranceTicketTypes :exec
DELETE FROM entrance_ticket_types WHERE entrance_id = $1;

-- name: AddEntranceTicketTypes :execrows
-- Lets an entrance admit these of its event's ticket types; ids from other events are left out.
INSERT INTO entrance_ticket_types (entrance_id, ticket_type_id)
SELECT @entrance_id::uuid, id FROM ticket_types WHERE event_id = @event_id AND id = ANY(@ticket_type_ids::uuid[]);

-- name: ListEntrances :many
-- An event's entrances, oldest first, each with the ticket types it admits (none: all of them).
SELECT sqlc.embed(entrances), coalesce(
    array_agg(entrance_ticket_types.ticket_type_id ORDER BY entrance_ticket_types.ticket_type_id)
        FILTER (WHERE entrance_ticket_types.ticket_type_id IS NOT NULL), '{}')::uuid[] AS ticket_type_ids
FROM entrances
LEFT JOIN entrance_ticket_types ON entrance_ticket_types.entrance_id = entrances.id
WHERE entrances.event_id = $1
GROUP BY entrances.id
ORDER BY entrances.created_at, entrances.id;

-- name: ListDoorTickets :many
-- Every ticket of an event, cancelled ones too, with whom it is for: the guest list door devices keep.
SELECT tickets.id, tickets.ticket_type_id, tickets.version, tickets.status, COALESCE(tickets.holder_name, orders.name)::text AS holder, seat_sections.name AS section_name, seats.row_label AS seat_row, seats.number AS seat_number, seats.kind AS seat_kind
FROM tickets
JOIN orders ON orders.id = tickets.order_id
LEFT JOIN seats ON seats.id = tickets.seat_id
LEFT JOIN seat_sections ON seat_sections.id = seats.section_id
WHERE tickets.event_id = $1
ORDER BY tickets.id;

-- name: LockEventCheckIns :exec
-- Check-ins of one event change one transaction at a time, so their seq values commit in order.
SELECT pg_advisory_xact_lock(hashtextextended(@event_id::text, 5));

-- name: GetTicket :one
SELECT * FROM tickets WHERE id = $1;

-- name: CheckIn :exec
-- Records a scan, unless the ticket was checked in by a scan from earlier.
INSERT INTO check_ins (ticket_id, event_id, scan_id, entrance_id, device_id, scanned_by, scanned_at)
VALUES ($1, $2, $3, $4, $5, $6, $7)
ON CONFLICT (ticket_id) DO UPDATE SET scan_id = excluded.scan_id, entrance_id = excluded.entrance_id,
    device_id = excluded.device_id, scanned_by = excluded.scanned_by, scanned_at = excluded.scanned_at,
    seq = nextval('check_in_seq')
WHERE excluded.scanned_at < check_ins.scanned_at;

-- name: GetCheckIn :one
SELECT * FROM check_ins WHERE ticket_id = $1;

-- name: ListCheckIns :many
-- An event's check-ins that changed after a device's cursor, in order.
SELECT * FROM check_ins WHERE event_id = $1 AND seq > $2 ORDER BY seq;

-- name: CheckInCursor :one
SELECT coalesce(max(seq), 0)::bigint FROM check_ins WHERE event_id = $1;

-- name: CountCheckInsByTicketType :many
-- For each of an event's ticket types: its valid tickets and how many of them are checked in.
SELECT ticket_types.id, ticket_types.name, count(tickets.id)::int AS tickets, count(check_ins.ticket_id)::int AS checked_in
FROM ticket_types
LEFT JOIN tickets ON tickets.ticket_type_id = ticket_types.id AND tickets.status = 'valid'
LEFT JOIN check_ins ON check_ins.ticket_id = tickets.id
WHERE ticket_types.event_id = $1
GROUP BY ticket_types.id
ORDER BY ticket_types.id;

-- name: CountCheckInsByEntrance :many
-- How many valid tickets came in through each entrance; a null entrance_id counts those with none.
SELECT check_ins.entrance_id, count(*)::int AS checked_in
FROM check_ins
JOIN tickets ON tickets.id = check_ins.ticket_id AND tickets.status = 'valid'
WHERE check_ins.event_id = $1
GROUP BY check_ins.entrance_id;
