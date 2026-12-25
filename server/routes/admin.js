/* Staff / admin API. Every route except login requires a staff session. */
import express from "express";
import { saveUpload, listUploads } from "../uploads.js";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { db } from "../db.js";
import { ROOT } from "../config.js";
import { getCatalogue } from "../pricing.js";
import { refundBooking, cancelBooking, chargeBalance, recordCharge, BookingError } from "../bookings.js";
import { verifyPassword, hashPassword, parseCookies, createSession, destroySession, requireStaff, requireAdmin, rateLimit } from "../auth.js";
import { cleanBank, maskAccount } from "../banks.js";
import { sendEmail } from "../email.js";
import { allPromotions, cleanPromotion } from "../promotions.js";
import { loadReceipt, receiptId, receiptPage, receiptNo, emailReceipt } from "../receipts.js";
import { getSettings, cleanSettings, saveSettings } from "../settings.js";
import { listEvents, cleanEvent, saveEvent, EVENT_CATEGORIES } from "../events.js";

export const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const str = (v, max = 200) => String(v ?? "").trim().slice(0, max);
const num = (v, def = 0) => { const n = Number(v); return Number.isFinite(n) ? n : def; };
const slug = (s) => str(s, 80).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const IMG_DIR = path.join(ROOT, "public", "assets", "img");

async function audit(req, action, entity, entityId, detail = {}) {
  await db.query("INSERT INTO audit_log (staff_id, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5)",
    [req.staff ? req.staff.id : null, action, entity, entityId == null ? null : String(entityId), JSON.stringify(detail)]);
}

/* ---------- Auth ---------- */
router.post("/login", rateLimit({ windowMs: 15 * 60e3, max: 8 }), wrap(async (req, res) => {
  const email = str(req.body && req.body.email, 160).toLowerCase();
  const s = await db.one("SELECT * FROM staff WHERE email = $1 AND active", [email]);
  const ok = s && (await verifyPassword(String((req.body && req.body.password) || ""), s.password_hash));
  if (!ok) return res.status(401).json({ error: "Incorrect email or password." });
  await createSession(res, "staff", s.id);
  await db.query("UPDATE staff SET last_login_at = now() WHERE id = $1", [s.id]);
  req.staff = s; await audit(req, "login", "staff", s.id);
  res.json({ staff: { id: s.id, email: s.email, name: s.name, role: s.role } });
}));

router.post("/logout", wrap(async (req, res) => { await destroySession(req, res, "staff"); res.json({ ok: true }); }));
router.get("/me", (req, res) => res.json({ staff: req.staff || null }));

router.post("/me/password", rateLimit({ windowMs: 15 * 60e3, max: 8 }), wrap(async (req, res) => {
  if (!req.staff) return res.status(401).json({ error: "Staff sign-in required." });
  const b = req.body || {}, next = String(b.next || "");
  const row = await db.one("SELECT password_hash FROM staff WHERE id = $1", [req.staff.id]);
  if (!row || !(await verifyPassword(String(b.current || ""), row.password_hash))) return res.status(400).json({ error: "Your current password is incorrect." });
  if (next.length < 10) return res.status(400).json({ error: "Passwords must be at least 10 characters." });
  if (next === String(b.current)) return res.status(400).json({ error: "Choose a password you haven't used here." });
  await db.query("UPDATE staff SET password_hash = $2 WHERE id = $1", [req.staff.id, await hashPassword(next)]);
  // Sign out every other session for this account; keep this one.
  const token = parseCookies(req.headers.cookie).pe_staff || "";
  const keep = crypto.createHash("sha256").update(token).digest("hex");
  await db.query("DELETE FROM sessions WHERE kind = 'staff' AND subject_id = $1 AND token_hash <> $2", [req.staff.id, keep]);
  await audit(req, "change_password", "staff", req.staff.id);
  res.json({ ok: true });
}));

router.use(requireStaff);

