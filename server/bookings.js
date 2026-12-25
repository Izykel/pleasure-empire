/* Booking lifecycle: create, take payment (Stripe or demo), refund, cancel, charge balance. */
import crypto from "node:crypto";
import { db } from "./db.js";
import { receivingAccount, guestBankView } from "./banks.js";
import { config, stripeEnabled } from "./config.js";
import { quote, DEPOSIT_RATE } from "./pricing.js";
import { bookingEmail, cancellationEmail } from "./email.js";
import { emailReceipt } from "./receipts.js";
import { ticketsTaken } from "./events.js";

let stripeClient = null;
export async function stripe() {
  if (!stripeEnabled) return null;
  if (!stripeClient) { const Stripe = (await import("stripe")).default; stripeClient = new Stripe(config.stripe.secretKey); }
  return stripeClient;
}

export class BookingError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

const newRef = () => "PE-" + crypto.randomBytes(3).toString("base64url").toUpperCase().replace(/[^A-Z0-9]/g, "X").slice(0, 4) + "-" + String(crypto.randomInt(1000, 9999));

export async function upsertUser(t) {
  const email = t.email.toLowerCase();
  const found = await db.one("SELECT * FROM users WHERE email = $1", [email]);
  if (found) {
    return db.one(
      `UPDATE users SET first_name = COALESCE(NULLIF(first_name,''), $2), last_name = COALESCE(NULLIF(last_name,''), $3),
         phone = COALESCE(NULLIF($4,''), phone), country = COALESCE(NULLIF($5,''), country) WHERE id = $1 RETURNING *`,
      [found.id, t.first, t.last, t.phone || "", t.country || ""]);
  }
  return db.one("INSERT INTO users (email, first_name, last_name, phone, country) VALUES ($1,$2,$3,$4,$5) RETURNING *",
    [email, t.first, t.last, t.phone || "", t.country || ""]);
}

