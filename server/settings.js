/* Admin-controlled site settings: the WhatsApp community link given to paying guests and the WhatsApp support line. */
import { db } from "./db.js";

const str = (v, max) => String(v ?? "").trim().slice(0, max);

export const SETTINGS = {
  whatsapp_group_link: { label: "WhatsApp group link", max: 200 },
  whatsapp_support_number: { label: "WhatsApp support number", max: 20 },
  whatsapp_support_message: { label: "Opening message", max: 300 }
};

export async function getSettings() {
  const rows = await db.many("SELECT key, value FROM settings");
  const out = Object.fromEntries(Object.keys(SETTINGS).map((k) => [k, ""]));
  rows.forEach((r) => { if (r.key in out) out[r.key] = r.value; });
  return out;
}

export const isGroupLink = (v) => /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9]{10,40}$/.test(v);

/** Validate and normalise an update. Returns { values } or { error }. */
export function cleanSettings(body = {}) {
  const values = {};
  if ("whatsapp_group_link" in body) {
    const v = str(body.whatsapp_group_link, 200).replace(/[?#].*$/, "");
    if (v && !isGroupLink(v)) return { error: "The group link must be a WhatsApp invite link, like https://chat.whatsapp.com/AbCdEf123456. In WhatsApp: open the group → Invite via link → Copy link." };
    values.whatsapp_group_link = v;
  }
  if ("whatsapp_support_number" in body) {
    const raw = str(body.whatsapp_support_number, 30);
    const digits = raw.replace(/[^\d]/g, "");
    if (raw && (digits.length < 8 || digits.length > 15)) return { error: "Enter the WhatsApp number in international format, with the country code, e.g. +44 7700 900123." };
    if (raw && /^0/.test(raw.replace(/^\+/, ""))) return { error: "Start the number with its country code (e.g. +44), not a leading 0." };
    values.whatsapp_support_number = digits;
  }
  if ("whatsapp_support_message" in body) values.whatsapp_support_message = str(body.whatsapp_support_message, 300);
  return { values };
}

export async function saveSettings(values, staffId) {
  for (const [key, value] of Object.entries(values)) {
    await db.query(`INSERT INTO settings (key, value, updated_by, updated_at) VALUES ($1,$2,$3,now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`, [key, value, staffId]);
  }
}

/** What the public site may know: only the support line, never the group link. */
export async function publicContact() {
  const s = await getSettings();
  return { whatsapp: s.whatsapp_support_number || null, whatsappMessage: s.whatsapp_support_message || "Hello Pleasure Empire, I'd like some help with" };
}

/** The group invite a guest gets once their payment is approved: the event's own group if it has one, otherwise the main one. */
export async function groupLinkFor(b) {
  if (!b || b.status === "Cancelled" || b.status === "Pending payment" || !(b.amount_paid > 0)) return null;
  if (b.kind === "Event" && b.item_id) {
    const e = await db.one("SELECT whatsapp_link FROM events WHERE id = $1", [b.item_id]);
    if (e && e.whatsapp_link) return e.whatsapp_link;
  }
  const s = await getSettings();
  return s.whatsapp_group_link || null;
}
