/* Public & guest-account API */
import express from "express";
import { db } from "../db.js";
import { config, stripeEnabled } from "../config.js";
import { getCatalogue, searchFlights, quote } from "../pricing.js";
import { createBooking, mockPay, syncStripePayment, cancelBooking, stripe } from "../bookings.js";
import { createMagicToken, consumeMagicToken, createSession, destroySession, requireUser, rateLimit } from "../auth.js";
import { magicLinkEmail, sendEmail } from "../email.js";
import { receivingAccount } from "../banks.js";

export const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const str = (v, max = 200) => String(v ?? "").trim().slice(0, max);
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

/* ---------- Catalogue & config ---------- */
router.get("/config", wrap(async (_req, res) => res.json({
  stripePublishableKey: stripeEnabled ? config.stripe.publishableKey : null,
  mockPayments: !stripeEnabled && config.allowMockPayments,
  bankTransfer: Boolean(await receivingAccount())
})));

router.get("/catalog", wrap(async (_req, res) => res.json(await getCatalogue())));

router.get("/flights/search", wrap(async (req, res) => res.json(searchFlights(req.query))));

router.post("/quote", wrap(async (req, res) => {
  const { spec, addons, plan } = req.body || {};
  res.json(await quote(spec, addons, plan));
}));

/* ---------- Bookings ---------- */
const publicBooking = (b) => ({
  ref: b.ref, kind: b.kind, title: b.title, subtitle: b.subtitle, image: b.image, start: b.start_date, end: b.end_date,
  status: b.status, total: b.total, dueNow: b.due_now, paid: b.amount_paid, plan: b.plan, paymentMethod: b.payment_method,
  cardBrand: b.card_brand, cardLast4: b.card_last4, traveller: { first: b.traveller.first, email: b.traveller.email },
  // Transfer instructions only while the guest still owes the transfer.
  bank: b.payment_method === "wire" && b.status === "Awaiting payment" ? b.bank : null
});

router.post("/bookings", rateLimit({ windowMs: 10 * 60e3, max: 30 }), wrap(async (req, res) => {
  res.status(201).json(await createBooking(req.body || {}));
}));

// Confirmation details are only returned for recently created bookings (the checkout session).
async function recentBooking(ref) {
  return db.one("SELECT * FROM bookings WHERE ref = $1 AND created_at > now() - interval '2 hours'", [str(ref, 20)]);
}

router.post("/bookings/:ref/mock-pay", rateLimit({ windowMs: 10 * 60e3, max: 20 }), wrap(async (req, res) => {
  if (!(await recentBooking(req.params.ref))) return res.status(404).json({ error: "Booking not found." });
  const b = await mockPay(req.params.ref, req.body || {});
  res.json(publicBooking(b));
}));

router.post("/bookings/:ref/sync", wrap(async (req, res) => {
  if (!(await recentBooking(req.params.ref))) return res.status(404).json({ error: "Booking not found." });
  res.json(publicBooking(await syncStripePayment(req.params.ref)));
}));

router.get("/bookings/:ref/confirmation", wrap(async (req, res) => {
  const b = await recentBooking(req.params.ref);
  if (!b) return res.status(404).json({ error: "Booking not found." });
  res.json(publicBooking(b));
}));

/* ---------- Enquiries & newsletter ---------- */
router.post("/enquiries", rateLimit({ windowMs: 60 * 60e3, max: 10 }), wrap(async (req, res) => {
  const b = req.body || {};
  const e = { name: str(b.name, 120), email: str(b.email, 160).toLowerCase(), phone: str(b.phone, 40), topic: str(b.topic, 80), dates: str(b.dates, 120), budget: str(b.budget, 60), message: str(b.message, 5000) };
  if (!e.name || !isEmail(e.email) || !e.message) return res.status(400).json({ error: "Please complete your name, email and message." });
  if (!b.consent) return res.status(400).json({ error: "Please accept the privacy notice so we can reply." });
  const row = await db.one("INSERT INTO enquiries (name, email, phone, topic, dates, budget, message) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
    [e.name, e.email, e.phone, e.topic, e.dates, e.budget, e.message]);
  await sendEmail({ to: e.email, subject: "We've received your enquiry", text: `Thank you ${e.name}. A travel designer will reply within two hours.`,
    html: `<p>Thank you ${e.name.replace(/[<>&]/g, "")}. A Pleasure Empire travel designer will reply within two hours.</p>` });
  res.status(201).json({ id: row.id });
}));

router.post("/newsletter", rateLimit({ windowMs: 60 * 60e3, max: 10 }), wrap(async (req, res) => {
  const email = str(req.body && req.body.email, 160).toLowerCase();
  if (!isEmail(email)) return res.status(400).json({ error: "Please enter a valid email address." });
  await db.query("INSERT INTO newsletter (email) VALUES ($1) ON CONFLICT DO NOTHING", [email]);
  res.status(201).json({ ok: true });
}));