/* ---------- Dashboard ---------- */
router.get("/stats", wrap(async (_req, res) => {
  const live = "status NOT IN ('Cancelled','Pending payment')";
  const [month, all, outstanding, enquiries, byKind, series, upcoming, recent, pending] = await Promise.all([
    db.one(`SELECT count(*)::int AS n, COALESCE(sum(amount_paid - amount_refunded),0)::int AS cash, COALESCE(sum(total),0)::int AS value
            FROM bookings WHERE ${live} AND created_at >= date_trunc('month', now())`),
    db.one(`SELECT count(*)::int AS n, COALESCE(sum(amount_paid - amount_refunded),0)::int AS cash, COALESCE(sum(total),0)::int AS value FROM bookings WHERE ${live}`),
    db.one(`SELECT COALESCE(sum(total - amount_paid),0)::int AS amount, count(*) FILTER (WHERE total > amount_paid)::int AS n FROM bookings WHERE ${live}`),
    db.one("SELECT count(*) FILTER (WHERE status = 'New')::int AS new, count(*)::int AS total FROM enquiries"),
    db.many(`SELECT kind, count(*)::int AS n, COALESCE(sum(total),0)::int AS value FROM bookings WHERE ${live} GROUP BY kind ORDER BY value DESC`),
    db.many(`SELECT to_char(m, 'YYYY-MM') AS month, COALESCE((SELECT sum(total) FROM bookings b WHERE ${live} AND date_trunc('month', b.created_at) = m),0)::int AS value
             FROM generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') AS m ORDER BY m`),
    db.many(`SELECT ref, kind, title, start_date, status, guests FROM bookings WHERE ${live} AND start_date BETWEEN current_date AND current_date + 30 ORDER BY start_date LIMIT 8`),
    db.many("SELECT ref, kind, title, total, status, created_at, traveller FROM bookings WHERE status <> 'Pending payment' ORDER BY created_at DESC LIMIT 8"),
    db.one("SELECT count(*) FILTER (WHERE status = 'Awaiting confirmation')::int AS confirm, count(*) FILTER (WHERE status = 'Awaiting payment')::int AS wire FROM bookings")
  ]);
  const bank = await db.one("SELECT label FROM bank_accounts WHERE is_default AND active");
  // Needs attention: bank transfers past their 72-hour hold, and balances due within 14 days or overdue.
  const [overdueWire, balancesDue] = await Promise.all([
    db.many(`SELECT ref, title, due_now AS amount, created_at, traveller, reminder_wire_at FROM bookings
             WHERE status = 'Awaiting payment' AND created_at < now() - interval '72 hours' ORDER BY created_at LIMIT 20`),
    db.many(`SELECT ref, title, total - amount_paid AS amount, to_char(balance_due_date, 'YYYY-MM-DD') AS due, payment_method, traveller FROM bookings
             WHERE plan = 'deposit' AND total > amount_paid AND status IN ('Confirmed','Awaiting confirmation')
               AND balance_due_date <= current_date + 14 ORDER BY balance_due_date LIMIT 20`)
  ]);
  res.json({ month, all, outstanding, enquiries, byKind, series, upcoming, recent, pending, receivingBank: bank ? bank.label : null, overdueWire, balancesDue });
}));

/* ---------- Bookings ---------- */
const BOOKING_STATUSES = ["Pending payment", "Awaiting payment", "Awaiting confirmation", "Confirmed", "Completed", "Cancelled"];

function bookingFilters(q) {
  const where = [], params = [];
  if (q.status) { params.push(q.status); where.push(`b.status = $${params.length}`); }
  else if (q.all !== "1") where.push("b.status <> 'Pending payment'");
  if (q.kind) { params.push(q.kind); where.push(`b.kind = $${params.length}`); }
  if (q.q) {
    params.push(`%${str(q.q, 80).toLowerCase()}%`);
    where.push(`(lower(b.ref) LIKE $${params.length} OR lower(b.title) LIKE $${params.length} OR lower(b.traveller->>'email') LIKE $${params.length}
      OR lower((b.traveller->>'first') || ' ' || (b.traveller->>'last')) LIKE $${params.length})`);
  }
  return { sql: where.length ? "WHERE " + where.join(" AND ") : "", params };
}

