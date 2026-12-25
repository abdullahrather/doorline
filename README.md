# <picture><source media="(prefers-color-scheme: dark)" srcset="brand/logo-on-dark.svg"><img src="brand/logo.svg" width="40" alt=""></picture> Doorline

[![CI](https://github.com/abdullahrather/doorline/actions/workflows/ci.yml/badge.svg)](https://github.com/abdullahrather/doorline/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/abdullahrather/doorline)](https://github.com/abdullahrather/doorline/releases)
[![Documentation](https://img.shields.io/badge/docs-guides%20and%20results-15803D)](https://doorline.abdullahrather.com)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/abdullahrather/doorline)](https://github.com/abdullahrather/doorline/commits/main)

![Go](https://img.shields.io/badge/Go-1.27-00ADD8?logo=go&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![Expo](https://img.shields.io/badge/Expo-58-000020?logo=expo&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-8-FF4438?logo=redis&logoColor=white)

Organisers sell tickets to their events, buyers keep QR tickets in the app, and door staff scan them, even with no signal.

**[Documentation](https://doorline.abdullahrather.com)** · [What it does](docs/features.md) · [10,000 buyers for 1,000 tickets](docs/load-testing.md) · [Run it locally](#run-it-locally)

[![Opening an event, choosing two tickets and letting the seat map find the best seats](docs/screenshots/demo.webp)](https://doorline.abdullahrather.com/#video)

**[Watch the video](https://doorline.abdullahrather.com/#video)** (under two minutes): buying seats, scanning at the door without a signal, and the live report.

| Upcoming events | Choosing seats |
|---|---|
| ![Four upcoming events with dates, venues and prices](docs/screenshots/1-events.webp) | ![A theatre's seat map with free, sold and chosen seats](docs/screenshots/2-seats.webp) |
| **The buyer's tickets** | **The live report** |
| ![A confirmed order with two tickets, each with its seat and QR code](docs/screenshots/3-tickets.webp) | ![An event's sales per day and check-ins per entrance, updating live](docs/screenshots/4-report.webp) |
| **Orders and refunds** | **The app** |
| ![An event's orders with search, amounts and refunds](docs/screenshots/5-orders.webp) | ![The app: a ticket with its QR code, finding a guest by name, and letting them in](docs/screenshots/6-app.webp) |

Everything in the pictures is made up: it is the [demo data](docs/run-locally.md#demo-data), which one command puts into your own copy. The app's screens were taken in a browser at a phone's size.

## What it does

- **Never sells a ticket twice:** in load tests, 10,000 buyers rushed 1,000 tickets and 1,000 seats, and each was sold exactly once.
- **Seat maps:** venues draw their sections, and buyers choose seats on the map or take the best available, side by side.
- **Checkout:** tickets are held for 10 minutes, paid with Stripe (test mode), and arrive as QR codes on the page, by email and in the app. Big on-sales can have a waiting room.
- **Scanning without a signal:** every code is signed, so a phone at the door checks it by itself and sends its scans later. When two phones scan the same ticket offline, the earlier scan wins.
- **Running events:** teams with roles, promo codes, tax, refunds, live reports, messages to guests and CSV downloads.
- **AI, if you like:** it writes event texts from notes, translates them, and answers questions about sales or an event, with Claude or a local model. It never gets buyers' names.
- **In English and German,** checked against WCAG 2.2 AA in light and dark colours.

[All of it in detail](docs/features.md)

## Run it locally

You need Docker, and Node.js 24 for the website and the app. No paid service is needed.

```bash
docker compose up -d --build                                       # the API, PostgreSQL, Redis and a mail catcher
docker compose exec server /doorline demo 'a password of your choice'   # made-up events to try it with
cd web && npm install && npm run dev                               # http://localhost:3000
```

Emails don't leave your computer: read them at http://localhost:8026. For the app, run `npm install && npx expo start` in `app/` and scan the QR code with Expo Go.

- [More about running it](docs/run-locally.md): the app on a phone, payments in Stripe's test mode, the API from source
- [Keys, backups and monitoring](docs/operations.md)
- [AI features](docs/ai.md)

## How it is built

| Part | Folder | Stack |
|---|---|---|
| API server | [`server/`](server) | Go, PostgreSQL, Redis |
| Website | [`web/`](web) | Next.js, TypeScript, Tailwind CSS |
| App for Android and iOS | [`app/`](app) | Expo (React Native), TypeScript |
| API contract | [`api/openapi.yaml`](api/openapi.yaml) | OpenAPI 3.1 |
| [Documentation](https://doorline.abdullahrather.com) | [`site/`](site) | Astro, from the Markdown files in `docs/` |

[Development](docs/development.md) has the checks, the generated code and how releases work.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Security problems go through [SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE)
