-- One published event for a load test, with one ticket type of :tickets tickets, one per order.
-- :admit_per_minute turns on its waiting room (NULL for none). Prints the event's slug.
--   psql "$DATABASE_URL" -qAt -v tickets=1000 -v admit_per_minute=NULL -f load/seed.sql
WITH org AS (
    INSERT INTO organisations (name) VALUES ('Load Test Promotions') RETURNING id
), venue AS (
    INSERT INTO venues (organisation_id, name, address, city, country)
    SELECT id, 'Test Arena', 'Teststraße 1', 'Hamburg', 'DE' FROM org
    RETURNING id, organisation_id
), event AS (
    INSERT INTO events (organisation_id, venue_id, slug, name, description, starts_at, ends_at, time_zone, currency,
        published_at, admit_per_minute)
    SELECT organisation_id, id, 'load-test-' || substr(md5(random()::text), 1, 8), 'Load Test Night', '',
        now() + interval '30 days', now() + interval '30 days 3 hours', 'Europe/Berlin', 'EUR', now(), :admit_per_minute
    FROM venue
    RETURNING id, slug
), tickets AS (
    INSERT INTO ticket_types (event_id, name, description, price_minor, quantity, max_per_order)
    SELECT id, 'Standing', '', 2500, :tickets, 1 FROM event
)
SELECT slug FROM event;