router.get("/bookings", wrap(async (req, res) => {
  const { sql, params } = bookingFilters(req.query);
  const limit = Math.min(100, num(req.query.limit, 25)), page = Math.max(1, num(req.query.page, 1));
  const total = await db.one(`SELECT count(*)::int AS n FROM bookings b ${sql}`, params);
  const rows = await db.many(
    `SELECT b.ref, b.kind, b.title, b.subtitle, b.start_date, b.end_date, b.total, b.amount_paid, b.amount_refunded, b.status, b.plan, b.payment_method,
            b.traveller, b.created_at, s.name AS assignee
     FROM bookings b LEFT JOIN staff s ON s.id = b.assigned_to ${sql} ORDER BY b.created_at DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params);
  res.json({ total: total.n, page, limit, rows, statuses: BOOKING_STATUSES });
}));

router.get("/bookings.csv", wrap(async (req, res) => {
  const { sql, params } = bookingFilters(req.query);
  const rows = await db.many(`SELECT b.* FROM bookings b ${sql} ORDER BY b.created_at DESC`, params);
  const cols = ["ref", "created_at", "kind", "title", "subtitle", "start_date", "end_date", "guests", "lead_name", "email", "phone", "total", "amount_paid", "amount_refunded", "plan", "payment_method", "status"];
  const cell = (v) => { const s = v instanceof Date ? v.toISOString() : String(v ?? ""); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; };
  const csv = [cols.join(",")].concat(rows.map((b) => [b.ref, b.created_at, b.kind, b.title, b.subtitle, b.start_date, b.end_date, b.guests,
    `${b.traveller.first} ${b.traveller.last}`, b.traveller.email, b.traveller.phone, b.total, b.amount_paid, b.amount_refunded, b.plan, b.payment_method, b.status].map(cell).join(","))).join("\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="bookings-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
}));

async function bookingDetail(ref) {
  const b = await db.one("SELECT b.*, s.name AS assignee FROM bookings b LEFT JOIN staff s ON s.id = b.assigned_to WHERE b.ref = $1", [ref]);
  if (!b) return null;
  b.payments = await db.many(`SELECT p.*, to_char(p.received_on, 'YYYY-MM-DD') AS received_on, s.name AS recorded_by_name
    FROM payments p LEFT JOIN staff s ON s.id = p.recorded_by WHERE p.booking_id = $1 ORDER BY p.created_at`, [b.id]);
  b.payments.forEach((p) => { p.receipt_no = receiptNo(p.id); });
  b.history = await db.many(`SELECT a.action, a.detail, a.created_at, s.name AS staff FROM audit_log a LEFT JOIN staff s ON s.id = a.staff_id
                             WHERE a.entity = 'booking' AND a.entity_id = $1 ORDER BY a.created_at DESC LIMIT 30`, [ref]);
  b.customer = b.user_id ? await db.one("SELECT id, email, first_name, last_name, phone FROM users WHERE id = $1", [b.user_id]) : null;
  return b;
}
const getBooking = async (ref) => {
  const b = await db.one("SELECT * FROM bookings WHERE ref = $1", [str(ref, 20)]);
  if (!b) throw new BookingError("Booking not found.", 404);
  return b;
};

router.get("/bookings/:ref", wrap(async (req, res) => {
  const b = await bookingDetail(str(req.params.ref, 20));
  b ? res.json(b) : res.status(404).json({ error: "Booking not found." });
}));

router.patch("/bookings/:ref", wrap(async (req, res) => {
  const b = await getBooking(req.params.ref);
  const body = req.body || {}, changes = {};
  if (body.status !== undefined) {
    if (!BOOKING_STATUSES.includes(body.status) || body.status === "Cancelled") return res.status(400).json({ error: "Use Cancel booking to cancel." });
    changes.status = body.status;
  }
  if (body.assigned_to !== undefined) changes.assigned_to = body.assigned_to ? num(body.assigned_to) : null;
  if (body.internal_notes !== undefined) changes.internal_notes = str(body.internal_notes, 5000);
  const keys = Object.keys(changes);
  if (!keys.length) return res.json(await bookingDetail(b.ref));
  await db.query(`UPDATE bookings SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")}, updated_at = now() WHERE id = $1`, [b.id, ...keys.map((k) => changes[k])]);
  await audit(req, "update", "booking", b.ref, { ...changes, internal_notes: changes.internal_notes !== undefined ? "(edited)" : undefined });
  res.json(await bookingDetail(b.ref));
}));

router.post("/bookings/:ref/refund", wrap(async (req, res) => {
  const b = await getBooking(req.params.ref);
  const amount = Math.round(num(req.body && req.body.amount));
  if (amount <= 0 || amount > b.amount_paid - b.amount_refunded) return res.status(400).json({ error: `Refund must be between $1 and $${(b.amount_paid - b.amount_refunded).toLocaleString()}.` });
  await refundBooking(b, amount, str(req.body.note, 300) || "Refund by staff", req.staff.id);
  await audit(req, "refund", "booking", b.ref, { amount });
  res.json(await bookingDetail(b.ref));
}));

router.post("/bookings/:ref/cancel", wrap(async (req, res) => {
  const b = await getBooking(req.params.ref);
  await cancelBooking(b, { refund: Boolean(req.body && req.body.refund), note: "Cancelled by staff", recordedBy: req.staff.id });
  await audit(req, "cancel", "booking", b.ref, { refund: Boolean(req.body && req.body.refund) });
  res.json(await bookingDetail(b.ref));
}));

router.post("/bookings/:ref/charge-balance", wrap(async (req, res) => {
  const b = await getBooking(req.params.ref);
  await chargeBalance(b);
  await audit(req, "charge_balance", "booking", b.ref, { amount: b.total - b.amount_paid });
  res.json(await bookingDetail(b.ref));
}));

router.post("/bookings/:ref/mark-paid", wrap(async (req, res) => {
  const b = await getBooking(req.params.ref);
  const outstanding = b.total - b.amount_paid;
  const amount = Math.round(num(req.body && req.body.amount, outstanding));
  if (amount <= 0 || amount > outstanding) return res.status(400).json({ error: `Amount must be between $1 and $${outstanding.toLocaleString()}.` });
  const reference = str(req.body.reference, 60);
  if (reference.length < 3) return res.status(400).json({ error: "Enter the bank's reference for this transfer, as it appears on your statement." });
  const receivedOn = str(req.body.received_on, 10);
  const today = new Date().toISOString().slice(0, 10), booked = new Date(b.created_at).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(receivedOn) || Number.isNaN(Date.parse(receivedOn))) return res.status(400).json({ error: "Enter the date the money arrived." });
  if (receivedOn > today) return res.status(400).json({ error: "The date received can't be in the future." });
  if (receivedOn < booked) return res.status(400).json({ error: "The date received can't be before the booking was made." });
  // The same bank transfer must never be counted twice.
  const dup = await db.one(`SELECT b.ref FROM payments p JOIN bookings b ON b.id = p.booking_id
    WHERE p.provider = 'wire' AND p.kind = 'charge' AND lower(p.provider_ref) = lower($1)`, [reference]);
  if (dup) return res.status(409).json({ error: `Bank reference ${reference} is already recorded on booking ${dup.ref}.` });
  await recordCharge(b, { amount, provider: "wire", providerRef: reference, receivedOn, note: str(req.body.note, 300), recordedBy: req.staff.id });
  await audit(req, "mark_paid", "booking", b.ref, { amount, reference, received: receivedOn });
  res.json(await bookingDetail(b.ref));
}));

/* ---------- Payments ledger ---------- */
const METHOD_SQL = { card: "p.kind = 'charge' AND p.provider IN ('stripe','mock')", wire: "p.kind = 'charge' AND p.provider = 'wire'", refund: "p.kind = 'refund'" };
const paymentMethodLabel = (p) => p.kind === "refund" ? "Refund" : p.provider === "wire" ? "Bank transfer" : p.provider === "mock" ? "Card (demo)" : p.provider === "stripe" ? "Card" : p.provider;

