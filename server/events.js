/* Events (raves, carnivals, hangouts) and their ticket tiers.
   Tickets sold are counted from bookings, so a cancelled booking frees its tickets automatically.
   An unpaid card checkout holds its tickets for an hour; a bank-transfer booking holds them until it is cancelled. */
import { db } from "./db.js";
import { isGroupLink } from "./settings.js";

export const EVENT_CATEGORIES = ["Rave", "Carnival", "Hangout", "Festival", "Party"];
export const MAX_TICKETS_PER_ORDER = 10;

const HELD = `b.kind = 'Event' AND b.status <> 'Cancelled' AND (b.status <> 'Pending payment' OR b.created_at > now() - interval '1 hour')`;

/** Tickets sold (or held) per tier id. */
export async function ticketsTaken(ticketIds) {
  if (!ticketIds.length) return {};
  const rows = await db.many(`SELECT b.spec->>'ticketId' AS id, COALESCE(sum(b.guests), 0)::int AS n FROM bookings b
    WHERE ${HELD} AND b.spec->>'ticketId' = ANY($1::text[]) GROUP BY 1`, [ticketIds.map(String)]);
  return Object.fromEntries(rows.map((r) => [r.id, r.n]));
}

const DATE_SQL = "to_char(starts_on, 'YYYY-MM-DD') AS starts_day, to_char(ends_on, 'YYYY-MM-DD') AS ends_day";

/** Events with their tiers and availability. Public: active, not yet over, active tiers only. */
export async function listEvents({ includeInactive = false } = {}) {
  const events = await db.many(`SELECT *, ${DATE_SQL} FROM events
    ${includeInactive ? "" : "WHERE active AND COALESCE(ends_on, starts_on) >= current_date"} ORDER BY starts_on, title`);
  if (!events.length) return [];
  const tiers = await db.many(`SELECT * FROM event_tickets WHERE event_id = ANY($1::text[]) ${includeInactive ? "" : "AND active"} ORDER BY sort, price`, [events.map((e) => e.id)]);
  const taken = await ticketsTaken(tiers.map((t) => t.id));
  const today = new Date().toISOString().slice(0, 10);
  return events.map((e) => {
    const tickets = tiers.filter((t) => t.event_id === e.id).map((t) => {
      const sold = taken[String(t.id)] || 0;
      return { id: t.id, name: t.name, description: t.description, price: t.price, capacity: t.capacity, sold, remaining: Math.max(0, t.capacity - sold), active: t.active };
    });
    const onSale = e.active && e.sales_open && e.starts_day >= today;
    const remaining = tickets.filter((t) => t.active).reduce((s, t) => s + t.remaining, 0);
    return {
      id: e.id, title: e.title, category: e.category, venue: e.venue, city: e.city, startsOn: e.starts_day, endsOn: e.ends_day,
      startTime: e.start_time, endTime: e.end_time, image: e.image, summary: e.summary, description: e.description,
      salesOpen: e.sales_open, active: e.active, onSale, soldOut: onSale && remaining === 0, remaining,
      fromPrice: tickets.filter((t) => t.active).reduce((m, t) => Math.min(m, t.price), Infinity),
      tickets, ...(includeInactive ? { whatsappLink: e.whatsapp_link } : {})
    };
  }).map((e) => ({ ...e, fromPrice: Number.isFinite(e.fromPrice) ? e.fromPrice : null }));
}

/* ---------- Admin input ---------- */
const s = (v, max = 200) => String(v ?? "").trim().slice(0, max);
const day = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(s(v, 10)) && !Number.isNaN(Date.parse(s(v, 10))) ? s(v, 10) : null);
const time = (v) => { const t = s(v, 5); return /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : ""; };

