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
| `STRIPE_WEBHOOK_SECRET` | Add a webhook endpoint `https://YOUR-DOMAIN/api/stripe/webhook` for `payment_intent.succeeded` |
| `RESEND_API_KEY`, `EMAIL_FROM` | resend.com. Verify your sending domain first. |

In production, demo payments are switched off (unless `ALLOW_MOCK_PAYMENTS=true`), cookies are `Secure`, and HSTS is sent.

Test Stripe locally with `stripe listen --forward-to localhost:5520/api/stripe/webhook`.

## How it works

- **Pricing is server-side.** The browser sends only what was chosen (journey, dates, guests, room, route…). `server/pricing.js` recalculates every total from the database, so prices can't be tampered with.
- **Payments.** Stripe Payment Element (cards, Apple Pay, Google Pay). Deposit bookings save the card (`setup_future_usage`), so staff can collect the balance from the admin. Card details never touch this server.
- **Bank transfer.** Admins add the company's bank accounts under **Admin → Bank accounts** and choose which one receives payments. It must be a USD account, because prices are in USD. Guests who choose bank transfer see that account's details with their booking reference as the payment reference, on the confirmation page, in their email and in their account. Each booking keeps the details it was given, so switching accounts never changes instructions already sent. Every bank change is written to the activity log and emailed to all admins. Bank transfer is hidden at checkout until an account is set. Staff record a transfer when it arrives with **Record payment received** on the booking.
- **Bookings.** Statuses: `Pending payment` → `Confirmed` (or `Awaiting confirmation` for jet charters, `Awaiting payment` for bank transfers) → `Completed` / `Cancelled`.
- **Guest accounts.** Passwordless sign-in by email link. Guests can cancel online inside the free window (journeys 60 days, hotels 7 days, jets 72 hours), which refunds automatically.
- **Admin.** Dashboard, bookings (search, filter, CSV export, status, assignment, notes, refunds, cancellations, balance collection, recording bank transfers), enquiries, customers, catalogue editing (journeys, hotels and rooms, aircraft rates, image uploads), staff roles (admin / travel designer) and an activity log.
- **Security.** scrypt password hashing, hashed server-side sessions (HttpOnly, SameSite=Lax), JSON-only state-changing requests (CSRF), rate-limited sign-in, CSP and security headers, parameterised SQL throughout.

## Still simulated

- **Commercial flight fares** are generated, not live. Connect a flight-booking API (Duffel or Amadeus) in `searchFlights()` before selling real tickets.
- **Jet charters** are priced from the hourly rates set in the admin, and each booking is confirmed by a charter manager.
