-- Pleasure Empire schema (PostgreSQL / Neon). Idempotent: safe to run on every start.

CREATE TABLE IF NOT EXISTS users (
  id              SERIAL PRIMARY KEY,
  email           TEXT NOT NULL UNIQUE,
  first_name      TEXT NOT NULL DEFAULT '',
  last_name       TEXT NOT NULL DEFAULT '',
  phone           TEXT NOT NULL DEFAULT '',
  country         TEXT NOT NULL DEFAULT '',
  prefs           JSONB NOT NULL DEFAULT '{}'::jsonb,
  newsletter      BOOLEAN NOT NULL DEFAULT FALSE,
  stripe_customer_id TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS staff (
  id              SERIAL PRIMARY KEY,
  email           TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL,
  role            TEXT NOT NULL DEFAULT 'designer' CHECK (role IN ('admin', 'designer')),
  password_hash   TEXT NOT NULL,
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at   TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash      TEXT PRIMARY KEY,
  kind            TEXT NOT NULL CHECK (kind IN ('user', 'staff')),
  subject_id      INTEGER NOT NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS magic_tokens (
  token_hash      TEXT PRIMARY KEY,
  email           TEXT NOT NULL,
  expires_at      TIMESTAMPTZ NOT NULL,
  used_at         TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS tours (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  region          TEXT NOT NULL,
  type            TEXT NOT NULL,
  place           TEXT NOT NULL,
  image           TEXT NOT NULL,
  nights          INTEGER NOT NULL CHECK (nights > 0),
  price           INTEGER NOT NULL CHECK (price >= 0),
  tag             TEXT,
  summary         TEXT NOT NULL DEFAULT '',
  highlights      JSONB NOT NULL DEFAULT '[]'::jsonb,
  itinerary       JSONB NOT NULL DEFAULT '[]'::jsonb,
  includes        JSONB NOT NULL DEFAULT '[]'::jsonb,
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  sort            INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS hotels (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  place           TEXT NOT NULL,
  image           TEXT NOT NULL,
  rating          INTEGER NOT NULL DEFAULT 5,
  tag             TEXT NOT NULL DEFAULT '',
  summary         TEXT NOT NULL DEFAULT '',
  amenities       JSONB NOT NULL DEFAULT '[]'::jsonb,
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  sort            INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rooms (
  id              SERIAL PRIMARY KEY,
  hotel_id        TEXT NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  price           INTEGER NOT NULL CHECK (price >= 0),
  sort            INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS aircraft (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  model           TEXT NOT NULL,
  image           TEXT NOT NULL,
  seats           INTEGER NOT NULL,
  range_nm        INTEGER NOT NULL,
  speed_kts       INTEGER NOT NULL,
  hourly_rate     INTEGER NOT NULL,
  summary         TEXT NOT NULL DEFAULT '',
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  sort            INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS bookings (
  id              SERIAL PRIMARY KEY,
  ref             TEXT NOT NULL UNIQUE,
  user_id         INTEGER REFERENCES users(id),
  kind            TEXT NOT NULL,
  item_id         TEXT,
  title           TEXT NOT NULL,
  subtitle        TEXT NOT NULL DEFAULT '',
  image           TEXT NOT NULL DEFAULT '',
  start_date      DATE,
  end_date        DATE,
  guests          INTEGER NOT NULL DEFAULT 1,
  spec            JSONB NOT NULL,
  details         JSONB NOT NULL DEFAULT '[]'::jsonb,
  lines           JSONB NOT NULL DEFAULT '[]'::jsonb,
  addons          JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal        INTEGER NOT NULL,
  extras_total    INTEGER NOT NULL DEFAULT 0,
  tax             INTEGER NOT NULL DEFAULT 0,
  total           INTEGER NOT NULL,
  plan            TEXT NOT NULL DEFAULT 'full' CHECK (plan IN ('full', 'deposit')),
  due_now         INTEGER NOT NULL,
  amount_paid     INTEGER NOT NULL DEFAULT 0,
  amount_refunded INTEGER NOT NULL DEFAULT 0,
  payment_method  TEXT NOT NULL DEFAULT 'card',
  card_brand      TEXT,
  card_last4      TEXT,
  status          TEXT NOT NULL DEFAULT 'Pending payment',
  traveller       JSONB NOT NULL DEFAULT '{}'::jsonb,
  requests        TEXT NOT NULL DEFAULT '',
  assigned_to     INTEGER REFERENCES staff(id),
  internal_notes  TEXT NOT NULL DEFAULT '',
  stripe_payment_intent TEXT,
  stripe_payment_method TEXT,
  balance_due_date DATE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bookings_user_idx ON bookings(user_id);
CREATE INDEX IF NOT EXISTS bookings_status_idx ON bookings(status);
CREATE INDEX IF NOT EXISTS bookings_created_idx ON bookings(created_at DESC);

CREATE TABLE IF NOT EXISTS payments (
  id              SERIAL PRIMARY KEY,
  booking_id      INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('charge', 'refund')),
  amount          INTEGER NOT NULL,
  provider        TEXT NOT NULL,
  provider_ref    TEXT,
  status          TEXT NOT NULL DEFAULT 'succeeded',
  note            TEXT NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_booking_idx ON payments(booking_id);

CREATE TABLE IF NOT EXISTS enquiries (
  id              SERIAL PRIMARY KEY,
  name            TEXT NOT NULL,
  email           TEXT NOT NULL,
  phone           TEXT NOT NULL DEFAULT '',
  topic           TEXT NOT NULL DEFAULT '',
  dates           TEXT NOT NULL DEFAULT '',
  budget          TEXT NOT NULL DEFAULT '',
  message         TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New', 'In progress', 'Closed')),
  assigned_to     INTEGER REFERENCES staff(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS newsletter (
  email           TEXT PRIMARY KEY,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id              SERIAL PRIMARY KEY,
  staff_id        INTEGER REFERENCES staff(id),
  action          TEXT NOT NULL,
  entity          TEXT NOT NULL,
  entity_id       TEXT,
  detail          JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Bank accounts guests pay into by bank transfer. Exactly one active account is the receiving account.
CREATE TABLE IF NOT EXISTS bank_accounts (
  id              SERIAL PRIMARY KEY,
  label           TEXT NOT NULL,
  account_name    TEXT NOT NULL,
  bank_name       TEXT NOT NULL,
  bank_address    TEXT NOT NULL DEFAULT '',
  currency        TEXT NOT NULL DEFAULT 'USD',
  account_number  TEXT NOT NULL DEFAULT '',
  routing_number  TEXT NOT NULL DEFAULT '',
  iban            TEXT NOT NULL DEFAULT '',
  swift           TEXT NOT NULL DEFAULT '',
  instructions    TEXT NOT NULL DEFAULT '',
  is_default      BOOLEAN NOT NULL DEFAULT false,
  active          BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS bank_accounts_one_default ON bank_accounts (is_default) WHERE is_default;

-- Snapshot of the bank details given to the guest when the booking was made.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS bank JSONB;

-- Promotions: a time-limited discount on one journey. The running one is featured on the homepage.
CREATE TABLE IF NOT EXISTS promotions (
  id              SERIAL PRIMARY KEY,
  tour_id         TEXT NOT NULL REFERENCES tours(id) ON DELETE CASCADE,
  headline        TEXT NOT NULL,
  message         TEXT NOT NULL DEFAULT '',
  discount_pct    INTEGER NOT NULL CHECK (discount_pct BETWEEN 1 AND 70),
  starts_on       DATE NOT NULL,
  ends_on         DATE NOT NULL,
  active          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on)
);
CREATE INDEX IF NOT EXISTS promotions_running ON promotions (tour_id, starts_on, ends_on) WHERE active;
ALTER TABLE promotions ADD COLUMN IF NOT EXISTS departure_on DATE;  -- the one departure the offer is for
