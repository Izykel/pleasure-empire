# Pleasure Empire

Luxury travel website with a booking API and a staff admin console.

- **Website**: `public/`. Static HTML/CSS/JS served by the Node server.
- **API and admin**: `server/`. Node.js (Express) with PostgreSQL (Neon in production).
- **Admin console**: `/admin/`

## Run locally

```bash
npm install
npm run dev        # http://localhost:5520  ·  admin at /admin/
```

No setup is needed for development. On first start:

- an embedded Postgres database is created in `.data/` and seeded with the catalogue
- `SESSION_SECRET`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` are generated and saved to `.env`. Sign in to `/admin/` with those.
- payments run in **demo mode**: use card `4242 4242 4242 4242` to succeed or `4000 0000 0000 0002` to be declined
- emails (sign-in links, confirmations) are printed to the console, and the account page shows the sign-in link directly

`npm run db:reset` wipes the local database. It refuses to touch a `DATABASE_URL` database.

## Going live

Copy `.env.example` to `.env` (or set the variables on your host) and fill in:

| Variable | Where to get it |
|---|---|
| `DATABASE_URL` | Neon dashboard → Connection details (pooled string). Tables are created automatically on start. |
| `NODE_ENV=production`, `BASE_URL` | Your public URL, e.g. `https://pleasureempire.travel` |
| `SESSION_SECRET` | Any long random string |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The first admin account (created if missing) |
| `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY` | Stripe dashboard → Developers → API keys |
| `STRIPE_WEBHOOK_SECRET` | Add a webhook endpoint `https://YOUR-DOMAIN/api/stripe/webhook` for `payment_intent.succeeded` and `checkout.session.completed` |
| `RESEND_API_KEY`, `EMAIL_FROM` | resend.com. Verify your sending domain first. |

In production, demo payments are switched off (unless `ALLOW_MOCK_PAYMENTS=true`), cookies are `Secure`, and HSTS is sent.

Test Stripe locally with `stripe listen --forward-to localhost:5520/api/stripe/webhook`.

### Moving to Neon

1. In Neon, create a project and copy the **pooled** connection string (the host contains `-pooler`).
2. Put it in `.env` as `DATABASE_URL=...` (never in chat or in git).
3. Stop the local server, then copy your local data across: `npm run db:copy-to-neon`. It copies the catalogue, events, customers, bookings, payments, staff, settings, bank accounts and uploaded images in one transaction, and refuses to run if Neon already has data (`-- --replace` overwrites it). Everyone signs in again afterwards.
4. `npm start`. The startup banner shows `Database: Neon Postgres (...)`, and `/healthz` reports the database.

Schema changes run on every start inside one locked transaction, so several instances can start at once. Uploaded images are stored in the database, so the web server keeps no files and can be redeployed freely. Point your host's health check at `/healthz`.

## How it works

- **Pricing is server-side.** The browser sends only what was chosen (journey, dates, guests, room, route…). `server/pricing.js` recalculates every total from the database, so prices can't be tampered with.
- **Payments.** Stripe Payment Element (cards, Apple Pay, Google Pay). Deposit bookings save the card (`setup_future_usage`), so staff can collect the balance from the admin. Card details never touch this server.
- **Bank transfer.** Admins add the company's bank accounts under **Admin → Bank accounts** and choose which one receives payments. It must be a USD account, because prices are in USD. Guests who choose bank transfer see that account's details with their booking reference as the payment reference, on the confirmation page, in their email and in their account. Each booking keeps the details it was given, so switching accounts never changes instructions already sent. Every bank change is written to the activity log and emailed to all admins. Bank transfer is hidden at checkout until an account is set. Staff record a transfer when it arrives with **Record bank transfer** on the booking, entering the bank's reference and the date received.
- **Bookings.** Statuses: `Pending payment` → `Confirmed` (or `Awaiting confirmation` for jet charters, `Awaiting payment` for bank transfers) → `Completed` / `Cancelled`.
- **Receipts.** Every payment and refund gets a numbered receipt (`PE-R000123`), emailed to the guest straight away. Guests open and print them (or save as PDF) from their account; staff open or re-send them from the booking.
- **Balances.** Deposits are offered only when departure is at least 74 days away, so the balance (due 60 days before departure) is never already overdue. Card guests pay their balance from their account (Stripe Checkout); bank-transfer guests see the bank details there until it's paid.
- **Reminders.** An hourly job emails the guest 14 days before a balance is due, and 48 hours into an unpaid bank-transfer hold. Each is sent once. Transfers past 72 hours and balances due within 14 days appear under **Needs attention** on the dashboard. Set `DISABLE_JOBS=true` to turn the job off.
- **WhatsApp.** Under **Admin → WhatsApp**, admins set the group invite link and the support number. Guests get the group link only once a payment is approved: on the confirmation screen, in the confirmation email and in their account (never in public page data). An event can have its own group link. The support number adds a "Chat with us" button to every public page.
- **Events.** Under **Admin → Events**, staff post raves, carnivals and hangouts with ticket types, prices and numbers available. Guests buy tickets at `/events.html`. Tickets sold are counted from bookings, so cancelling frees them; an unpaid card checkout holds tickets for an hour, a bank-transfer booking until it is cancelled. Tickets can't be cancelled online.
- **Guest accounts.** Passwordless sign-in by email link. Guests can cancel online inside the free window (journeys 60 days, hotels 7 days, jets 72 hours), which refunds automatically.
- **Admin.** Dashboard, bookings (search, filter, CSV export, status, assignment, notes, refunds, cancellations, balance collection, recording bank transfers), enquiries, customers, catalogue editing (journeys, hotels and rooms, aircraft rates, image uploads), promotions, newsletter subscribers (list, CSV export, unsubscribe), a payments ledger, staff roles (admin / travel designer), staff changing their own password, and an activity log.
- **Search and sharing.** `robots.txt`, `sitemap.xml`, and canonical and Open Graph tags (built from `BASE_URL`) on every public page.
- **Security.** scrypt password hashing, hashed server-side sessions (HttpOnly, SameSite=Lax), JSON-only state-changing requests (CSRF), rate-limited sign-in, CSP and security headers, parameterised SQL throughout.

## Still simulated

- **Commercial flight fares** are generated, not live. Connect a flight-booking API (Duffel or Amadeus) in `searchFlights()` before selling real tickets.
- **Jet charters** are priced from the hourly rates set in the admin, and each booking is confirmed by a charter manager.
