# <picture><source media="(prefers-color-scheme: dark)" srcset="brand/logo-on-dark.svg"><img src="brand/logo.svg" width="40" alt=""></picture> Doorline

[![CI](https://github.com/abdullahrather/doorline/actions/workflows/ci.yml/badge.svg)](https://github.com/abdullahrather/doorline/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/abdullahrather/doorline)](https://github.com/abdullahrather/doorline/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/abdullahrather/doorline)](https://github.com/abdullahrather/doorline/commits/main)

![Go](https://img.shields.io/badge/Go-1.27-00ADD8?logo=go&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![Expo](https://img.shields.io/badge/Expo-58-000020?logo=expo&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-8-FF4438?logo=redis&logoColor=white)

Organisers sell tickets to their events, buyers keep QR tickets in the app, and door staff scan them, even with no signal.

![Opening an event, choosing two tickets and letting the seat map find the best seats](docs/screenshots/demo.webp)

| Upcoming events | Choosing seats |
|---|---|
| ![Four upcoming events with dates, venues and prices](docs/screenshots/1-events.webp) | ![A theatre's seat map with free, sold and chosen seats](docs/screenshots/2-seats.webp) |
| **The buyer's tickets** | **The live report** |
| ![A confirmed order with two tickets, each with its seat and QR code](docs/screenshots/3-tickets.webp) | ![An event's sales per day and check-ins per entrance, updating live](docs/screenshots/4-report.webp) |
| **Orders and refunds** | **The app** |
| ![An event's orders with search, amounts and refunds](docs/screenshots/5-orders.webp) | ![The app: a ticket with its QR code, finding a guest by name, and letting them in](docs/screenshots/6-app.webp) |

Everything in the pictures is made up: it is the [demo data](#demo-data), which one command puts into your own copy. The app's screens were taken in a browser at a phone's size.

## What it does

- **Accounts**, in English and German: sign up, confirm the email address, sign in and out, and reset a forgotten password on the website, and sign in and out in the app. The website keeps the session in an httpOnly cookie that only its server reads; the app keeps it in the phone's secure storage (Keychain or Keystore). Passwords are hashed with Argon2id, only hashes of session and email tokens are stored, sign-in attempts and emails are rate limited, and the API never reveals whether an address has an account.
- **Your data**: signed-in people can download everything kept about them, and delete their account with their password. Tickets for events to come stay valid; names and email addresses on orders and tickets are erased once the event has ended, and what was bought and paid stays for the organiser's books. A server job deletes expired sessions and links, and unpaid orders and invitations after 30 days. Stripe keeps its own record of payments, which the organiser manages there.
- **Organisers and events**: organisations with owners, managers and door staff, invitations by email, venues, events with their own time zone and currency, ticket types with prices, quantities, per-order limits, optional per-buyer limits (over all orders with one email address) and sales windows, and draft or published events. Published events have a public endpoint for their page. People outside an organisation get 404 for everything in it, and the last owner can't leave or step down.
- **Organiser dashboard** on the website, in English and German: create an organisation, invite members and change their roles, add venues, create events, add ticket types and publish. Times are typed as the clocks at the venue show them and prices in the event's currency; the website converts both for the API. Door staff see everything but change nothing. An invitation link survives signing in or creating an account first.
- **Public pages and checkout**: a home page with upcoming events, event pages with share images, and buying tickets.
  - Buyers pick tickets on the event page, which holds them for 10 minutes so nobody pays for a sold-out ticket. Two buyers can never both get the last ticket.
  - Rushes stay correct: in load tests with 10,000 buyers for 1,000 tickets, every ticket was sold exactly once, with and without the waiting room ([results](docs/load-testing.md)).
  - For big on-sales an organiser can turn on a waiting room with a rate. Buyers join a first-come queue after a small proof-of-work puzzle their browser solves (the basic bot check), watch their place live, and are let in that many a minute, with 15 minutes to order.
  - They pay with Stripe's Payment Element (test mode), and the order is confirmed only by Stripe's signed webhook.
  - The order page counts the hold down and reveals the tickets, each with its own QR code, once the payment arrives. Buyers can add the event to their calendar and print their tickets.
  - Promo codes take a percentage or an amount off. Tax is shown the way the venue's country expects: included in the prices, or added at checkout in the US and Canada.
  - Receipts arrive by email in the buyer's language, with the tickets attached as a PDF, one page and QR code per ticket. A payment that arrives after its tickets were sold to someone else is refunded automatically.
- **Orders for organisers**: each event's orders, searchable by buyer, with tickets sold, revenue and refunds, partial or full refunds through Stripe with an email to the buyer, and promo codes with use limits and an end.
- **Orders worth a look**: fixed rules point an event's owners and managers to orders that may come from one buyer or be for resale: several addresses that reach one mailbox, one name with several mailboxes, or a buyer who sent every ticket on. Nothing is blocked; a person decides. With an AI model set up, it can explain a group from its figures, without seeing who the buyers are.
- **Reports and attendees**: each event's report shows, per ticket type, capacity, sold, held, revenue and check-ins, with sales per day in the event's time zone and check-ins per entrance in 15-minute steps. It updates live while the page is open (server-sent events). There's an attendee list with search, CSV downloads of orders and attendees, messages by email to every ticket holder (with a history), and automatic reminders the day before.
- **Questions about sales**: with an AI model set up, owners and managers can ask about their sales in their own words and watch the answer appear. The model reads only their own organisation's figures, never who the buyers are, and can't change anything.
- **Questions about an event**: with an AI model set up, visitors can ask about an event on its page. The answer comes only from what the page says and how buying works here; when that doesn't settle it, it says so and names the organiser. Questions are limited per visitor and per event, and nothing is kept.
- **Seated events**:
  - Venues get seat maps: sections drawn as rows of seats, straight or curved, with wheelchair spaces and companion seats. A ticket type sells the seats of one or more sections, as a price zone.
  - Buyers choose their seats on a map at checkout (zoom, keyboard, live free, held and sold states) or take the best available: side by side, in the frontmost row, nearest the middle. Chosen seats are held with the order for 10 minutes.
  - A seat is never sold twice: each claim is unique per event and seat in the database. In a load test, 10,000 buyers rushed 1,000 seats and each seat was sold exactly once.
  - The seat is part of the signed QR code. It shows on the website and app tickets, the PDF, the scanner's result, the attendee list and the CSV.
- **Signed tickets**: a confirmed order gets one ticket per admission, each with a code for its QR code signed with the event's own Ed25519 key. Scanners fetch the event's public key and can check a code without a connection; a full refund cancels the order's tickets. A ticket can be sent to someone else by email: they get a link and a PDF of their own, and the old code goes out of date.
- **My tickets in the app**: signed-in buyers see the tickets for upcoming events bought with or sent to their email address. A ticket opens full screen with its QR code and turns the screen brightness up for the scanner. The app keeps the tickets on the phone, so they still open with no signal.
- **Check-in at the door**: organisers set up entrances, each admitting every ticket or only some ticket types. Door devices download a door list (the event's public key, every ticket with its current version and holder, and the check-ins so far) and send their scans in batches when they have a signal. A ticket is checked in once: when two devices scanned it offline, the earlier scan wins, and every device learns about it at its next sync. Counts per ticket type and entrance.
- **Door scanner in the app**: door staff pick an event they work on and scan codes with the phone's camera. Each code is checked on the phone against the door list, so the scanner answers at once with or without a signal: come in, already used (when, and whether on this phone), cancelled, wrong event or not valid. Scans wait on the phone until they can be sent, and the screen shows whether it is online, how many are in and how many are still to send. A device can be set to one entrance, which turns away tickets that don't go in there, and a guest without their code can be found by name and let in by hand.

## How it is built

| Part | Folder | Stack |
|---|---|---|
| API server | [`server/`](server) | Go, PostgreSQL, Redis |
| Website | [`web/`](web) | Next.js, TypeScript, Tailwind CSS |
| App for Android and iOS | [`app/`](app) | Expo (React Native), TypeScript |
| API contract | [`api/openapi.yaml`](api/openapi.yaml) | OpenAPI 3.1 |

## Run it locally

You need Docker, Go 1.27 and Node.js 24.

```bash
# PostgreSQL, Redis, a mail catcher and the API server
docker compose up -d --build
curl http://localhost:8200/healthz   # {"database":"ok","redis":"ok"}

# The website on http://localhost:3000 (it calls the API on API_URL, http://localhost:8200 by default,
# and WEB_URL is its own address for links in social previews)
cd web && npm install && npm run dev

# The app: scan the QR code with Expo Go, or press a for the Android emulator
cd app && npm install && npx expo start
```

The ports are chosen so Doorline runs next to other local projects: API 8200, PostgreSQL 5435, Redis 6381, Mailpit 8026 (web) and 1026 (SMTP).

The API limits sign-ups, sign-ins and orders per visitor. The website asks the API for its visitors and names each one in `X-Forwarded-For`, which the API believes only from the addresses in `TRUSTED_PROXIES` (comma-separated addresses or ranges). `compose.yaml` trusts Docker's private range, which is where the website on this machine comes from. Where the website runs elsewhere, set it to the website server's address.

On a phone, the app can't reach `localhost`: start it with the computer's network address, such as `EXPO_PUBLIC_API_URL=http://192.168.1.20:8200 EXPO_PUBLIC_WEB_URL=http://192.168.1.20:3000 npx expo start`. The app opens the website for creating an account and resetting a password.

### Demo data

```bash
docker compose exec server /doorline demo 'a password of your choice'
```

This adds a made-up organiser with a team, a hall and a theatre with a seat map, and six events: one that is over, one on right now with most people checked in, three on sale and a draft, with about 600 orders. It prints the accounts, which all have that password, and a link to a buyer's order. Nobody gets an email, and no money moved, so these orders can't be refunded. Use it on a database for trying things out: there is no command that takes the data away again.

### The keys that sign tickets

Each event signs its tickets' QR codes with a key of its own. Set a secret, and the server encrypts these keys in the database (AES-256-GCM), so a copy of the database alone can't make tickets:

```bash
echo "TICKET_KEY_SECRET=$(openssl rand -base64 32)" >> .env
docker compose up -d
```

The server encrypts the keys it already has when it next starts. Keep the secret safe, and apart from the database's backups: without it no ticket can be shown or checked, and the server won't start. It can't be changed later. Without a secret everything works, and the keys are stored unencrypted.

### Backups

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

### Monitoring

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

### The app on a phone or a simulator

- **Expo Go, on Android or an iPhone:** install [Expo Go](https://expo.dev/go) from the Play Store or the App Store, put the phone on the same Wi-Fi as the computer, start the app with the computer's network address as above, and scan the QR code that `npx expo start` prints: with Expo Go on Android, with the Camera app on an iPhone. Everything the app uses is part of Expo Go, the door scanner's camera included.
- **The Android app:** every release has the APK attached; pull requests with app changes keep one as a workflow artifact for three days. Install it on a phone or an emulator with `adb install`.
- **The iOS simulator, on a Mac:** `cd app && npx expo run:ios` builds the app and opens it on a simulator (Xcode needed). Or take the build CI made: download the `doorline-ios-simulator` artifact from a CI run, unzip it, unzip the `doorline-ios-simulator.app.zip` inside it too, and install the result on a running simulator with `xcrun simctl install booted Doorline.app`.
- **On a real iPhone outside Expo Go,** or in the App Store, the app needs a paid Apple Developer account to sign it. Doorline doesn't use one, so that is left to whoever runs it.

### Payments

Paid tickets go through Stripe in test mode, with your own free Stripe account; nothing is charged. Put the account's test secret key in a `.env` file next to `compose.yaml` (Git ignores it), start the Stripe CLI once to get the webhook signing secret, and add that too:

```bash
echo 'STRIPE_SECRET_KEY=sk_test_…' >> .env
docker compose --profile payments run --rm stripe listen --api-key "$(sed -n 's/^STRIPE_SECRET_KEY=//p' .env)" --print-secret
echo 'STRIPE_WEBHOOK_SECRET=whsec_…' >> .env
docker compose --profile payments up -d
```

The `stripe` service forwards Stripe's events to the server's `/stripe/webhook`, which confirms an order when its payment succeeds. Without the keys everything else works, and free tickets still do; paying answers `payments_unavailable`.

The checkout page shows Stripe's payment form with the account's test publishable key, read by the website when a page is asked for:

```bash
echo 'STRIPE_PUBLISHABLE_KEY=pk_test_…' >> web/.env.local
```

Stripe's test cards, such as `4242 4242 4242 4242` with any future date and any CVC, pay without charging anything.

### AI features

An event's name and description can be written from the organiser's rough notes, in English or German, with "Write from notes" above the event form. The AI uses only what is in the notes, lists what they leave open, and saves nothing: a person checks the text first. An event can also have a version in each of the website's languages, translated by the AI or written by hand; visitors see the one in their language, and the organiser is told when the original has changed since. The AI features are off, and hidden on the website, until a model is set, with one of these in the `.env` file:

- **Claude:** `ANTHROPIC_API_KEY`, billed to your own account. `AI_MODEL` picks another model than Claude Opus 5.5.
- **Any server with an OpenAI-compatible API,** such as [Ollama](https://ollama.com) on your own machine: `AI_BASE_URL` (such as `http://localhost:11434/v1`; from Docker, an address the container can reach) and `AI_MODEL`, plus `AI_API_KEY` if the server needs one. `AI_REASONING_EFFORT=none` makes small local reasoning models answer in seconds. They write less well than Claude.

What the model gets depends on the feature: the organiser's notes or the event's text for writing and translating, the organisation's sales figures for questions about sales, what the public page says for visitors' questions, and a group's figures for orders worth a look. Doorline never adds buyers' names or email addresses. What people type into a question or notes is sent as it is. Doorline doesn't store questions and answers; how long the model's provider keeps them is up to its terms.

To run the API server from source instead of Docker:

```bash
cd server
DATABASE_URL=postgres://doorline:doorline@localhost:5435/doorline \
REDIS_URL=redis://localhost:6381/0 \
go run ./cmd/doorline
```

Sent emails show up in Mailpit on http://localhost:8026.

## Code generation

The API routes and types (`server/internal/httpapi/api.gen.go`) come from `api/openapi.yaml` through oapi-codegen, and the database code (`server/internal/db`) comes from `server/migrations` and `server/queries` through sqlc. After changing any of them, run `go generate ./...` in `server/`. The website's API client (`web/src/lib/api/schema.ts`) and the app's (`app/src/lib/api/schema.ts`) also come from `api/openapi.yaml`: run `npm run generate:api` in `web/` and `app/`. CI fails when generated code is out of date.

## Logo and colours

The logo is one SVG: [`brand/logo.svg`](brand/logo.svg), and [`brand/logo-on-dark.svg`](brand/logo-on-dark.svg) for dark backgrounds. The favicon, touch icon, social preview and app icons are rendered from it. The colours are night blue `#0B1220` and pass green `#15803D` (mint `#34D399` on dark backgrounds), the same green that marks a valid ticket at the door. Headings use Space Grotesk and text uses Inter.

## Checks

These are the checks CI runs on every pull request. The server tests use a separate database (`docker compose exec postgres createdb -U doorline doorline_test` once):

```bash
cd server && go vet ./... && golangci-lint run ./... && \
  TEST_DATABASE_URL=postgres://doorline:doorline@localhost:5435/doorline_test \
  TEST_REDIS_URL=redis://localhost:6381/1 go test -race ./...
cd web && npm run lint && npm run typecheck && npm test && npm run build
cd app && npm run lint && npm run typecheck && npm test
scripts/test-backup.sh   # backs up and restores a throwaway copy, in containers of its own
```

The website's browser checks ([`web/e2e`](web/e2e)) run every page type, in light and dark mode, through [axe](https://github.com/dequelabs/axe-core) for WCAG 2.2 A and AA, and walk the keyboard paths: skip link, visible focus at every stop, and choosing seats without a mouse. They also open every page at 390, 768, 1280 and 1920 px wide and fail if anything sticks out of the box it sits in. A motion check opens an event from its card: the card has to grow into the event's header, and with reduced motion nothing may move. It also sells a ticket type's last ticket while a buyer is choosing it: the row has to change to sold out in place, with the busy button showing its work. Deletes in the dashboard are held to confirm: a check holds them with the mouse and with Enter, checks that a short press only shows the hint, and that a click with neither still asks. The account menu has to shrink back into its avatar when it closes, and an edit panel has to grow open and shrink shut. "Write from notes" has to fill the event form, give the text it replaced back and save nothing by itself, and a saved translation has to show on the German page only. A question about sales has to be answered from the event's real figures as it is written, and stop when asked to. They make their own fictional organiser, event and orders through the API, confirming the email through Mailpit. With the Docker Compose stack and the website running:

```bash
cd web && npx playwright install chromium && npm run test:e2e
```

`WEB_URL`, `API_URL` and `MAILPIT_URL` point them elsewhere; CI runs them against a production build. For the AI features they start a stand-in for the AI model on port 8300, so the API has to run with `AI_BASE_URL=http://localhost:8300/v1 AI_MODEL=stand-in`.

### Checking the AI's answers

The tests above never ask a real model. These do: they put the questions organisers and visitors ask to the model set in the `.env` file, through the API, and check the answers. The figures have to be right and looked up, nothing may be made up when the page or the report doesn't say, and buyers' names stay out.

```bash
cd server && set -a && . ../.env && set +a && AI_EVAL=1 \
  TEST_DATABASE_URL=postgres://doorline:doorline@localhost:5435/doorline_test \
  TEST_REDIS_URL=redis://localhost:6381/1 go test -count=1 -v -run ModelEval ./internal/httpapi
```

With Claude, a run of about 20 questions should cost well under a dollar of your own credit. Run it after changing a prompt or the model. Answers vary, so look at what failed before blaming the change. Small local models don't pass everything: `qwen3.5:9b` answers visitors well, but sometimes skips reading an event's report, and its German is weaker.

After them, [Lighthouse CI](https://github.com/GoogleChrome/lighthouse-ci) holds the home page, an event page, an order and the event dashboard to performance budgets on a phone with slow 4G and a four times slower CPU: Largest Contentful Paint at most 2.5 s, layout shift at most 0.1, blocking time at most 200 ms, and at most 200 KB of JavaScript. It uses the data the browser checks made, so run it right after them, against a production build:

```bash
cd web && CHROME_PATH="$(node -e 'console.log(require("@playwright/test").chromium.executablePath())')" npm run test:perf
```

On WSL, Lighthouse can't start Chrome itself: start it with `--headless=new --remote-debugging-port=9333` and add `-- --collect.settings.port=9333`.

CI also runs small ticket rushes with [k6](https://k6.io) (`load/rush.js`): 2,000 buyers for 200 tickets, straight and through the waiting room, and 2,000 buyers for 200 seats. A run fails on any ticket or seat sold twice, or on slow answers. [docs/load-testing.md](docs/load-testing.md) shows how to run them and has the results of 10,000 buyers for 1,000 tickets and for 1,000 seats.

## Releases

Every pull request merged into `main` gets the next version tag and a GitHub release, with the Android app (APK) attached. A merge makes a patch release; the label `release:minor` makes a minor one, `release:major` a major one, and `skip-release` none.

The APK is signed with Doorline's key. `scripts/create-signing-key.sh` creates it once and stores it as GitHub secrets (back up the folder it makes: Android only installs updates signed with the same key). Pull requests build the APK only when they change the app's package files or `app.json`, or carry the `build-all` label, and keep it as a workflow artifact for three days. After a merge the release builds it; `main` builds it itself only for a merge without a release that changed the app.

CI also builds the iOS app for the simulator on a macOS runner, for pull requests with the `build-all` label and on `main` when the app changed, opens it on an iPhone simulator and fails if it closes or shows a blank screen. It keeps the app and a screenshot as a workflow artifact for three days. There is no iOS release download, because an iPhone only installs apps signed with a paid Apple Developer account.

The released app looks for the API and the website on the repository variables `APP_API_URL` and `APP_WEB_URL`, set once Doorline runs somewhere a phone can reach; until then it uses `localhost`.

## Licence

[MIT](LICENSE)
