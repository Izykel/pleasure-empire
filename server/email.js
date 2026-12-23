/* Transactional email. Uses Resend when RESEND_API_KEY is set; otherwise logs to the console. */
import { config } from "./config.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => (n < 0 ? "−$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");

function layout(title, body) {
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
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.email.resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: config.email.from, to: [to], subject, html, text })
  });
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

export function bookingEmail(b) {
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
    text: `${status} Reference ${b.ref}. Total ${money(b.total)}, paid ${money(b.amount_paid)}.${bankText}`,
    html: layout(`Thank you, ${b.traveller.first}`, `<p>${esc(status)}</p>
      <p style="font-family:Georgia,serif;font-size:22px;letter-spacing:2px;border:1px solid #e6ede8;display:inline-block;padding:10px 18px">${esc(b.ref)}</p>${bankHtml}
      <h2 style="font-family:Georgia,serif;font-weight:normal;margin:24px 0 6px">${esc(b.title)}</h2><p style="color:#4a6359;margin:0 0 12px">${esc(b.subtitle)}</p>
      <table width="100%" style="font-size:14px;border-top:1px solid #e6ede8">${rows}
      <tr><td style="padding:10px 0;border-top:1px solid #e6ede8"><strong>Total</strong></td><td align="right" style="border-top:1px solid #e6ede8"><strong>${money(b.total)}</strong></td></tr>
      <tr><td style="color:#4a6359">Paid today</td><td align="right">${money(b.amount_paid)}</td></tr></table>
      <p style="margin-top:24px"><a href="${esc(config.baseUrl)}/account.html" style="color:#245a46">Manage your booking</a></p>`)
  });
}
