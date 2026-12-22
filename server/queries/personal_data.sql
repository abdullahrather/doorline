-- name: ListUserSessions :many
SELECT device_name, created_at, expires_at FROM sessions WHERE user_id = $1 AND expires_at > now() ORDER BY created_at;

-- name: ListInvitationsTo :many
SELECT organisations.name AS organisation, invitations.role, invitations.created_at
FROM invitations
JOIN organisations ON organisations.id = invitations.organisation_id
WHERE invitations.email = $1
ORDER BY invitations.created_at;

-- name: ListBuyerOrders :many
-- Every order made with an email address, oldest first, with its items as text.
SELECT sqlc.embed(orders), events.name AS event_name,
    (SELECT coalesce(string_agg(order_items.quantity || ' × ' || ticket_types.name, ', ' ORDER BY ticket_types.id), '')
        FROM order_items JOIN ticket_types ON ticket_types.id = order_items.ticket_type_id
        WHERE order_items.order_id = orders.id)::text AS items
FROM orders
JOIN events ON events.id = orders.event_id
WHERE orders.email = $1
ORDER BY orders.created_at, orders.id;

-- name: ListPersonTickets :many
-- Every ticket an email address bought or was sent, oldest first.
SELECT sqlc.embed(tickets), events.name AS event_name, ticket_types.name AS ticket_type_name, check_ins.scanned_at AS checked_in_at
FROM tickets
JOIN orders ON orders.id = tickets.order_id
JOIN events ON events.id = tickets.event_id
JOIN ticket_types ON ticket_types.id = tickets.ticket_type_id
LEFT JOIN check_ins ON check_ins.ticket_id = tickets.id
WHERE orders.email = sqlc.arg(email)::text OR tickets.holder_email = sqlc.arg(email)::text
ORDER BY tickets.created_at, tickets.id;

-- name: OrganisationOrders :one
-- Whether an organisation has any orders, and any for events that haven't ended.
SELECT count(*) > 0 AS any_orders,
    (count(*) FILTER (WHERE events.ends_at > now() AND (orders.status = 'confirmed' OR (orders.status = 'pending' AND orders.expires_at > now()))) > 0)::boolean AS upcoming
FROM orders
JOIN events ON events.id = orders.event_id
WHERE events.organisation_id = $1;

-- name: DeleteOrganisation :exec
DELETE FROM organisations WHERE id = $1;

-- name: UnpublishUpcomingEvents :exec
UPDATE events SET published_at = NULL WHERE organisation_id = $1 AND ends_at > now();

-- name: DeleteOrganisationInvitations :exec
DELETE FROM invitations WHERE organisation_id = $1;

-- name: DeleteInvitationsTo :exec
DELETE FROM invitations WHERE email = $1;

-- name: MarkOrdersToErase :exec
UPDATE orders SET erase_details = true WHERE email = $1;

-- name: MarkTicketsToErase :exec
UPDATE tickets SET erase_holder = true WHERE holder_email = $1;

-- name: DeleteUser :exec
DELETE FROM users WHERE id = $1;

-- name: EraseOrderDetails :execrows
UPDATE orders SET name = '', email = ''
FROM events
WHERE events.id = orders.event_id AND events.ends_at <= now() AND orders.erase_details AND orders.email <> '';

-- name: EraseTicketHolders :execrows
UPDATE tickets SET holder_name = '', holder_email = ''
FROM events
WHERE events.id = tickets.event_id AND events.ends_at <= now() AND tickets.erase_holder AND tickets.holder_email <> '';

-- name: DeleteExpiredSessions :execrows
DELETE FROM sessions WHERE expires_at <= now();

-- name: DeleteExpiredEmailTokens :execrows
DELETE FROM email_tokens WHERE expires_at <= now();

-- name: DeleteOldInvitations :execrows
DELETE FROM invitations WHERE expires_at <= now() - interval '30 days';

-- name: DeleteUnpaidOrders :execrows
DELETE FROM orders WHERE status = 'pending' AND payment_intent_id IS NULL AND expires_at <= now() - interval '30 days';

-- name: EraseUnpaidOrderDetails :execrows
-- A payment that was started could still arrive and is then refunded, which needs the order.
UPDATE orders SET name = '', email = ''
WHERE status = 'pending' AND payment_intent_id IS NOT NULL AND expires_at <= now() - interval '30 days' AND email <> '';
