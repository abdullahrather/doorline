-- name: CreatePromoCode :one
INSERT INTO promo_codes (event_id, code, percent_off, amount_off_minor, max_uses, ends_at)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;

-- name: ListPromoCodes :many
-- An event's codes, newest first, with how often each is used by confirmed orders and running holds.
SELECT sqlc.embed(promo_codes), (
    SELECT count(*) FROM orders
    WHERE orders.promo_code_id = promo_codes.id
        AND (orders.status = 'confirmed' OR (orders.status = 'pending' AND orders.expires_at > now()))
)::int AS uses
FROM promo_codes
WHERE promo_codes.event_id = $1
ORDER BY promo_codes.created_at DESC;

-- name: GetPromoCode :one
SELECT * FROM promo_codes WHERE id = $1;

-- name: GetPromoCodeByCode :one
SELECT * FROM promo_codes WHERE event_id = $1 AND code = $2;

-- name: CountPromoCodeUses :one
SELECT count(*)::int FROM orders
WHERE promo_code_id = $1 AND (status = 'confirmed' OR (status = 'pending' AND expires_at > now()));

-- name: EndPromoCode :one
-- Ends a code now, unless it ended already.
UPDATE promo_codes SET ends_at = LEAST(coalesce(ends_at, now()), now())
WHERE id = $1 AND event_id = $2
RETURNING *;
