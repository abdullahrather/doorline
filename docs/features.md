# What it does

Everything Doorline does, for buyers, organisers and the people at the door. The people and events in the pictures are made up, from the [demo data](run-locally.md#demo-data).

## Buying tickets

### Public pages and checkout

A home page with upcoming events, event pages with share images, and buying tickets.

- Buyers pick tickets on the event page, which holds them for 10 minutes so nobody pays for a sold-out ticket. Two buyers can never both get the last ticket.
- Rushes stay correct: in load tests with 10,000 buyers for 1,000 tickets, every ticket was sold exactly once, with and without the waiting room ([results](load-testing.md)).
- For big on-sales an organiser can turn on a waiting room with a rate. Buyers join a first-come queue after a small proof-of-work puzzle their browser solves (the basic bot check), watch their place live, and are let in that many a minute, with 15 minutes to order.
- They pay with Stripe's Payment Element (test mode), and the order is confirmed only by Stripe's signed webhook.
- The order page counts the hold down and reveals the tickets, each with its own QR code, once the payment arrives. Buyers can add the event to their calendar and print their tickets.
- Promo codes take a percentage or an amount off. Tax is shown the way the venue's country expects: included in the prices, or added at checkout in the US and Canada.
- Receipts arrive by email in the buyer's language, with the tickets attached as a PDF, one page and QR code per ticket. A payment that arrives after its tickets were sold to someone else is refunded automatically.

![Four upcoming events with dates, venues and prices](screenshots/1-events.webp)

### Seated events

- Venues get seat maps: sections drawn as rows of seats, straight or curved, with wheelchair spaces and companion seats. A ticket type sells the seats of one or more sections, as a price zone.
- Buyers choose their seats on a map at checkout (zoom, keyboard, live free, held and sold states) or take the best available: side by side, in the frontmost row, nearest the middle. Chosen seats are held with the order for 10 minutes.
- A seat is never sold twice: each claim is unique per event and seat in the database. In a load test, 10,000 buyers rushed 1,000 seats and each seat was sold exactly once.
- The seat is part of the signed QR code. It shows on the website and app tickets, the PDF, the scanner's result, the attendee list and the CSV.

![A theatre's seat map with free, sold and chosen seats](screenshots/2-seats.webp)

### Questions about an event

With an AI model set up, visitors can ask about an event on its page. The answer comes only from what the page says and how buying works here; when that doesn't settle it, it says so and names the organiser. Questions are limited per visitor and per event, and nothing is kept.

### My tickets in the app

Signed-in buyers see the tickets for upcoming events bought with or sent to their email address. A ticket opens full screen with its QR code and turns the screen brightness up for the scanner. The app keeps the tickets on the phone, so they still open with no signal.

![A confirmed order with two tickets, each with its seat and QR code](screenshots/3-tickets.webp)

## Running events

### Organisers and events

Organisations with owners, managers and door staff, invitations by email, venues, events with their own time zone and currency, ticket types with prices, quantities, per-order limits, optional per-buyer limits (over all orders with one email address) and sales windows, and draft or published events. Published events have a public endpoint for their page. People outside an organisation get 404 for everything in it, and the last owner can't leave or step down.

### Organiser dashboard

on the website, in English and German: create an organisation, invite members and change their roles, add venues, create events, add ticket types and publish. Times are typed as the clocks at the venue show them and prices in the event's currency; the website converts both for the API. Door staff see everything but change nothing. An invitation link survives signing in or creating an account first.

### Orders for organisers

Each event's orders, searchable by buyer, with tickets sold, revenue and refunds, partial or full refunds through Stripe with an email to the buyer, and promo codes with use limits and an end.

![An event's orders with search, amounts and refunds](screenshots/5-orders.webp)

### Orders worth a look

Fixed rules point an event's owners and managers to orders that may come from one buyer or be for resale: several addresses that reach one mailbox, one name with several mailboxes, or a buyer who sent every ticket on. Nothing is blocked; a person decides. With an AI model set up, it can explain a group from its figures, without seeing who the buyers are.

### Reports and attendees

Each event's report shows, per ticket type, capacity, sold, held, revenue and check-ins, with sales per day in the event's time zone and check-ins per entrance in 15-minute steps. It updates live while the page is open (server-sent events). There's an attendee list with search, CSV downloads of orders and attendees, messages by email to every ticket holder (with a history), and automatic reminders the day before.

![An event's sales per day and check-ins per entrance, updating live](screenshots/4-report.webp)

### Questions about sales

With an AI model set up, owners and managers can ask about their sales in their own words and watch the answer appear. The model reads only their own organisation's figures, never who the buyers are, and can't change anything.

## At the door

### Signed tickets

A confirmed order gets one ticket per admission, each with a code for its QR code signed with the event's own Ed25519 key. Scanners fetch the event's public key and can check a code without a connection; a full refund cancels the order's tickets. A ticket can be sent to someone else by email: they get a link and a PDF of their own, and the old code goes out of date.

### Check-in at the door

Organisers set up entrances, each admitting every ticket or only some ticket types. Door devices download a door list (the event's public key, every ticket with its current version and holder, and the check-ins so far) and send their scans in batches when they have a signal. A ticket is checked in once: when two devices scanned it offline, the earlier scan wins, and every device learns about it at its next sync. Counts per ticket type and entrance.

### Door scanner in the app

Door staff pick an event they work on and scan codes with the phone's camera. Each code is checked on the phone against the door list, so the scanner answers at once with or without a signal: come in, already used (when, and whether on this phone), cancelled, wrong event or not valid. Scans wait on the phone until they can be sent, and the screen shows whether it is online, how many are in and how many are still to send. A device can be set to one entrance, which turns away tickets that don't go in there, and a guest without their code can be found by name and let in by hand.

![The app: a ticket with its QR code, finding a guest by name, and letting them in](screenshots/6-app.webp)

## Accounts and data

### Accounts

In English and German: sign up, confirm the email address, sign in and out, and reset a forgotten password on the website, and sign in and out in the app. The website keeps the session in an httpOnly cookie that only its server reads; the app keeps it in the phone's secure storage (Keychain or Keystore). Passwords are hashed with Argon2id, only hashes of session and email tokens are stored, sign-in attempts and emails are rate limited, and the API never reveals whether an address has an account.

### Your data

Signed-in people can download everything kept about them, and delete their account with their password. Tickets for events to come stay valid; names and email addresses on orders and tickets are erased once the event has ended, and what was bought and paid stays for the organiser's books. A server job deletes expired sessions and links, and unpaid orders and invitations after 30 days. Stripe keeps its own record of payments, which the organiser manages there.
