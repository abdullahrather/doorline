# Keys, backups and monitoring

What to set up before Doorline holds anything you want to keep.

## The keys that sign tickets

Each event signs its tickets' QR codes with a key of its own. Set a secret, and the server encrypts these keys in the database (AES-256-GCM), so a copy of the database alone can't make tickets:

```bash
echo "TICKET_KEY_SECRET=$(openssl rand -base64 32)" >> .env
docker compose up -d
```

The server encrypts the keys it already has when it next starts. Keep the secret safe, and apart from the database's backups: without it no ticket can be shown or checked, and the server won't start. It can't be changed later. Without a secret everything works, and the keys are stored unencrypted.

## Backups

```bash
docker compose --profile backups up -d              # one now, then one every day, in backups/
docker compose --profile backups run --rm backup once   # one more, now
scripts/restore.sh backups/doorline-20260101T030000Z.dump
```

Backups are kept for 14 days (`BACKUP_KEEP_DAYS`), taken every 24 hours (`BACKUP_EVERY_HOURS`; both go in `.env`), and an old one is only deleted after a new one is complete. They belong to user 1000, or `BACKUP_USER` such as `1001:1001`, and nobody else can read them.

Restoring puts the backup into a new database first and swaps it in only when all of it is there. The database from before stays under another name until you delete it.

- `backups/` is on the same disk as the database: copy it somewhere else to survive a lost disk. A backup holds people's names and email addresses, so keep the copies private.
- `TICKET_KEY_SECRET` isn't in a backup. Keep it safe, apart from the backups.
- What happened after the backup isn't in it. Compare paid orders with Stripe's dashboard, and delete again the accounts deleted since: Doorline can't know about either.
- Places in waiting rooms are in Redis and aren't backed up.

## Monitoring

The server can send its traces, metrics and logs to anything that speaks OpenTelemetry. For this machine there is Grafana with everything it needs, as one container. Put this in `.env`:

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=http://monitoring:4318
```

```bash
docker compose --profile monitoring up -d   # Grafana on http://localhost:3210
```

It opens on Doorline's dashboard: requests, failures, slow routes and queries, database connections, and the latest warnings and errors. Four alerts go out by email, which Mailpit catches on http://localhost:8026: the server logged errors, went silent (after about seven minutes), answers slowly, or runs out of database connections. `ALERT_EMAIL` says who gets them.

- Without `OTEL_EXPORTER_OTLP_ENDPOINT` nothing is measured or sent.
- Traces and metrics hold routes, such as `GET /public/orders/{token}`, and the names of queries. They never hold the real address, what a query was asked with, or who asked.
- Anyone who reaches this Grafana is an admin, so it only listens on this machine. For a real server, point the endpoint at your own collector.
