# Development

How to change Doorline and check the change. [Run it locally](run-locally.md) first.

## Code generation

The API routes and types (`server/internal/httpapi/api.gen.go`) come from `api/openapi.yaml` through oapi-codegen, and the database code (`server/internal/db`) comes from `server/migrations` and `server/queries` through sqlc. After changing any of them, run `go generate ./...` in `server/`. The website's API client (`web/src/lib/api/schema.ts`) and the app's (`app/src/lib/api/schema.ts`) also come from `api/openapi.yaml`: run `npm run generate:api` in `web/` and `app/`. CI fails when generated code is out of date.

## Logo and colours

The logo is one SVG: [`brand/logo.svg`](../brand/logo.svg), and [`brand/logo-on-dark.svg`](../brand/logo-on-dark.svg) for dark backgrounds. The favicon, touch icon, social preview and app icons are rendered from it. The colours are night blue `#0B1220` and pass green `#15803D` (mint `#34D399` on dark backgrounds), the same green that marks a valid ticket at the door. Headings use Space Grotesk and text uses Inter.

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

The website's browser checks ([`web/e2e`](../web/e2e)) run every page type, in light and dark mode, through [axe](https://github.com/dequelabs/axe-core) for WCAG 2.2 A and AA, and walk the keyboard paths: skip link, visible focus at every stop, and choosing seats without a mouse. They also open every page at 390, 768, 1280 and 1920 px wide and fail if anything sticks out of the box it sits in. A motion check opens an event from its card: the card has to grow into the event's header, and with reduced motion nothing may move. It also sells a ticket type's last ticket while a buyer is choosing it: the row has to change to sold out in place, with the busy button showing its work. Deletes in the dashboard are held to confirm: a check holds them with the mouse and with Enter, checks that a short press only shows the hint, and that a click with neither still asks. The account menu has to shrink back into its avatar when it closes, and an edit panel has to grow open and shrink shut. "Write from notes" has to fill the event form, give the text it replaced back and save nothing by itself, and a saved translation has to show on the German page only. A question about sales has to be answered from the event's real figures as it is written, and stop when asked to. They make their own fictional organiser, event and orders through the API, confirming the email through Mailpit. With the Docker Compose stack and the website running:

```bash
cd web && npx playwright install chromium && npm run test:e2e
```

`WEB_URL`, `API_URL` and `MAILPIT_URL` point them elsewhere; CI runs them against a production build. For the AI features they start a stand-in for the AI model on port 8300, so the API has to run with `AI_BASE_URL=http://localhost:8300/v1 AI_MODEL=stand-in`.

After the browser checks, [Lighthouse CI](https://github.com/GoogleChrome/lighthouse-ci) holds the home page, an event page, an order and the event dashboard to performance budgets on a phone with slow 4G and a four times slower CPU: Largest Contentful Paint at most 2.5 s, layout shift at most 0.1, blocking time at most 200 ms, and at most 200 KB of JavaScript. It uses the data the browser checks made, so run it right after them, against a production build:

```bash
cd web && CHROME_PATH="$(node -e 'console.log(require("@playwright/test").chromium.executablePath())')" npm run test:perf
```

On WSL, Lighthouse can't start Chrome itself: start it with `--headless=new --remote-debugging-port=9333` and add `-- --collect.settings.port=9333`.

CI also runs small ticket rushes with [k6](https://k6.io) (`load/rush.js`): 2,000 buyers for 200 tickets, straight and through the waiting room, and 2,000 buyers for 200 seats. A run fails on any ticket or seat sold twice, or on slow answers. [Load testing](load-testing.md) shows how to run them and has the results of 10,000 buyers for 1,000 tickets and for 1,000 seats.

Whether a real model answers well has [a check of its own](ai.md#checking-the-ais-answers).

## Releases

Every pull request merged into `main` gets the next version tag and a GitHub release, with the Android app (APK) attached. A merge makes a patch release; the label `release:minor` makes a minor one, `release:major` a major one, and `skip-release` none.

The APK is signed with Doorline's key. `scripts/create-signing-key.sh` creates it once and stores it as GitHub secrets (back up the folder it makes: Android only installs updates signed with the same key). Pull requests build the APK only when they change the app's package files or `app.json`, or carry the `build-all` label, and keep it as a workflow artifact for three days. After a merge the release builds it; `main` builds it itself only for a merge without a release that changed the app.

CI also builds the iOS app for the simulator on a macOS runner, for pull requests with the `build-all` label and on `main` when the app changed, opens it on an iPhone simulator and fails if it closes or shows a blank screen. It keeps the app and a screenshot as a workflow artifact for three days. There is no iOS release download, because an iPhone only installs apps signed with a paid Apple Developer account.

The released app looks for the API and the website on the repository variables `APP_API_URL` and `APP_WEB_URL`, set once Doorline runs somewhere a phone can reach; until then it uses `localhost`.
