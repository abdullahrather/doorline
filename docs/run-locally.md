# Run it locally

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

Sent emails show up in Mailpit on http://localhost:8026.

## Demo data

```bash
docker compose exec server /doorline demo 'a password of your choice'
```

This adds a made-up organiser with a team, a hall and a theatre with a seat map, and six events: one that is over, one on right now with most people checked in, three on sale and a draft, with about 600 orders. It prints the accounts, which all have that password, and a link to a buyer's order. Nobody gets an email, and no money moved, so these orders can't be refunded. Use it on a database for trying things out: there is no command that takes the data away again.

## The API server from source

To run it instead of the one in Docker:

```bash
cd server
DATABASE_URL=postgres://doorline:doorline@localhost:5435/doorline \
REDIS_URL=redis://localhost:6381/0 \
go run ./cmd/doorline
```

## Payments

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

## The app on a phone or a simulator

- **Expo Go, on Android or an iPhone:** install [Expo Go](https://expo.dev/go) from the Play Store or the App Store, put the phone on the same Wi-Fi as the computer, start the app with the computer's network address as above, and scan the QR code that `npx expo start` prints: with Expo Go on Android, with the Camera app on an iPhone. Everything the app uses is part of Expo Go, the door scanner's camera included.
- **The Android app:** every release has the APK attached; pull requests with app changes keep one as a workflow artifact for three days. Install it on a phone or an emulator with `adb install`.
- **The iOS simulator, on a Mac:** `cd app && npx expo run:ios` builds the app and opens it on a simulator (Xcode needed). Or take the build CI made: download the `doorline-ios-simulator` artifact from a CI run, unzip it, unzip the `doorline-ios-simulator.app.zip` inside it too, and install the result on a running simulator with `xcrun simctl install booted Doorline.app`.
- **On a real iPhone outside Expo Go,** or in the App Store, the app needs a paid Apple Developer account to sign it. Doorline doesn't use one, so that is left to whoever runs it.
