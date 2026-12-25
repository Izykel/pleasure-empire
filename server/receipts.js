/* Receipts: one for every payment and refund, numbered from the payment's id (PE-R000123). */
import { db } from "./db.js";
import { config } from "./config.js";
import { sendEmail, layout, esc, money } from "./email.js";

export const receiptNo = (id) => `PE-R${String(id).padStart(6, "0")}`;
export const receiptId = (no) => { const m = /^PE-R(\d{1,9})$/i.exec(String(no || "").trim()); return m ? Number(m[1]) : null; };

const fmtDay = (iso) => new Date(`${String(iso).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** A payment with its booking and the running totals as they stood once it was made. */
export async function loadReceipt(paymentId) {
  const p = await db.one("SELECT p.*, to_char(p.received_on, 'YYYY-MM-DD') AS received_on FROM payments p WHERE p.id = $1", [paymentId]);
  if (!p) return null;
  const b = await db.one("SELECT * FROM bookings WHERE id = $1", [p.booking_id]);
  const t = await db.one(`SELECT COALESCE(sum(amount) FILTER (WHERE kind = 'charge'), 0)::int AS paid,
      COALESCE(sum(amount) FILTER (WHERE kind = 'refund'), 0)::int AS refunded FROM payments WHERE booking_id = $1 AND id <= $2`, [b.id, p.id]);
  return { p, b, no: receiptNo(p.id), paid: t.paid, refunded: t.refunded, balance: b.status === "Cancelled" ? 0 : Math.max(0, b.total - t.paid) };
}

function methodText(p, b) {
  const card = b.card_last4 ? `${b.card_brand || "Card"} ending ${b.card_last4}` : "Card";
  const demo = p.provider === "mock" ? " (demo, no money moved)" : "";
  if (p.kind === "refund") return (b.payment_method === "wire" ? "Your bank account" : card) + demo;
  return (p.provider === "wire" ? "Bank transfer" : card) + demo;
}

/** The rows every receipt shows, as [label, value] pairs. */
function receiptRows(r) {
  const { p, b } = r, t = b.traveller || {};
  const rows = [
    ["Receipt number", r.no],
    [p.kind === "refund" ? "Date refunded" : "Date received", fmtDay(p.received_on || p.created_at)],
    ["Booking reference", b.ref],
    ["Lead traveller", `${t.first || ""} ${t.last || ""}`.trim()],
    [p.kind === "refund" ? "Refunded to" : "Paid by", methodText(p, b)]
  ];
  if (p.provider === "wire" && p.provider_ref) rows.push(["Bank reference", p.provider_ref]);
  if (p.provider === "stripe" && p.provider_ref) rows.push(["Transaction", p.provider_ref]);
  return rows;
}

function summaryRows(r) {
  const { b } = r;
  const rows = [["Booking total", money(b.total)], ["Paid to date", money(r.paid)]];
  if (r.refunded) rows.push(["Refunded to date", money(r.refunded)]);
  if (b.status === "Cancelled") rows.push(["Status", "Booking cancelled"]);
  else rows.push(["Balance remaining", r.balance ? `${money(r.balance)}${b.balance_due_date ? ` (due ${fmtDay(b.balance_due_date instanceof Date ? b.balance_due_date.toISOString() : b.balance_due_date)})` : ""}` : "Paid in full"]);
  return rows;
}

const heading = (r) => r.p.kind === "refund" ? "Refund receipt" : "Payment receipt";
const trip = (b) => `${b.title}${b.start_date ? `, ${fmtDay(b.start_date instanceof Date ? b.start_date.toISOString() : b.start_date)}` : ""}`;

/** A standalone, printable receipt page. */
export function receiptPage(r, { back = "/account.html" } = {}) {
  const { p, b } = r;
  const tr = (rows) => rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(r.no)} · Pleasure Empire</title>
<link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@400;500&family=Jost:wght@300;400;500&display=swap" rel="stylesheet">
<style>
  :root { --green: #0c241c; --ink: #0f2a21; --soft: #4a6359; --line: #e3e9e4; --gold: #b8913f; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #f3f6f2; color: var(--ink); font: 300 15px/1.6 Jost, Helvetica, Arial, sans-serif; font-variant-numeric: lining-nums; }
  .bar { max-width: 760px; margin: 24px auto 0; padding: 0 20px; display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .bar a, .bar button { font: 500 11px/1 Jost, sans-serif; letter-spacing: .16em; text-transform: uppercase; color: var(--ink); background: none; border: 1px solid var(--ink); padding: 13px 20px; cursor: pointer; text-decoration: none; }
  .bar button { background: var(--green); color: #fff; border-color: var(--green); }
  .sheet { max-width: 760px; margin: 16px auto 40px; background: #fff; }
  header { background: var(--green); color: #fff; padding: 32px 40px; display: flex; justify-content: space-between; align-items: flex-end; gap: 20px; flex-wrap: wrap; }
  header .brand { font: 400 28px/1 "Cormorant Garamond", Georgia, serif; letter-spacing: .04em; }
  header .brand small { display: block; font: 400 11px/1.6 Jost, sans-serif; letter-spacing: .18em; text-transform: uppercase; opacity: .7; margin-top: 8px; }
  header .no { text-align: right; font-size: 12px; letter-spacing: .14em; text-transform: uppercase; opacity: .85; }
  header .no strong { display: block; font: 400 22px/1.2 "Cormorant Garamond", Georgia, serif; letter-spacing: .06em; text-transform: none; opacity: 1; }
  main { padding: 36px 40px 40px; }
  h1 { font: 400 34px/1.1 "Cormorant Garamond", Georgia, serif; margin: 0 0 6px; }
  .trip { color: var(--soft); margin: 0 0 28px; }
  .amount { border: 1px solid var(--line); padding: 22px 24px; display: flex; justify-content: space-between; align-items: baseline; gap: 16px; margin-bottom: 28px; flex-wrap: wrap; }
  .amount span { font-size: 12px; letter-spacing: .16em; text-transform: uppercase; color: var(--soft); }
  .amount strong { font: 500 34px/1 "Cormorant Garamond", Georgia, serif; color: var(--gold); }
  table { width: 100%; border-collapse: collapse; margin-bottom: 26px; }
  th, td { padding: 10px 0; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
  th { font-weight: 400; color: var(--soft); width: 42%; }
  td { text-align: right; word-break: break-word; }
  h2 { font: 400 20px/1.2 "Cormorant Garamond", Georgia, serif; margin: 6px 0 8px; }
  .note { font-size: 13px; color: var(--soft); margin: 0; }
  footer { border-top: 1px solid var(--line); padding: 18px 40px; font-size: 12px; color: var(--soft); }
  @media (max-width: 560px) { header, main, footer { padding-left: 22px; padding-right: 22px; } th { width: 46%; } }
  @media print { body { background: #fff; } .bar { display: none; } .sheet { margin: 0; max-width: none; }
    header { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style></head><body>
<div class="bar"><a href="${esc(back)}">← Back</a><button type="button" onclick="window.print()">Print or save as PDF</button></div>
<article class="sheet">
  <header><div class="brand">Pleasure Empire<small>Pleasure Empire Travel Ltd</small></div><div class="no">${esc(heading(r))}<strong>${esc(r.no)}</strong></div></header>
  <main>
    <h1>${p.kind === "refund" ? "Refund issued" : "Payment received, thank you"}</h1>
    <p class="trip">${esc(b.kind)} · ${esc(trip(b))}</p>
    <div class="amount"><span>${p.kind === "refund" ? "Amount refunded" : "Amount received"}</span><strong>${money(p.amount)} USD</strong></div>
    <table>${tr(receiptRows(r))}</table>
    <h2>Booking account</h2>
    <table>${tr(summaryRows(r))}</table>
    ${p.kind === "refund" && b.payment_method !== "wire" ? `<p class="note">Card refunds usually reach your statement within 5 to 10 business days.</p>` : ""}
  </main>
  <footer>Pleasure Empire Travel Ltd · 24/7 concierge +1 800 555 0199 · Keep this receipt for your records. Issued ${esc(fmtDay(new Date().toISOString()))}.</footer>
</article></body></html>`;
}