function cleanTraveller(t = {}) {
  const s = (v, max = 120) => String(v ?? "").trim().slice(0, max);
  const out = { first: s(t.first, 60), last: s(t.last, 60), email: s(t.email, 160).toLowerCase(), phone: s(t.phone, 40), country: s(t.country, 60), requests: s(t.requests, 2000) };
  if (!out.first || !out.last) throw new BookingError("Please enter the lead traveller's full name.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) throw new BookingError("Please enter a valid email address.");
  if (out.phone.replace(/\D/g, "").length < 7) throw new BookingError("Please enter a contact phone number.");
  return out;
}

export async function createBooking({ spec, addons, plan, method, traveller }) {
  const t = cleanTraveller(traveller);
  if (!["card", "wallet", "wire"].includes(method)) throw new BookingError("Please choose a payment method.");
  const { item, totals } = await quote(spec, Array.isArray(addons) ? addons : [], plan);
  let bank = null;
  if (method === "wire") {
    bank = guestBankView(await receivingAccount());
    if (!bank) throw new BookingError("Bank transfer isn't available right now. Please pay by card or call +1 800 555 0199.");
  }
  const user = await upsertUser(t);
  const balanceDue = totals.plan === "deposit" ? new Date(new Date(item.start).getTime() - 60 * 86400000).toISOString().slice(0, 10) : null;

  let ref, row;
  for (let i = 0; i < 5 && !row; i++) {
    ref = newRef();
    row = await db.one(
      `INSERT INTO bookings (ref, user_id, kind, item_id, title, subtitle, image, start_date, end_date, guests, spec, details, lines, addons,
         subtotal, extras_total, tax, total, plan, due_now, payment_method, status, traveller, requests, balance_due_date, bank)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)
       ON CONFLICT (ref) DO NOTHING RETURNING *`,
      [ref, user.id, item.kind, item.itemId, item.title, item.subtitle, item.image, item.start, item.end, item.guests,
       JSON.stringify(spec), JSON.stringify(item.details), JSON.stringify([...item.lines, ...totals.extras, ...(totals.tax ? [["Taxes & service", totals.tax]] : [])]),
       JSON.stringify(totals.addons), item.subtotal, totals.extrasTotal, totals.tax, totals.total, totals.plan, totals.dueNow,
       method, method === "wire" ? "Awaiting payment" : "Pending payment", JSON.stringify(t), t.requests, balanceDue, bank ? JSON.stringify(bank) : null]);
  }
  if (!row) throw new BookingError("Could not create the booking. Please try again.", 500);
  // Two guests can pass the availability check at the same moment; whoever pushes a tier over capacity backs out.
  if (item.kind === "Event") {
    const taken = (await ticketsTaken([item.ticketId]))[String(item.ticketId)] || 0;
    if (taken > item.capacity) {
      await db.query("DELETE FROM bookings WHERE id = $1", [row.id]);
      throw new BookingError("Those tickets have just sold out. Please choose another ticket type.", 409);
    }
  }

  const result = { ref: row.ref, total: row.total, dueNow: row.due_now, plan: row.plan, status: row.status };
  if (method === "wire") {
    await bookingEmail(row);
    return { ...result, payment: { mode: "wire" } };
  }
  const s = await stripe();
  if (s) {
    let customerId = user.stripe_customer_id;
    if (!customerId) {
      const c = await s.customers.create({ email: user.email, name: `${t.first} ${t.last}`, phone: t.phone, metadata: { user_id: String(user.id) } });
      customerId = c.id;
      await db.query("UPDATE users SET stripe_customer_id = $1 WHERE id = $2", [customerId, user.id]);
    }
    const intent = await s.paymentIntents.create({
      amount: row.due_now * 100, currency: "usd", customer: customerId,
      automatic_payment_methods: { enabled: true },
      ...(row.plan === "deposit" ? { setup_future_usage: "off_session" } : {}),
      description: `${row.kind}: ${row.title} (${row.ref})`, metadata: { booking_ref: row.ref }, receipt_email: t.email
    }, { idempotencyKey: `booking-${row.ref}` });
    await db.query("UPDATE bookings SET stripe_payment_intent = $1 WHERE id = $2", [intent.id, row.id]);
    return { ...result, payment: { mode: "stripe", clientSecret: intent.client_secret } };
  }
  if (!config.allowMockPayments) throw new BookingError("Online payments are not configured. Please call our concierge.", 503);
  return { ...result, payment: { mode: "mock" } };
}

/** Record a successful charge and move the booking to its next status. Idempotent per provider ref. */
export async function recordCharge(booking, { amount, provider, providerRef, brand, last4, paymentMethodId, receivedOn, note, recordedBy }) {
  if (providerRef) {
    const dup = await db.one("SELECT id FROM payments WHERE provider_ref = $1 AND kind = 'charge'", [providerRef]);
    if (dup) return db.one("SELECT * FROM bookings WHERE id = $1", [booking.id]);
  }
  const pay = await db.one(`INSERT INTO payments (booking_id, kind, amount, provider, provider_ref, received_on, note, recorded_by)
    VALUES ($1,'charge',$2,$3,$4,COALESCE($5::date,(now() AT TIME ZONE 'UTC')::date),$6,$7) RETURNING id`,
    [booking.id, amount, provider, providerRef || null, receivedOn || null, note || "", recordedBy || null]);
  const kindStatus = booking.kind === "Private Jet" ? "Awaiting confirmation" : "Confirmed";
  const nextStatus = ["Pending payment", "Awaiting payment"].includes(booking.status) ? kindStatus : booking.status;
  const updated = await db.one(
    `UPDATE bookings SET amount_paid = amount_paid + $2, status = $3, card_brand = COALESCE($4, card_brand), card_last4 = COALESCE($5, card_last4),
       stripe_payment_method = COALESCE($6, stripe_payment_method), updated_at = now() WHERE id = $1 RETURNING *`,
    [booking.id, amount, nextStatus, brand || null, last4 || null, paymentMethodId || null]);
  if (booking.status !== updated.status) await bookingEmail(updated);
  await emailReceipt(pay.id);
  return updated;
}

export async function mockPay(ref, { simulate, brand, last4 }) {
  if (!config.allowMockPayments || stripeEnabled) throw new BookingError("Demo payments are disabled.", 403);
  const b = await db.one("SELECT * FROM bookings WHERE ref = $1", [ref]);
  if (!b) throw new BookingError("Booking not found.", 404);
  if (b.status !== "Pending payment") throw new BookingError("This booking has already been processed.", 409);
  if (simulate === "decline") throw new BookingError("Your bank declined this payment. Nothing has been charged. Please try another card or contact your bank.", 402);
  return recordCharge(b, { amount: b.due_now, provider: "mock", providerRef: `mock_${ref}_${Date.now()}`, brand: String(brand || "CARD").slice(0, 12), last4: String(last4 || "").replace(/\D/g, "").slice(-4) });
}

/** Pull the PaymentIntent from Stripe and record it if it succeeded (used after client confirmation and by webhooks). */
export async function syncStripePayment(ref) {
  const s = await stripe();
  const b = await db.one("SELECT * FROM bookings WHERE ref = $1", [ref]);
  if (!b) throw new BookingError("Booking not found.", 404);
  if (!s || !b.stripe_payment_intent) return b;
  const pi = await s.paymentIntents.retrieve(b.stripe_payment_intent, { expand: ["latest_charge"] });
  if (pi.status !== "succeeded") return b;
  const card = pi.latest_charge && pi.latest_charge.payment_method_details && pi.latest_charge.payment_method_details.card;
  return recordCharge(b, { amount: Math.round(pi.amount_received / 100), provider: "stripe", providerRef: pi.id,
    brand: card ? card.brand.toUpperCase() : null, last4: card ? card.last4 : null, paymentMethodId: typeof pi.payment_method === "string" ? pi.payment_method : null });
}

export async function refundBooking(b, amount, note = "", recordedBy = null) {
  const refundable = b.amount_paid - b.amount_refunded;
  amount = Math.min(Math.round(amount), refundable);
  if (amount <= 0) return b;
  const s = await stripe();
  let providerRef = null, provider = "manual";
  if (s && b.stripe_payment_intent) {
    const r = await s.refunds.create({ payment_intent: b.stripe_payment_intent, amount: amount * 100 }, { idempotencyKey: `refund-${b.ref}-${b.amount_refunded}-${amount}` });
    providerRef = r.id; provider = "stripe";
  } else if (b.card_last4 || b.payment_method !== "wire") { provider = "mock"; }
  const pay = await db.one(`INSERT INTO payments (booking_id, kind, amount, provider, provider_ref, note, received_on, recorded_by)
    VALUES ($1,'refund',$2,$3,$4,$5,(now() AT TIME ZONE 'UTC')::date,$6) RETURNING id`, [b.id, amount, provider, providerRef, note, recordedBy]);
  const updated = await db.one("UPDATE bookings SET amount_refunded = amount_refunded + $2, updated_at = now() WHERE id = $1 RETURNING *", [b.id, amount]);
  await emailReceipt(pay.id);
  return updated;
}

export async function cancelBooking(b, { refund = true, note = "", recordedBy = null } = {}) {
  if (b.status === "Cancelled") throw new BookingError("This booking is already cancelled.", 409);
  const before = b.amount_refunded;
  if (refund) b = await refundBooking(b, b.amount_paid - b.amount_refunded, note || "Cancellation", recordedBy);
  const updated = await db.one("UPDATE bookings SET status = 'Cancelled', updated_at = now() WHERE id = $1 RETURNING *", [b.id]);
  // Abandoned checkouts were never confirmed to the guest, so they get no cancellation email.
  if (b.status !== "Pending payment") await cancellationEmail(updated, updated.amount_refunded - before);
  return updated;
}

/** Collect the outstanding balance on a deposit booking (off-session with the saved card when using Stripe). */
export async function chargeBalance(b) {
  const balance = b.total - b.amount_paid;
  if (balance <= 0) throw new BookingError("Nothing left to collect on this booking.");
  if (b.status === "Cancelled") throw new BookingError("This booking is cancelled.");
  if (b.payment_method === "wire") throw new BookingError("This guest pays by bank transfer. Record the transfer when it arrives.");
  const s = await stripe();
  if (s) {
    if (!b.stripe_payment_method) throw new BookingError("No saved card on this booking. Send the guest a payment link instead.");
    const user = await db.one("SELECT stripe_customer_id FROM users WHERE id = $1", [b.user_id]);
    const pi = await s.paymentIntents.create({
      amount: balance * 100, currency: "usd", customer: user.stripe_customer_id, payment_method: b.stripe_payment_method,
      off_session: true, confirm: true, description: `Balance for ${b.ref}`, metadata: { booking_ref: b.ref, balance: "true" }
    }, { idempotencyKey: `balance-${b.ref}-${b.amount_paid}` });
    if (pi.status !== "succeeded") throw new BookingError(`Card requires the guest's action (${pi.status}).`, 402);
    return recordCharge(b, { amount: balance, provider: "stripe", providerRef: pi.id });
  }
  return recordCharge(b, { amount: balance, provider: b.payment_method === "wire" ? "wire" : "mock", providerRef: `balance_${b.ref}_${Date.now()}` });
}

/** Why a guest can't pay their balance online right now, or null if they can. */
export function balanceBlock(b) {
  if (b.status === "Cancelled") return "This booking is cancelled.";
  if (["Pending payment", "Awaiting payment"].includes(b.status)) return "The first payment hasn't arrived yet.";
  if (b.total - b.amount_paid <= 0) return "This booking is paid in full.";
  if (b.payment_method === "wire") return "This booking is paid by bank transfer.";
  return null;
}

/** Guest-initiated balance payment: a Stripe Checkout page, or an immediate demo charge. */
export async function startBalancePayment(b) {
  const why = balanceBlock(b);
  if (why) throw new BookingError(why, 409);
  const balance = b.total - b.amount_paid;
  const s = await stripe();
  if (s) {
    const user = await db.one("SELECT stripe_customer_id, email FROM users WHERE id = $1", [b.user_id]);
    const session = await s.checkout.sessions.create({
      mode: "payment",
      ...(user && user.stripe_customer_id ? { customer: user.stripe_customer_id } : { customer_email: b.traveller.email }),
      line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: balance * 100, product_data: { name: `Balance for ${b.title}`, description: `Booking ${b.ref}` } } }],
      payment_intent_data: { description: `Balance for ${b.ref}`, metadata: { booking_ref: b.ref, balance: "online" }, receipt_email: b.traveller.email },
      metadata: { booking_ref: b.ref, balance: String(balance) },
      success_url: `${config.baseUrl}/account.html?paid=${encodeURIComponent(b.ref)}&session={CHECKOUT_SESSION_ID}`,
      cancel_url: `${config.baseUrl}/account.html`
    }, { idempotencyKey: `balance-checkout-${b.ref}-${b.amount_paid}` });
    await db.query("UPDATE bookings SET stripe_checkout_session = $1 WHERE id = $2", [session.id, b.id]);
    return { url: session.url };
  }
  if (!config.allowMockPayments) throw new BookingError("Online payments are not configured. Please call our concierge.", 503);
  const updated = await recordCharge(b, { amount: balance, provider: "mock", providerRef: `balance_${b.ref}_${Date.now()}` });
  return { booking: updated };
}

/** Record a completed Stripe Checkout balance payment (from the return page or the webhook). Idempotent. */
export async function confirmBalanceCheckout(sessionId) {
  const s = await stripe();
  if (!s || !/^cs_[A-Za-z0-9_]+$/.test(String(sessionId || ""))) return null;
  const session = await s.checkout.sessions.retrieve(sessionId, { expand: ["payment_intent.latest_charge"] });
  const ref = session.metadata && session.metadata.booking_ref;
  const b = ref ? await db.one("SELECT * FROM bookings WHERE ref = $1", [ref]) : null;
  if (!b || session.payment_status !== "paid") return b;
  const pi = session.payment_intent;
  const card = pi && pi.latest_charge && pi.latest_charge.payment_method_details && pi.latest_charge.payment_method_details.card;
  return recordCharge(b, { amount: Math.round(session.amount_total / 100), provider: "stripe", providerRef: typeof pi === "string" ? pi : pi.id,
    brand: card ? card.brand.toUpperCase() : null, last4: card ? card.last4 : null });
}

export const depositRate = DEPOSIT_RATE;