function paymentFilters(q) {
  const where = [], params = [];
  const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || "")) ? String(v) : null);
  if (day(q.from)) { params.push(day(q.from)); where.push(`p.received_on >= $${params.length}::date`); }
  if (day(q.to)) { params.push(day(q.to)); where.push(`p.received_on <= $${params.length}::date`); }
  if (METHOD_SQL[q.method]) where.push(METHOD_SQL[q.method]);
  if (q.q) {
    params.push(`%${str(q.q, 80).toLowerCase()}%`);
    where.push(`(lower(b.ref) LIKE $${params.length} OR lower(coalesce(p.provider_ref,'')) LIKE $${params.length} OR lower(b.traveller->>'email') LIKE $${params.length}
      OR lower((b.traveller->>'first') || ' ' || (b.traveller->>'last')) LIKE $${params.length})`);
  }
  return { sql: where.length ? "WHERE " + where.join(" AND ") : "", params };
}
const PAYMENT_SELECT = `SELECT p.id, p.kind, p.amount, p.provider, p.provider_ref, p.note, p.created_at, to_char(p.received_on, 'YYYY-MM-DD') AS received_on,
  b.ref, b.title, b.kind AS booking_kind, b.traveller, b.card_brand, b.card_last4, s.name AS recorded_by_name
  FROM payments p JOIN bookings b ON b.id = p.booking_id LEFT JOIN staff s ON s.id = p.recorded_by`;

router.get("/payments", wrap(async (req, res) => {
  const { sql, params } = paymentFilters(req.query);
  const [rows, sums] = await Promise.all([
    db.many(`${PAYMENT_SELECT} ${sql} ORDER BY p.received_on DESC, p.created_at DESC LIMIT 500`, params),
    db.one(`SELECT count(*)::int AS n,
        COALESCE(sum(p.amount) FILTER (WHERE p.kind = 'charge'), 0)::int AS received,
        COALESCE(sum(p.amount) FILTER (WHERE p.kind = 'charge' AND p.provider = 'wire'), 0)::int AS wire,
        COALESCE(sum(p.amount) FILTER (WHERE p.kind = 'charge' AND p.provider <> 'wire'), 0)::int AS card,
        COALESCE(sum(p.amount) FILTER (WHERE p.kind = 'refund'), 0)::int AS refunded
      FROM payments p JOIN bookings b ON b.id = p.booking_id ${sql}`, params)
  ]);
  res.json({ rows: rows.map((p) => ({ ...p, method: paymentMethodLabel(p), receipt_no: receiptNo(p.id) })), totals: { ...sums, net: sums.received - sums.refunded }, limited: rows.length === 500 });
}));