/** Email the guest the receipt for one payment. Never throws: a failed email must not undo a payment. */
export async function emailReceipt(paymentId) {
  try {
    const r = await loadReceipt(paymentId);
    if (!r) return;
    const { p, b } = r, t = b.traveller || {};
    const rows = (list) => list.map(([k, v]) => `<tr><td style="padding:6px 0;color:#4a6359">${esc(k)}</td><td align="right">${esc(v)}</td></tr>`).join("");
    const link = `${config.baseUrl}/api/me/receipts/${r.no}`;
    const verb = p.kind === "refund" ? "refunded" : "received";
    await sendEmail({
      to: t.email, subject: `${heading(r)} ${r.no} · ${b.ref}`,
      text: `${heading(r)} ${r.no}. We ${verb} ${money(p.amount)} for booking ${b.ref} (${b.title}). Paid to date ${money(r.paid)} of ${money(b.total)}.${r.refunded ? ` Refunded to date ${money(r.refunded)}.` : ""}${r.balance ? ` Balance remaining ${money(r.balance)}.` : ""} View or print: ${link}`,
      html: layout(p.kind === "refund" ? `Refund issued, ${t.first || ""}` : `Payment received, ${t.first || ""}`, `
        <p>We ${verb} <strong>${money(p.amount)}</strong> for your booking ${esc(b.ref)}, ${esc(b.title)}.</p>
        <table width="100%" style="font-size:14px;border-top:1px solid #e6ede8;margin-top:16px">${rows(receiptRows(r))}</table>
        <p style="font-family:Georgia,serif;font-size:18px;margin:22px 0 4px">Booking account</p>
        <table width="100%" style="font-size:14px;border-top:1px solid #e6ede8">${rows(summaryRows(r))}</table>
        <p style="margin-top:24px"><a href="${esc(link)}" style="color:#245a46">View or print this receipt</a> (sign in with ${esc(t.email)})</p>`)
    });
  } catch (e) { console.error("[receipt] email failed", e.message); }
}

/** Receipts for a list of bookings, as the guest's account page shows them. */
export async function receiptsFor(bookingIds) {
  if (!bookingIds.length) return [];
  const rows = await db.many(`SELECT id, booking_id, kind, amount, provider, to_char(received_on, 'YYYY-MM-DD') AS received_on
    FROM payments WHERE booking_id = ANY($1::int[]) ORDER BY id`, [bookingIds]);
  return rows.map((p) => ({ bookingId: p.booking_id, no: receiptNo(p.id), kind: p.kind, amount: p.amount, date: p.received_on,
    method: p.kind === "refund" ? "Refund" : p.provider === "wire" ? "Bank transfer" : "Card" }));
}
