/* Transactional email. Uses Resend when RESEND_API_KEY is set; otherwise logs to the console. */
import { config } from "./config.js";
import { groupLinkFor } from "./settings.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const money = (n) => (n < 0 ? "−$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");

export function layout(title, body) {
  return `<!DOCTYPE html><html><body style="margin:0;background:#f3f6f2;font-family:Helvetica,Arial,sans-serif;color:#0f2a21">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
  <table width="560" cellpadding="0" cellspacing="0" style="background:#fff;max-width:560px">
    <tr><td style="background:#0c241c;color:#fff;padding:28px 36px;font-family:Georgia,serif;font-size:22px;letter-spacing:1px">Pleasure Empire</td></tr>
    <tr><td style="padding:36px"><h1 style="font-family:Georgia,serif;font-weight:normal;font-size:28px;margin:0 0 18px">${esc(title)}</h1>${body}</td></tr>
    <tr><td style="padding:20px 36px;border-top:1px solid #e6ede8;font-size:12px;color:#4a6359">Pleasure Empire Travel Ltd · 24/7 concierge +1 800 555 0199</td></tr>
  </table></td></tr></table></body></html>`;
}

export async function sendEmail({ to, subject, html, text }) {
  if (!config.email.resendKey) {
    console.log(`\n[email] (not sent: no RESEND_API_KEY) To: ${to}\n        Subject: ${subject}\n        ${text || ""}\n`);
    return { delivered: false };
  }
  let res;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.email.resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: config.email.from, to: [to], subject, html, text })
    });
  } catch (e) { console.error("[email] could not reach Resend", e.message); return { delivered: false }; }
  if (!res.ok) { console.error("[email] Resend error", res.status, await res.text()); return { delivered: false }; }
  return { delivered: true };
}

export function magicLinkEmail(to, link) {
  return sendEmail({
    to, subject: "Your Pleasure Empire sign-in link",
    text: `Sign in to Pleasure Empire: ${link} (valid for 20 minutes)`,
    html: layout("Sign in to your account", `<p>Use the button below to sign in. The link works once and expires in 20 minutes.</p>
      <p style="margin:28px 0"><a href="${esc(link)}" style="background:#123327;color:#fff;padding:14px 28px;text-decoration:none;letter-spacing:2px;font-size:12px;text-transform:uppercase">Sign in</a></p>
      <p style="font-size:13px;color:#4a6359">If you didn't request this, you can ignore this email.</p>`)
  });
}

// Bank transfer instructions as [label, value] pairs, skipping blanks.
export function bankRows(bank) {
  return [["Account holder", bank.accountName], ["Bank", bank.bankName], ["Bank address", bank.bankAddress], ["Account number", bank.accountNumber],
    ["Routing / sort code", bank.routingNumber], ["IBAN", bank.iban], ["SWIFT / BIC", bank.swift], ["Currency", bank.currency]].filter(([, v]) => v);
}

export async function bookingEmail(b) {
  const group = await groupLinkFor(b);
  const groupHtml = group ? `<div style="background:#f3f6f2;padding:20px 22px;margin:22px 0">
      <p style="margin:0 0 8px;font-family:Georgia,serif;font-size:18px">Join our WhatsApp group</p>
      <p style="margin:0 0 14px">Your payment is approved. Join the Pleasure Empire group on WhatsApp for updates, meet-ups and on-the-day details.</p>
      <a href="${esc(group)}" style="background:#123327;color:#fff;padding:12px 24px;text-decoration:none;letter-spacing:2px;font-size:12px;text-transform:uppercase">Join the group</a>
      <p style="margin:12px 0 0;font-size:12px;color:#4a6359">This link is for paying guests. Please don't share it.</p></div>` : "";
  const rows = (b.details || []).map(([k, v]) => `<tr><td style="padding:6px 0;color:#4a6359">${esc(k)}</td><td align="right">${esc(v)}</td></tr>`).join("");
  const wire = b.status === "Awaiting payment" && b.bank;
  const bankHtml = wire ? `<div style="background:#f3f6f2;padding:20px 22px;margin:22px 0">
      <p style="margin:0 0 10px;font-family:Georgia,serif;font-size:18px">Bank transfer details</p>
      <p style="margin:0 0 12px">Please transfer <strong>${money(b.due_now)}</strong> within 72 hours, quoting <strong>${esc(b.ref)}</strong> as the payment reference.</p>
      <table width="100%" style="font-size:14px">${bankRows(b.bank).map(([k, v]) => `<tr><td style="padding:4px 0;color:#4a6359">${esc(k)}</td><td align="right" style="font-family:Menlo,Consolas,monospace">${esc(v)}</td></tr>`).join("")}
      <tr><td style="padding:4px 0;color:#4a6359">Payment reference</td><td align="right" style="font-family:Menlo,Consolas,monospace"><strong>${esc(b.ref)}</strong></td></tr></table>
      ${b.bank.instructions ? `<p style="margin:12px 0 0;font-size:13px;color:#4a6359">${esc(b.bank.instructions)}</p>` : ""}
      <p style="margin:12px 0 0;font-size:12px;color:#4a6359">We will never email you new bank details. If you receive a message asking you to pay a different account, call us on +1 800 555 0199 before paying.</p></div>` : "";
  const bankText = wire ? ` Transfer ${money(b.due_now)} quoting ${b.ref} to: ${bankRows(b.bank).map(([k, v]) => `${k}: ${v}`).join("; ")}.` : "";
  const status = b.status === "Awaiting payment" ? "Your reservation is held for 72 hours while we wait for your bank transfer."
    : b.status === "Awaiting confirmation" ? "Your charter manager is confirming the aircraft and crew and will call you within the hour."
    : "Your booking is confirmed.";
  return sendEmail({
    to: b.traveller.email, subject: `Booking ${b.ref}: ${b.title}`,
    text: `${status} Reference ${b.ref}. Total ${money(b.total)}, paid ${money(b.amount_paid)}.${bankText}${group ? ` Join our WhatsApp group: ${group}` : ""}`,
    html: layout(`Thank you, ${b.traveller.first}`, `<p>${esc(status)}</p>
      <p style="font-family:Georgia,serif;font-size:22px;letter-spacing:2px;border:1px solid #e6ede8;display:inline-block;padding:10px 18px">${esc(b.ref)}</p>${bankHtml}${groupHtml}
      <h2 style="font-family:Georgia,serif;font-weight:normal;margin:24px 0 6px">${esc(b.title)}</h2><p style="color:#4a6359;margin:0 0 12px">${esc(b.subtitle)}</p>
      <table width="100%" style="font-size:14px;border-top:1px solid #e6ede8">${rows}
      <tr><td style="padding:10px 0;border-top:1px solid #e6ede8"><strong>Total</strong></td><td align="right" style="border-top:1px solid #e6ede8"><strong>${money(b.total)}</strong></td></tr>
      <tr><td style="color:#4a6359">Paid today</td><td align="right">${money(b.amount_paid)}</td></tr></table>
      <p style="margin-top:24px"><a href="${esc(config.baseUrl)}/account.html" style="color:#245a46">Manage your booking</a></p>`)
  });
}

