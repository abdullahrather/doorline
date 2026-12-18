-- One published event for a seated load test: a section of :seats seats, 20 to a row, sold by one
-- ticket type, one seat per order. Prints the event's slug.
--   psql "$DATABASE_URL" -qAt -v seats=500 -f load/seed-seated.sql
WITH org AS (
    INSERT INTO organisations (name) VALUES ('Load Test Promotions') RETURNING id
), venue AS (
    INSERT INTO venues (organisation_id, name, address, city, country)
    SELECT id, 'Test Theatre', 'Teststraße 1', 'Hamburg', 'DE' FROM org
    RETURNING id, organisation_id
), section AS (
    INSERT INTO seat_sections (venue_id, name) SELECT id, 'Stalls' FROM venue RETURNING id
), seat AS (
    INSERT INTO seats (section_id, row_label, number, x, y, kind, position)
    SELECT section.id, (n / 20 + 1)::text, (n % 20 + 1)::text, (n % 20) * 10, (n / 20) * 12, 'standard', n
    FROM section, generate_series(0, :seats - 1) n
), event AS (
    INSERT INTO events (organisation_id, venue_id, slug, name, description, starts_at, ends_at, time_zone, currency, published_at)
    SELECT organisation_id, id, 'load-test-' || substr(md5(random()::text), 1, 8), 'Load Test Theatre Night', '',
        now() + interval '30 days', now() + interval '30 days 3 hours', 'Europe/Berlin', 'EUR', now()
    FROM venue
    RETURNING id, slug
), ticket_type AS (
    INSERT INTO ticket_types (event_id, name, description, price_minor, quantity, max_per_order)
    SELECT id, 'Stalls seat', '', 4500, :seats, 1 FROM event
    RETURNING id
), zone AS (
    INSERT INTO ticket_type_sections (ticket_type_id, section_id) SELECT ticket_type.id, section.id FROM ticket_type, section
)
SELECT slug FROM event;