export function cleanEvent(b = {}) {
  const e = {
    title: s(b.title, 120), category: EVENT_CATEGORIES.includes(b.category) ? b.category : null, venue: s(b.venue, 120), city: s(b.city, 80),
    starts_on: day(b.starts_on), ends_on: b.ends_on ? day(b.ends_on) : null, start_time: time(b.start_time), end_time: time(b.end_time),
    image: s(b.image, 200), summary: s(b.summary, 300), description: s(b.description, 5000),
    whatsapp_link: s(b.whatsapp_link, 200).replace(/[?#].*$/, ""), sales_open: b.sales_open !== false, active: b.active !== false
  };
  if (!e.title) return { error: "Give the event a title." };
  if (!e.category) return { error: `Choose a category: ${EVENT_CATEGORIES.join(", ")}.` };
  if (!e.venue || !e.city) return { error: "Enter the venue and the city." };
  if (!e.starts_on) return { error: "Choose the date the event starts." };
  if (b.ends_on && !e.ends_on) return { error: "The end date isn't a valid date." };
  if (e.ends_on && e.ends_on < e.starts_on) return { error: "The event can't end before it starts." };
  if (b.start_time && !e.start_time) return { error: "Enter the start time as HH:MM, e.g. 22:00." };
  if (b.end_time && !e.end_time) return { error: "Enter the end time as HH:MM, e.g. 04:00." };
  if (!/^assets\/img\/(uploads\/)?[\w-]+(\.[\w-]+)*\.(jpe?g|png|webp|avif)$/i.test(e.image) || e.image.includes("..")) return { error: "Choose an image for the event." };
  if (e.whatsapp_link && !isGroupLink(e.whatsapp_link)) return { error: "The event's WhatsApp link must be a group invite link (https://chat.whatsapp.com/…), or leave it empty to use the main group." };
  const tiers = Array.isArray(b.tickets) ? b.tickets.slice(0, 12) : [];
  const tickets = [];
  for (const [i, t] of tiers.entries()) {
    const name = s(t.name, 80), price = Math.round(Number(t.price)), capacity = Math.round(Number(t.capacity));
    if (!name && !t.price && !t.capacity) continue;
    if (!name) return { error: `Ticket ${i + 1} needs a name, e.g. General Admission.` };
    if (!Number.isFinite(price) || price < 1 || price > 100000) return { error: `${name}: the price must be between $1 and $100,000.` };
    if (!Number.isFinite(capacity) || capacity < 0 || capacity > 100000) return { error: `${name}: the number of tickets must be between 0 and 100,000.` };
    tickets.push({ id: Number(t.id) || null, name, description: s(t.description, 200), price, capacity, active: t.active !== false });
  }
  if (!tickets.length) return { error: "Add at least one ticket type with a price and number of tickets." };
  return { event: e, tickets };
}

/** Insert or update an event and sync its tiers. Tiers with sales are deactivated rather than deleted. */
export async function saveEvent(id, { event: e, tickets }) {
  const cols = ["title", "category", "venue", "city", "starts_on", "ends_on", "start_time", "end_time", "image", "summary", "description", "whatsapp_link", "sales_open", "active"];
  const vals = cols.map((c) => e[c]);
  if (await db.one("SELECT id FROM events WHERE id = $1", [id])) {
    await db.query(`UPDATE events SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(", ")}, updated_at = now() WHERE id = $1`, [id, ...vals]);
  } else {
    await db.query(`INSERT INTO events (id, ${cols.join(", ")}) VALUES ($1, ${cols.map((_, i) => `$${i + 2}`).join(", ")})`, [id, ...vals]);
  }
  const keep = [];
  for (const [i, t] of tickets.entries()) {
    const u = t.id && await db.one(`UPDATE event_tickets SET name=$3, description=$4, price=$5, capacity=$6, active=$7, sort=$8 WHERE id=$1 AND event_id=$2 RETURNING id`,
      [t.id, id, t.name, t.description, t.price, t.capacity, t.active, i]);
    if (u) { keep.push(u.id); continue; }
    const n = await db.one(`INSERT INTO event_tickets (event_id, name, description, price, capacity, active, sort) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [id, t.name, t.description, t.price, t.capacity, t.active, i]);
    keep.push(n.id);
  }
  const dropped = await db.many(`SELECT id FROM event_tickets WHERE event_id = $1 AND NOT (id = ANY($2::int[]))`, [id, keep]);
  if (dropped.length) {
    const taken = await ticketsTaken(dropped.map((d) => d.id));
    for (const d of dropped) {
      if (taken[String(d.id)]) await db.query("UPDATE event_tickets SET active = false WHERE id = $1", [d.id]);
      else await db.query("DELETE FROM event_tickets WHERE id = $1", [d.id]);
    }
  }
}