const btn = (href, label) => `<p style="margin:26px 0"><a href="${esc(href)}" style="background:#123327;color:#fff;padding:14px 28px;text-decoration:none;letter-spacing:2px;font-size:12px;text-transform:uppercase">${esc(label)}</a></p>`;
const day = (d) => new Date(`${(d instanceof Date ? d.toISOString() : String(d)).slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Sent whenever a booking is cancelled, by the guest or by staff. */
export function cancellationEmail(b, refunded) {
  const t = b.traveller || {};
  const refundLine = refunded > 0 ? `${money(refunded)} has been refunded to your original payment method. You'll receive a separate refund receipt.` : "No refund is due on this booking.";
  return sendEmail({
    to: t.email, subject: `Booking ${b.ref} cancelled`,
    text: `Your booking ${b.ref} (${b.title}) has been cancelled. ${refundLine} Questions? Call +1 800 555 0199.`,
    html: layout(`Your booking is cancelled`, `<p>Your booking <strong>${esc(b.ref)}</strong>, ${esc(b.title)}, has been cancelled.</p>
      <p>${esc(refundLine)}</p><p style="color:#4a6359">If you didn't expect this, call your concierge on +1 800 555 0199.</p>`)
  });
}

/** Sent by the housekeeping job ahead of a deposit booking's balance due date. */
export function balanceReminderEmail(b) {
  const t = b.traveller || {}, balance = b.total - b.amount_paid;
  const how = b.payment_method === "wire" ? `Please transfer ${money(balance)} quoting ${b.ref}. The bank details are in your account.` : `You can pay it from your account in a few clicks.`;
  return sendEmail({
    to: t.email, subject: `Balance due ${day(b.balance_due_date)} · ${b.ref}`,
    text: `The balance of ${money(balance)} for ${b.title} (${b.ref}) is due by ${day(b.balance_due_date)}. ${how} ${config.baseUrl}/account.html`,
    html: layout(`Your balance is due soon`, `<p>The balance of <strong>${money(balance)}</strong> for ${esc(b.title)} (${esc(b.ref)}) is due by <strong>${esc(day(b.balance_due_date))}</strong>.</p>
      <p>${esc(how)}</p>${btn(`${config.baseUrl}/account.html`, b.payment_method === "wire" ? "View bank details" : "Pay balance")}`)
  });
}

/** Sent 48 hours into a 72-hour bank transfer hold when nothing has arrived yet. */
export function wireReminderEmail(b) {
  const t = b.traveller || {};
  return sendEmail({
    to: t.email, subject: `We're holding your reservation · ${b.ref}`,
    text: `We haven't yet received your bank transfer of ${money(b.due_now)} for ${b.title} (${b.ref}). If you've already sent it, thank you: transfers can take 1 to 2 business days. Otherwise please send it quoting ${b.ref}. Bank details: ${config.baseUrl}/account.html`,
    html: layout(`We're holding your reservation`, `<p>We haven't yet received your bank transfer of <strong>${money(b.due_now)}</strong> for ${esc(b.title)} (${esc(b.ref)}).</p>
      <p>If you've already sent it, thank you: international transfers can take 1 to 2 business days to arrive. Otherwise please send it quoting <strong>${esc(b.ref)}</strong> as the reference.</p>
      ${btn(`${config.baseUrl}/account.html`, "View bank details")}<p style="font-size:12px;color:#4a6359">We will never email you new bank details. If anyone asks you to pay a different account, call +1 800 555 0199 first.</p>`)
  });
}