/* ---------- Guest auth (magic link) ---------- */
router.post("/auth/magic-link", rateLimit({ windowMs: 15 * 60e3, max: 5 }), wrap(async (req, res) => {
  const b = req.body || {};
  const email = str(b.email, 160).toLowerCase();
  if (!isEmail(email)) return res.status(400).json({ error: "Please enter a valid email address." });
  const user = await db.one("SELECT id FROM users WHERE email = $1", [email]);
  if (!user) {
    const first = str(b.first, 60), last = str(b.last, 60);
    if (!first || !last) return res.status(400).json({ error: "Please enter your name to create your account." });
    await db.query("INSERT INTO users (email, first_name, last_name) VALUES ($1,$2,$3)", [email, first, last]);
  }
  const token = await createMagicToken(email);
  const next = b.next === "checkout" ? "checkout" : "";
  const link = `${config.baseUrl}/api/auth/verify?token=${encodeURIComponent(token)}${next ? "&next=" + next : ""}`;
  const sent = await magicLinkEmail(email, link);
  // Without an email provider (local development) the link is returned so the flow can be completed.
  res.json({ sent: sent.delivered, devLink: !sent.delivered && !config.isProd ? link : undefined });
}));

router.get("/auth/verify", wrap(async (req, res) => {
  const email = await consumeMagicToken(req.query.token);
  if (!email) return res.redirect("/account.html?error=link");
  const user = await db.one("SELECT id FROM users WHERE email = $1", [email]);
  await createSession(res, "user", user.id);
  res.redirect(req.query.next === "checkout" ? "/checkout.html" : "/account.html");
}));

router.post("/auth/logout", wrap(async (req, res) => { await destroySession(req, res, "user"); res.json({ ok: true }); }));

/* ---------- My account ---------- */
const userView = (u) => ({ first: u.first_name, last: u.last_name, email: u.email, phone: u.phone, country: u.country, prefs: u.prefs || {}, newsletter: u.newsletter, since: u.created_at });

function cancelPolicy(b) {
  if (["Cancelled", "Completed"].includes(b.status)) return { allowed: false };
  const days = Math.round((new Date(b.start_date) - new Date()) / 86400000);
  const windowDays = { Journey: 60, Hotel: 7, "Private Jet": 3 }[b.kind];
  if (!windowDays) return { allowed: false, reason: "Airline fare rules apply. Please contact your travel designer." };
  if (days < windowDays) return { allowed: false, reason: `Free cancellation closed ${windowDays} days before departure. Please contact your travel designer.` };
  return { allowed: true, refund: b.amount_paid - b.amount_refunded };
}

const accountBooking = (b) => ({
  ...publicBooking(b), details: b.details, lines: b.lines, refunded: b.amount_refunded, balanceDueDate: b.balance_due_date,
  createdAt: b.created_at, cancel: cancelPolicy(b)
});

router.get("/me", (req, res) => res.json({ user: req.user ? userView(req.user) : null }));

router.get("/me/bookings", requireUser, wrap(async (req, res) => {
  const rows = await db.many("SELECT * FROM bookings WHERE user_id = $1 AND status <> 'Pending payment' ORDER BY start_date DESC", [req.user.id]);
  res.json(rows.map(accountBooking));
}));

router.post("/me/bookings/:ref/cancel", requireUser, wrap(async (req, res) => {
  const b = await db.one("SELECT * FROM bookings WHERE ref = $1 AND user_id = $2", [str(req.params.ref, 20), req.user.id]);
  if (!b) return res.status(404).json({ error: "Booking not found." });
  const p = cancelPolicy(b);
  if (!p.allowed) return res.status(409).json({ error: p.reason || "This booking can't be cancelled online." });
  res.json(accountBooking(await cancelBooking(b, { note: "Cancelled by guest" })));
}));

router.put("/me", requireUser, wrap(async (req, res) => {
  const b = req.body || {};
  const first = str(b.first, 60), last = str(b.last, 60);
  if (!first || !last) return res.status(400).json({ error: "Please enter your name." });
  const prefs = { seat: str(b.prefs && b.prefs.seat, 30), diet: str(b.prefs && b.prefs.diet, 30) };
  const u = await db.one("UPDATE users SET first_name=$2, last_name=$3, phone=$4, prefs=$5, newsletter=$6 WHERE id=$1 RETURNING *",
    [req.user.id, first, last, str(b.phone, 40), JSON.stringify(prefs), Boolean(b.newsletter)]);
  res.json({ user: userView(u) });
}));

/* ---------- Stripe webhook (raw body, mounted before JSON parser in index.js) ---------- */
export const webhookHandler = wrap(async (req, res) => {
  const s = await stripe();
  if (!s || !config.stripe.webhookSecret) return res.status(400).send("Stripe not configured");
  let event;
  try { event = s.webhooks.constructEvent(req.body, req.headers["stripe-signature"], config.stripe.webhookSecret); }
  catch (e) { return res.status(400).send(`Webhook signature error: ${e.message}`); }
  if (event.type === "payment_intent.succeeded") {
    const ref = event.data.object.metadata && event.data.object.metadata.booking_ref;
    if (ref && !event.data.object.metadata.balance) await syncStripePayment(ref).catch((e) => console.error("[webhook]", e.message));
  }
  res.json({ received: true });
});
