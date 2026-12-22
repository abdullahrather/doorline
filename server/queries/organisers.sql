-- name: CreateOrganisation :one
INSERT INTO organisations (name) VALUES ($1) RETURNING *;

-- name: RenameOrganisation :one
UPDATE organisations SET name = $2 WHERE id = $1 RETURNING *;

-- name: ListUserOrganisations :many
SELECT sqlc.embed(organisations), memberships.role FROM memberships
JOIN organisations ON organisations.id = memberships.organisation_id
WHERE memberships.user_id = $1
ORDER BY organisations.name, organisations.id;

-- name: GetMembership :one
-- The organisation and the person's role in it; nothing when they aren't a member.
SELECT sqlc.embed(organisations), memberships.role FROM memberships
JOIN organisations ON organisations.id = memberships.organisation_id
WHERE memberships.organisation_id = $1 AND memberships.user_id = $2;

-- name: AddMember :exec
-- Keeps the existing role when the person is a member already.
INSERT INTO memberships (organisation_id, user_id, role) VALUES ($1, $2, $3)
ON CONFLICT (organisation_id, user_id) DO NOTHING;

-- name: ListMembers :many
SELECT users.id, users.name, users.email, memberships.role FROM memberships
JOIN users ON users.id = memberships.user_id
WHERE memberships.organisation_id = $1
ORDER BY users.name, users.id;

-- name: LockMemberships :many
-- Locks the organisation's memberships, so two changes can't both remove the last owner.
SELECT user_id, role FROM memberships WHERE organisation_id = $1 ORDER BY user_id FOR UPDATE;

-- name: SetMemberRole :execrows
UPDATE memberships SET role = $3 WHERE organisation_id = $1 AND user_id = $2;

-- name: RemoveMember :execrows
DELETE FROM memberships WHERE organisation_id = $1 AND user_id = $2;

-- name: IsMemberByEmail :one
SELECT EXISTS (
    SELECT 1 FROM memberships JOIN users ON users.id = memberships.user_id
    WHERE memberships.organisation_id = $1 AND users.email = $2
);

-- name: DeletePendingInvitations :exec
DELETE FROM invitations WHERE organisation_id = $1 AND email = $2 AND accepted_at IS NULL;

-- name: CreateInvitation :exec
INSERT INTO invitations (token_hash, organisation_id, email, role, invited_by, expires_at)
VALUES ($1, $2, $3, $4, $5, $6);

-- name: ListPendingInvitations :many
SELECT email, role, expires_at FROM invitations
WHERE organisation_id = $1 AND accepted_at IS NULL AND expires_at > now()
ORDER BY email;

-- name: GetPendingInvitation :one
SELECT * FROM invitations WHERE token_hash = $1 AND accepted_at IS NULL AND expires_at > now()
FOR UPDATE;

-- name: MarkInvitationAccepted :exec
UPDATE invitations SET accepted_at = now() WHERE token_hash = $1;

-- name: CreateVenue :one
INSERT INTO venues (organisation_id, name, address, city, country) VALUES ($1, $2, $3, $4, $5)
RETURNING *;

-- name: ListVenues :many
SELECT * FROM venues WHERE organisation_id = $1 ORDER BY name, id;

-- name: GetVenue :one
SELECT * FROM venues WHERE organisation_id = $1 AND id = $2;

-- name: UpdateVenue :one
UPDATE venues SET name = $3, address = $4, city = $5, country = $6
WHERE organisation_id = $1 AND id = $2
RETURNING *;

-- name: VenueHasEvents :one
SELECT EXISTS (SELECT 1 FROM events WHERE organisation_id = $1 AND venue_id = $2);

-- name: DeleteVenue :execrows
DELETE FROM venues WHERE organisation_id = $1 AND id = $2;

-- name: CreateEvent :one
INSERT INTO events (organisation_id, venue_id, slug, name, description, starts_at, ends_at, time_zone, currency, tax_rate_ppm, admit_per_minute, id, ticket_key_seed)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
RETURNING *;

-- name: ListEvents :many
SELECT * FROM events WHERE organisation_id = $1 ORDER BY starts_at, id;

-- name: GetEvent :one
SELECT * FROM events WHERE organisation_id = $1 AND id = $2;

-- name: UpdateEvent :one
UPDATE events SET venue_id = $3, name = $4, description = $5, starts_at = $6, ends_at = $7, time_zone = $8, currency = $9,
    tax_rate_ppm = $10, admit_per_minute = $11
WHERE organisation_id = $1 AND id = $2
RETURNING *;

-- name: PublishEvent :one
UPDATE events SET published_at = coalesce(published_at, now())
WHERE organisation_id = $1 AND id = $2
RETURNING *;

-- name: DeleteDraftEvent :execrows
DELETE FROM events WHERE organisation_id = $1 AND id = $2 AND published_at IS NULL;

-- name: GetPublishedEvent :one
SELECT sqlc.embed(events), sqlc.embed(venues), organisations.name AS organisation_name FROM events
JOIN venues ON venues.id = events.venue_id
JOIN organisations ON organisations.id = events.organisation_id
WHERE events.slug = $1 AND events.published_at IS NOT NULL;

-- name: ListUpcomingPublishedEvents :many
-- The events on the home page: published, not ended, with a ticket type to buy, soonest first.
-- Their names are in the language asked for, where there is a version in it.
SELECT sqlc.embed(events), sqlc.embed(venues), organisations.name AS organisation_name, prices.price_from_minor,
    coalesce(translations.name, events.name) AS name
FROM events
JOIN venues ON venues.id = events.venue_id
JOIN organisations ON organisations.id = events.organisation_id
JOIN (
    SELECT event_id, min(price_minor)::bigint AS price_from_minor FROM ticket_types GROUP BY event_id
) AS prices ON prices.event_id = events.id
LEFT JOIN event_translations AS translations ON translations.event_id = events.id AND translations.language = sqlc.arg(language)
WHERE events.published_at IS NOT NULL AND events.ends_at > now()
ORDER BY events.starts_at, events.id
LIMIT 24;

-- name: CreateTicketType :one
INSERT INTO ticket_types (event_id, name, description, price_minor, quantity, max_per_order, sales_start, sales_end, max_per_buyer)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
RETURNING *;

-- name: ListTicketTypes :many
SELECT * FROM ticket_types WHERE event_id = $1 ORDER BY id;

-- name: UpdateTicketType :one
UPDATE ticket_types SET name = $3, description = $4, price_minor = $5, quantity = $6, max_per_order = $7, sales_start = $8, sales_end = $9,
    max_per_buyer = $10
WHERE event_id = $1 AND id = $2
RETURNING *;

-- name: DeleteTicketType :execrows
DELETE FROM ticket_types WHERE event_id = $1 AND id = $2;
