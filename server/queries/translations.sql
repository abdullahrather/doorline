-- name: ListEventTranslations :many
SELECT t.language, t.name, t.description, (t.source_hash <> md5(events.name || E'\n' || events.description))::boolean AS outdated
FROM event_translations AS t
JOIN events ON events.id = t.event_id
WHERE events.organisation_id = $1 AND events.id = $2
ORDER BY t.language;

-- name: SaveEventTranslation :execrows
INSERT INTO event_translations (event_id, language, name, description, source_hash)
SELECT events.id, sqlc.arg(language), sqlc.arg(name), sqlc.arg(description), md5(events.name || E'\n' || events.description)
FROM events WHERE events.organisation_id = sqlc.arg(organisation_id) AND events.id = sqlc.arg(event_id)
ON CONFLICT (event_id, language) DO UPDATE
SET name = excluded.name, description = excluded.description, source_hash = excluded.source_hash;

-- name: DeleteEventTranslation :execrows
DELETE FROM event_translations USING events
WHERE events.id = event_translations.event_id AND events.organisation_id = $1 AND events.id = $2 AND event_translations.language = $3;

-- name: GetEventTranslation :one
SELECT * FROM event_translations WHERE event_id = $1 AND language = $2;
