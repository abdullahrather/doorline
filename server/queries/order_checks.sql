-- name: OrderChecks :many
-- Groups of an event's confirmed orders that a person may want to look at, largest first. Each
-- signal is a rule about the orders themselves; none of them proves anything.
WITH bought AS (
    -- mailbox is where an address delivers: what follows a plus is only a label, and Gmail skips dots.
    SELECT orders.id, orders.created_at, orders.email,
        CASE WHEN split_part(orders.email, '@', 2) IN ('gmail.com', 'googlemail.com')
            THEN replace(split_part(split_part(orders.email, '@', 1), '+', 1), '.', '') || '@gmail.com'
            ELSE split_part(split_part(orders.email, '@', 1), '+', 1) || '@' || split_part(orders.email, '@', 2)
        END AS mailbox,
        lower(regexp_replace(orders.name, '\s+', ' ', 'g')) AS person,
        count(tickets.id) AS tickets, count(tickets.holder_email) AS sent_on
    FROM orders
    JOIN tickets ON tickets.order_id = orders.id AND tickets.status = 'valid'
    WHERE orders.event_id = $1 AND orders.status = 'confirmed' AND orders.email <> '' -- empty once erased
    GROUP BY orders.id
), found AS (
    -- One mailbox, written in more than one way.
    SELECT 'same_mailbox' AS signal, mailbox AS key, array_agg(id ORDER BY created_at, id) AS order_ids,
        sum(tickets) AS tickets, sum(sent_on) AS sent_on, count(DISTINCT email) AS addresses, min(created_at) AS first_at, max(created_at) AS last_at
    FROM bought GROUP BY mailbox HAVING count(DISTINCT email) > 1
    UNION ALL
    -- One name with three mailboxes or more.
    SELECT 'same_name', person, array_agg(id ORDER BY created_at, id),
        sum(tickets), sum(sent_on), count(DISTINCT email), min(created_at), max(created_at)
    FROM bought GROUP BY person HAVING count(DISTINCT mailbox) >= 3
    UNION ALL
    -- A buyer who sent every ticket on, four or more.
    SELECT 'all_sent_on', mailbox, array_agg(id ORDER BY created_at, id),
        sum(tickets), sum(sent_on), count(DISTINCT email), min(created_at), max(created_at)
    FROM bought GROUP BY mailbox HAVING sum(sent_on) >= 4 AND sum(sent_on) = sum(tickets)
)
SELECT (signal || '-' || md5(key))::text AS id, signal::text AS signal, order_ids::uuid[] AS order_ids, tickets::bigint AS tickets,
    sent_on::bigint AS sent_on, addresses, first_at::timestamptz AS first_at, last_at::timestamptz AS last_at
FROM found
ORDER BY tickets DESC, id
LIMIT 50;

-- name: CheckedOrders :many
SELECT orders.id, orders.name, orders.email, orders.created_at, count(tickets.id) AS tickets, count(tickets.holder_email) AS sent_on
FROM orders
JOIN tickets ON tickets.order_id = orders.id AND tickets.status = 'valid'
WHERE orders.id = ANY(sqlc.arg(ids)::uuid[])
GROUP BY orders.id;

-- name: OrdersOverBuyerLimit :many
-- The ticket types of which the orders together have more than one buyer may.
SELECT ticket_types.name, ticket_types.max_per_buyer::integer AS max_per_buyer, count(*) AS tickets
FROM tickets
JOIN ticket_types ON ticket_types.id = tickets.ticket_type_id
WHERE tickets.order_id = ANY(sqlc.arg(ids)::uuid[]) AND tickets.status = 'valid' AND ticket_types.max_per_buyer IS NOT NULL
GROUP BY ticket_types.id
HAVING count(*) > ticket_types.max_per_buyer
ORDER BY ticket_types.id;