router.get("/payments.csv", wrap(async (req, res) => {
  const { sql, params } = paymentFilters(req.query);
  const rows = await db.many(`${PAYMENT_SELECT} ${sql} ORDER BY p.received_on DESC, p.created_at DESC`, params);
  const cols = ["date_received", "receipt", "booking_ref", "guest", "email", "booking", "method", "type", "amount", "reference", "note", "recorded_by", "recorded_at"];
  const cell = (v) => { const s = v instanceof Date ? v.toISOString() : String(v ?? ""); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; };
  const csv = [cols.join(",")].concat(rows.map((p) => [p.received_on, receiptNo(p.id), p.ref, `${p.traveller.first} ${p.traveller.last}`, p.traveller.email, p.title,
    paymentMethodLabel(p), p.kind, p.kind === "refund" ? -p.amount : p.amount, p.provider_ref, p.note, p.recorded_by_name || "system", p.created_at].map(cell).join(","))).join("\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="payments-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
}));

/* ---------- Receipts ---------- */
router.get("/receipts/:no", wrap(async (req, res) => {
  const id = receiptId(req.params.no);
  const r = id && await loadReceipt(id);
  if (!r) return res.status(404).type("text/plain").send("Receipt not found.");
  res.type("html").send(receiptPage(r, { back: `/admin/#/bookings/${encodeURIComponent(r.b.ref)}` }));
}));

router.post("/receipts/:no/email", wrap(async (req, res) => {
  const id = receiptId(req.params.no);
  const r = id && await loadReceipt(id);
  if (!r) return res.status(404).json({ error: "Receipt not found." });
  await emailReceipt(id);
  await audit(req, "email_receipt", "booking", r.b.ref, { receipt: r.no });
  res.json({ ok: true, to: r.b.traveller.email });
}));

/* ---------- Settings ---------- */
router.get("/settings", wrap(async (_req, res) => res.json(await getSettings())));

router.put("/settings", requireAdmin, wrap(async (req, res) => {
  const { values, error } = cleanSettings(req.body || {});
  if (error) return res.status(400).json({ error });
  const before = await getSettings();
  await saveSettings(values, req.staff.id);
  const changed = Object.keys(values).filter((k) => values[k] !== before[k]);
  if (changed.length) await audit(req, "update", "settings", null, Object.fromEntries(changed.map((k) => [k, values[k] || "(cleared)"])));
  res.json(await getSettings());
}));

/* ---------- Events ---------- */
router.get("/events", wrap(async (_req, res) => res.json({ events: await listEvents({ includeInactive: true }), categories: EVENT_CATEGORIES })));

async function putEvent(req, res, id) {
  const clean = cleanEvent(req.body || {});
  if (clean.error) return res.status(400).json({ error: clean.error });
  if (!id) {
    const base = slug(`${clean.event.title}-${clean.event.city}`) || "event";
    id = base;
    for (let n = 2; await db.one("SELECT id FROM events WHERE id = $1", [id]); n++) id = `${base}-${n}`;
  } else if (!(await db.one("SELECT id FROM events WHERE id = $1", [id]))) return res.status(404).json({ error: "Event not found." });
  await saveEvent(id, clean);
  await audit(req, req.params.id ? "update" : "create", "event", id, { title: clean.event.title, date: clean.event.starts_on, tickets: clean.tickets.length });
  res.status(req.params.id ? 200 : 201).json((await listEvents({ includeInactive: true })).find((e) => e.id === id));
}
router.post("/events", wrap((req, res) => putEvent(req, res, null)));
router.put("/events/:id", wrap((req, res) => putEvent(req, res, str(req.params.id, 80))));

/* ---------- Newsletter subscribers ---------- */
// Everyone who opted in: from the footer form or from their account settings.
const SUBSCRIBERS_SQL = `SELECT email, min(since) AS since, bool_or(account) AS account, max(name) AS name FROM (
    SELECT n.email, n.created_at AS since, false AS account, NULL AS name FROM newsletter n
    UNION ALL SELECT u.email, u.created_at, true, u.first_name || ' ' || u.last_name FROM users u WHERE u.newsletter
  ) x GROUP BY email ORDER BY min(since) DESC`;

router.get("/subscribers", wrap(async (_req, res) => res.json(await db.many(SUBSCRIBERS_SQL))));

router.get("/subscribers.csv", wrap(async (_req, res) => {
  const rows = await db.many(SUBSCRIBERS_SQL);
  const cell = (v) => { const s = v instanceof Date ? v.toISOString() : String(v ?? ""); return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${s.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : s; };
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="subscribers-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send([["email", "name", "has_account", "subscribed_on"].join(",")].concat(rows.map((r) => [r.email, r.name, r.account ? "yes" : "no", r.since].map(cell).join(","))).join("\n"));
}));

router.post("/subscribers/remove", wrap(async (req, res) => {
  const email = str(req.body && req.body.email, 160).toLowerCase();
  await db.query("DELETE FROM newsletter WHERE email = $1", [email]);
  await db.query("UPDATE users SET newsletter = false WHERE email = $1", [email]);
  await audit(req, "unsubscribe", "subscriber", email);
  res.json({ ok: true });
}));

/* ---------- Enquiries ---------- */
router.get("/enquiries", wrap(async (req, res) => {
  const params = [], where = [];
  if (req.query.status) { params.push(req.query.status); where.push(`e.status = $${params.length}`); }
  res.json(await db.many(`SELECT e.*, s.name AS assignee FROM enquiries e LEFT JOIN staff s ON s.id = e.assigned_to
    ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY (e.status = 'New') DESC, e.created_at DESC LIMIT 200`, params));
}));

router.patch("/enquiries/:id", wrap(async (req, res) => {
  const b = req.body || {};
  if (b.status && !["New", "In progress", "Closed"].includes(b.status)) return res.status(400).json({ error: "Invalid status." });
  const row = await db.one(`UPDATE enquiries SET status = COALESCE($2, status), assigned_to = CASE WHEN $3::boolean THEN $4::int ELSE assigned_to END WHERE id = $1 RETURNING *`,
    [num(req.params.id), b.status || null, b.assigned_to !== undefined, b.assigned_to ? num(b.assigned_to) : null]);
  if (!row) return res.status(404).json({ error: "Enquiry not found." });
  await audit(req, "update", "enquiry", row.id, { status: b.status, assigned_to: b.assigned_to });
  res.json(row);
}));

/* ---------- Customers ---------- */
router.get("/customers", wrap(async (req, res) => {
  const params = [];
  let where = "";
  if (req.query.q) { params.push(`%${str(req.query.q, 80).toLowerCase()}%`); where = "WHERE lower(u.email) LIKE $1 OR lower(u.first_name || ' ' || u.last_name) LIKE $1"; }
  res.json(await db.many(
    `SELECT u.id, u.email, u.first_name, u.last_name, u.phone, u.country, u.newsletter, u.created_at,
       count(b.id) FILTER (WHERE b.status NOT IN ('Cancelled','Pending payment'))::int AS bookings,
       COALESCE(sum(b.total) FILTER (WHERE b.status NOT IN ('Cancelled','Pending payment')),0)::int AS lifetime,
       max(b.created_at) AS last_booking
     FROM users u LEFT JOIN bookings b ON b.user_id = u.id ${where} GROUP BY u.id ORDER BY lifetime DESC, u.created_at DESC LIMIT 200`, params));
}));

router.get("/customers/:id", wrap(async (req, res) => {
  const u = await db.one("SELECT * FROM users WHERE id = $1", [num(req.params.id)]);
  if (!u) return res.status(404).json({ error: "Customer not found." });
  u.bookings = await db.many("SELECT ref, kind, title, start_date, total, amount_paid, status FROM bookings WHERE user_id = $1 AND status <> 'Pending payment' ORDER BY created_at DESC", [u.id]);
  res.json(u);
}));

/* ---------- Catalogue ---------- */
router.get("/catalog", wrap(async (_req, res) => res.json(await getCatalogue({ includeInactive: true }))));

router.get("/images", wrap(async (_req, res) => {
  const list = [];
  const p = IMG_DIR;
  if (fs.existsSync(p)) for (const f of fs.readdirSync(p)) if (/\.(jpe?g|png|webp|avif)$/i.test(f)) list.push(`assets/img/${f}`);
  res.json([...(await listUploads()), ...list]);
}));

router.post("/images", express.json({ limit: "8mb" }), wrap(async (req, res) => {
  const m = /^data:image\/(jpeg|png|webp|avif);base64,(.+)$/.exec(String((req.body && req.body.data) || ""));
  if (!m) return res.status(400).json({ error: "Please upload a JPEG, PNG, WebP or AVIF image." });
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 6 * 1024 * 1024) return res.status(400).json({ error: "Images must be under 6 MB." });
  const magic = buf.subarray(0, 12).toString("hex");
  const okType = { jpeg: magic.startsWith("ffd8ff"), png: magic.startsWith("89504e47"), webp: magic.startsWith("52494646") && magic.slice(16, 24) === "57454250", avif: buf.subarray(4, 12).toString() === "ftypavif" }[m[1]];
  if (!okType) return res.status(400).json({ error: "That file doesn't look like a valid image." });
  const name = `${Date.now()}-${crypto.randomBytes(4).toString("hex")}.${m[1] === "jpeg" ? "jpg" : m[1]}`;
  const saved = await saveUpload(name, buf, req.staff && req.staff.id);
  await audit(req, "upload", "image", name);
  res.status(201).json({ path: saved });
}));

const list = (v) => (Array.isArray(v) ? v : String(v || "").split("\n")).map((x) => str(x, 300)).filter(Boolean).slice(0, 30);
const image = (v) => { const s = str(v, 200); if (!/^assets\/img\/[\w\-./]+\.(jpe?g|png|webp|avif)$/i.test(s) || s.includes("..")) throw new BookingError("Please choose an image."); return s; };

router.put("/tours/:id", wrap(async (req, res) => saveTour(req, res, str(req.params.id, 80))));
router.post("/tours", wrap(async (req, res) => saveTour(req, res, null)));
async function saveTour(req, res, id) {
  const b = req.body || {};
  const t = { title: str(b.title, 120), region: str(b.region, 40), type: str(b.type, 40), place: str(b.place, 120), image: image(b.image),
    nights: Math.round(num(b.nights)), price: Math.round(num(b.price)), tag: str(b.tag, 40) || null, summary: str(b.summary, 600),
    highlights: list(b.highlights), itinerary: list(b.itinerary), includes: list(b.includes), active: b.active !== false, sort: Math.round(num(b.sort)) };
  if (!t.title || !t.region || !t.type || !t.place || t.nights < 1 || t.price < 1) return res.status(400).json({ error: "Title, region, style, place, nights and price are required." });
  const vals = [t.title, t.region, t.type, t.place, t.image, t.nights, t.price, t.tag, t.summary, JSON.stringify(t.highlights), JSON.stringify(t.itinerary), JSON.stringify(t.includes), t.active, t.sort];
  if (id) {
    const r = await db.one(`UPDATE tours SET title=$2, region=$3, type=$4, place=$5, image=$6, nights=$7, price=$8, tag=$9, summary=$10, highlights=$11, itinerary=$12, includes=$13, active=$14, sort=$15 WHERE id=$1 RETURNING id`, [id, ...vals]);
    if (!r) return res.status(404).json({ error: "Journey not found." });
  } else {
    id = slug(b.id || t.title);
    if (!id || (await db.one("SELECT id FROM tours WHERE id = $1", [id]))) id = `${id}-${crypto.randomBytes(2).toString("hex")}`;
    await db.query(`INSERT INTO tours (id, title, region, type, place, image, nights, price, tag, summary, highlights, itinerary, includes, active, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`, [id, ...vals]);
  }
  await audit(req, req.method === "POST" ? "create" : "update", "tour", id, { title: t.title, price: t.price, active: t.active });
  res.json({ id });
}

router.put("/hotels/:id", wrap(async (req, res) => saveHotel(req, res, str(req.params.id, 80))));
router.post("/hotels", wrap(async (req, res) => saveHotel(req, res, null)));
async function saveHotel(req, res, id) {
  const b = req.body || {};
  const h = { name: str(b.name, 120), place: str(b.place, 120), image: image(b.image), rating: Math.min(5, Math.max(1, Math.round(num(b.rating, 5)))), tag: str(b.tag, 40),
    summary: str(b.summary, 600), amenities: list(b.amenities), active: b.active !== false, sort: Math.round(num(b.sort)) };
  const rooms = (Array.isArray(b.rooms) ? b.rooms : []).map((r) => ({ id: r.id ? num(r.id) : null, name: str(r.name, 120), price: Math.round(num(r.price)) })).filter((r) => r.name && r.price > 0);
  if (!h.name || !h.place || !rooms.length) return res.status(400).json({ error: "Name, place and at least one priced room are required." });
  const vals = [h.name, h.place, h.image, h.rating, h.tag, h.summary, JSON.stringify(h.amenities), h.active, h.sort];
  if (id) {
    const r = await db.one("UPDATE hotels SET name=$2, place=$3, image=$4, rating=$5, tag=$6, summary=$7, amenities=$8, active=$9, sort=$10 WHERE id=$1 RETURNING id", [id, ...vals]);
    if (!r) return res.status(404).json({ error: "Hotel not found." });
  } else {
    id = slug(b.id || h.name);
    if (!id || (await db.one("SELECT id FROM hotels WHERE id = $1", [id]))) id = `${id}-${crypto.randomBytes(2).toString("hex")}`;
    await db.query("INSERT INTO hotels (id, name, place, image, rating, tag, summary, amenities, active, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [id, ...vals]);
  }
  // Sync rooms: update existing, insert new, remove dropped (existing bookings keep their own copy of room details).
  const keep = [];
  for (const [i, r] of rooms.entries()) {
    if (r.id) { const u = await db.one("UPDATE rooms SET name=$3, price=$4, sort=$5 WHERE id=$1 AND hotel_id=$2 RETURNING id", [r.id, id, r.name, r.price, i]); if (u) { keep.push(u.id); continue; } }
    const n = await db.one("INSERT INTO rooms (hotel_id, name, price, sort) VALUES ($1,$2,$3,$4) RETURNING id", [id, r.name, r.price, i]);
    keep.push(n.id);
  }
  await db.query(`DELETE FROM rooms WHERE hotel_id = $1 AND NOT (id = ANY($2::int[]))`, [id, keep]);
  await audit(req, req.method === "POST" ? "create" : "update", "hotel", id, { name: h.name, rooms: rooms.length, active: h.active });
  res.json({ id });
}

router.put("/aircraft/:id", wrap(async (req, res) => {
  const b = req.body || {}, id = str(req.params.id, 80);
  const a = { name: str(b.name, 80), model: str(b.model, 120), image: image(b.image), seats: Math.round(num(b.seats)), range: Math.round(num(b.range)),
    speed: Math.round(num(b.speed)), rate: Math.round(num(b.rate)), summary: str(b.summary, 600), active: b.active !== false };
  if (!a.name || a.seats < 1 || a.range < 100 || a.speed < 100 || a.rate < 100) return res.status(400).json({ error: "Please complete all aircraft fields with sensible values." });
  const r = await db.one("UPDATE aircraft SET name=$2, model=$3, image=$4, seats=$5, range_nm=$6, speed_kts=$7, hourly_rate=$8, summary=$9, active=$10 WHERE id=$1 RETURNING id",
    [id, a.name, a.model, a.image, a.seats, a.range, a.speed, a.rate, a.summary, a.active]);
  if (!r) return res.status(404).json({ error: "Aircraft not found." });
  await audit(req, "update", "aircraft", id, { rate: a.rate, active: a.active });
  res.json({ id });
}));

/* ---------- Promotions ---------- */
router.get("/promotions", wrap(async (_req, res) => res.json(await allPromotions())));

async function savePromotion(req, res, id) {
  const { value: p, error } = await cleanPromotion(req.body);
  if (error) return res.status(400).json({ error });
  const vals = [p.tour_id, p.headline, p.message, p.discount_pct, p.starts_on, p.ends_on, p.active, p.departure_on];
  if (id) {
    const r = await db.one(`UPDATE promotions SET tour_id=$2, headline=$3, message=$4, discount_pct=$5, starts_on=$6, ends_on=$7, active=$8, departure_on=$9, updated_at=now()
      WHERE id=$1 RETURNING id`, [id, ...vals]);
    if (!r) return res.status(404).json({ error: "Promotion not found." });
  } else {
    id = (await db.one(`INSERT INTO promotions (tour_id, headline, message, discount_pct, starts_on, ends_on, active, departure_on) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, vals)).id;
  }
  await audit(req, req.method === "POST" ? "create" : "update", "promotion", id,
    { headline: p.headline, journey: p.tour_id, discount: `${p.discount_pct}%`, runs: `${p.starts_on} to ${p.ends_on}`, departure: p.departure_on, active: p.active });
  res.json({ id });
}
router.post("/promotions", requireAdmin, wrap((req, res) => savePromotion(req, res, null)));
router.put("/promotions/:id", requireAdmin, wrap((req, res) => savePromotion(req, res, Math.round(num(req.params.id)))));

/* ---------- Bank accounts (view: all staff; change: admins only) ---------- */
router.get("/banks", wrap(async (_req, res) => res.json(await db.many("SELECT * FROM bank_accounts ORDER BY is_default DESC, active DESC, label"))));

// Any change to where guests send money is emailed to every admin, so an unexpected change is noticed quickly.
async function notifyBankChange(req, what, a) {
  const admins = await db.many("SELECT email FROM staff WHERE role = 'admin' AND active");
  const line = `${what}: "${a.label}" (${a.bank_name}, account ${maskAccount(a)}) by ${req.staff.name} <${req.staff.email}>.`;
  await Promise.all(admins.map((s) => sendEmail({ to: s.email, subject: "Bank transfer details changed",
    text: `${line} If you didn't expect this, sign in to the admin and check Bank accounts and the Activity log now.`,
    html: `<p>${line.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" }[c]))}</p><p>If you didn't expect this, sign in to the admin and check <strong>Bank accounts</strong> and the <strong>Activity log</strong> now.</p>` })));
}

// Prices are in USD, so only a USD account can receive guest transfers.
const SITE_CURRENCY = "USD";
const currencyError = `Only a ${SITE_CURRENCY} account can receive payments, because all prices on the website are in ${SITE_CURRENCY}.`;

async function makeDefault(id) {
  await db.query("UPDATE bank_accounts SET is_default = false WHERE is_default AND id <> $1", [id]);
  return db.one("UPDATE bank_accounts SET is_default = true, updated_at = now() WHERE id = $1 AND active RETURNING *", [id]);
}

router.post("/banks", requireAdmin, wrap(async (req, res) => {
  const { value: a, error } = cleanBank(req.body);
  if (error) return res.status(400).json({ error });
  if (req.body.is_default && a.currency !== SITE_CURRENCY) return res.status(400).json({ error: currencyError });
  let row = await db.one(`INSERT INTO bank_accounts (label, account_name, bank_name, bank_address, currency, account_number, routing_number, iban, swift, instructions, active)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [a.label, a.account_name, a.bank_name, a.bank_address, a.currency, a.account_number, a.routing_number, a.iban, a.swift, a.instructions, a.active]);
  const hasDefault = await db.one("SELECT id FROM bank_accounts WHERE is_default AND active");
  if ((req.body.is_default || !hasDefault) && row.active && row.currency === SITE_CURRENCY) row = await makeDefault(row.id);
  await audit(req, "create", "bank_account", row.id, { label: row.label, account: maskAccount(row), receiving: row.is_default });
  await notifyBankChange(req, row.is_default ? "New receiving bank account added" : "Bank account added", row);
  res.status(201).json(row);
}));

router.put("/banks/:id", requireAdmin, wrap(async (req, res) => {
  const id = Math.round(num(req.params.id));
  const before = await db.one("SELECT * FROM bank_accounts WHERE id = $1", [id]);
  if (!before) return res.status(404).json({ error: "Bank account not found." });
  const { value: a, error } = cleanBank(req.body);
  if (error) return res.status(400).json({ error });
  if ((req.body.is_default || before.is_default) && a.active && a.currency !== SITE_CURRENCY) return res.status(400).json({ error: currencyError });
  let row = await db.one(`UPDATE bank_accounts SET label=$2, account_name=$3, bank_name=$4, bank_address=$5, currency=$6, account_number=$7, routing_number=$8,
      iban=$9, swift=$10, instructions=$11, active=$12, is_default = (is_default AND $12), updated_at = now() WHERE id = $1 RETURNING *`,
    [id, a.label, a.account_name, a.bank_name, a.bank_address, a.currency, a.account_number, a.routing_number, a.iban, a.swift, a.instructions, a.active]);
  if (req.body.is_default && row.active && !row.is_default) row = await makeDefault(id);
  const changed = ["account_name", "bank_name", "account_number", "routing_number", "iban", "swift", "currency"].filter((k) => before[k] !== row[k]);
  await audit(req, "update", "bank_account", id, { label: row.label, account: maskAccount(row), changed: changed.join(", ") || "(details)", active: row.active, receiving: row.is_default });
  if (changed.length || before.is_default !== row.is_default || before.active !== row.active) await notifyBankChange(req, "Bank account changed", row);
  res.json(row);
}));

router.post("/banks/:id/default", requireAdmin, wrap(async (req, res) => {
  const id = Math.round(num(req.params.id));
  const acct = await db.one("SELECT currency FROM bank_accounts WHERE id = $1", [id]);
  if (acct && acct.currency !== SITE_CURRENCY) return res.status(400).json({ error: currencyError });
  const row = await makeDefault(id);
  if (!row) return res.status(400).json({ error: "Only an active bank account can receive payments." });
  await audit(req, "set_receiving", "bank_account", id, { label: row.label, account: maskAccount(row) });
  await notifyBankChange(req, "Receiving bank account switched", row);
  res.json(row);
}));

/* ---------- Staff (admins only) ---------- */
router.get("/staff", wrap(async (_req, res) => res.json(await db.many("SELECT id, email, name, role, active, last_login_at, created_at FROM staff ORDER BY active DESC, name"))));

router.post("/staff", requireAdmin, wrap(async (req, res) => {
  const b = req.body || {};
  const email = str(b.email, 160).toLowerCase(), name = str(b.name, 120), role = b.role === "admin" ? "admin" : "designer", password = String(b.password || "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name) return res.status(400).json({ error: "Please enter a name and valid email." });
  if (password.length < 10) return res.status(400).json({ error: "Passwords must be at least 10 characters." });
  if (await db.one("SELECT id FROM staff WHERE email = $1", [email])) return res.status(409).json({ error: "A staff member with that email already exists." });
  const s = await db.one("INSERT INTO staff (email, name, role, password_hash) VALUES ($1,$2,$3,$4) RETURNING id, email, name, role, active", [email, name, role, await hashPassword(password)]);
  await audit(req, "create", "staff", s.id, { email, role });
  res.status(201).json(s);
}));

router.patch("/staff/:id", requireAdmin, wrap(async (req, res) => {
  const id = num(req.params.id), b = req.body || {};
  if (id === req.staff.id && (b.active === false || b.role === "designer")) return res.status(400).json({ error: "You can't deactivate or demote your own account." });
  if (b.password !== undefined && String(b.password).length < 10) return res.status(400).json({ error: "Passwords must be at least 10 characters." });
  const s = await db.one(
    `UPDATE staff SET role = COALESCE($2, role), active = COALESCE($3, active), password_hash = COALESCE($4, password_hash) WHERE id = $1 RETURNING id, email, name, role, active`,
    [id, b.role === "admin" || b.role === "designer" ? b.role : null, typeof b.active === "boolean" ? b.active : null, b.password ? await hashPassword(String(b.password)) : null]);
  if (!s) return res.status(404).json({ error: "Staff member not found." });
  if (b.active === false || b.password) await db.query("DELETE FROM sessions WHERE kind = 'staff' AND subject_id = $1", [id]);
  await audit(req, "update", "staff", id, { role: b.role, active: b.active, password: b.password ? "(changed)" : undefined });
  res.json(s);
}));

router.get("/audit", wrap(async (_req, res) => res.json(await db.many(
  "SELECT a.*, s.name AS staff FROM audit_log a LEFT JOIN staff s ON s.id = a.staff_id ORDER BY a.created_at DESC LIMIT 200"))));
