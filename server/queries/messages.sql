-- name: EventRecipients :many
-- Everyone with a valid ticket for the event, once per email address: the holder of a ticket
-- passed on, else its buyer, with the language they chose.
SELECT DISTINCT ON (lower(coalesce(tickets.holder_email, orders.email)))
    coalesce(tickets.holder_email, orders.email)::text AS email,
    coalesce(tickets.holder_name, orders.name)::text AS name,
    coalesce(tickets.holder_locale, orders.locale)::text AS locale
FROM tickets
JOIN orders ON orders.id = tickets.order_id
WHERE tickets.event_id = $1 AND tickets.status = 'valid' AND coalesce(tickets.holder_email, orders.email) <> '' -- empty once erased
ORDER BY lower(coalesce(tickets.holder_email, orders.email)), tickets.id;

-- name: CreateEventMessage :one
INSERT INTO event_messages (event_id, sent_by, subject, body, recipients) VALUES ($1, $2, $3, $4, $5)
RETURNING *;

-- name: CountRecentEventMessages :one
-- Messages the event sent since the given time.
SELECT count(*) FROM event_messages WHERE event_id = $1 AND created_at > $2;

-- name: ListEventMessages :many
-- An event's messages, newest first, with who sent each.
SELECT event_messages.*, coalesce(users.name, '')::text AS sender
FROM event_messages
LEFT JOIN users ON users.id = event_messages.sent_by
WHERE event_messages.event_id = $1
ORDER BY event_messages.created_at DESC, event_messages.id DESC;

-- name: ClaimReminders :many
-- Marks the published events that start within the window, and had no reminder yet, as reminded,
-- and returns them with their venue and organiser. Marking first means two servers never both send.
UPDATE events SET reminder_sent_at = now()
FROM venues, organisations
WHERE venues.id = events.venue_id AND organisations.id = events.organisation_id
    AND events.published_at IS NOT NULL AND events.reminder_sent_at IS NULL
    AND events.starts_at > now() AND events.starts_at <= now() + make_interval(mins => sqlc.arg(within_minutes)::int)
RETURNING events.id, events.name, events.slug, events.starts_at, events.time_zone,
    venues.name AS venue_name, venues.address AS venue_address, venues.city AS venue_city, organisations.name AS organiser;

-- name: GetEventOrganiser :one
SELECT organisations.name FROM organisations JOIN events ON events.organisation_id = organisations.id WHERE events.id = $1;

-- name: LockEventMessages :exec
-- An event's messages are counted and added one transaction at a time, so two sent at once can't
-- both slip under the daily limit.
SELECT pg_advisory_xact_lock(hashtextextended(@event_id::text, 7));
