/* Authoritative pricing. The browser shows estimates; every amount charged is
   recalculated here from the database, so client-side totals can't be tampered with. */
import { db } from "./db.js";
import { airports, carriers, cabins } from "./reference.js";
import { runningPromotions, promoForTour, publicPromo } from "./promotions.js";
import { listEvents, ticketsTaken, MAX_TICKETS_PER_ORDER } from "./events.js";
import { publicContact } from "./settings.js";

export class PricingError extends Error { constructor(msg) { super(msg); this.status = 400; } }

export const ADDONS = [
  { id: "insurance", label: "Comprehensive travel insurance", desc: "Cancellation, medical and baggage cover", pct: 0.045 },
  { id: "chauffeur", label: "Chauffeur transfers", desc: "Mercedes-Maybach transfers, both ways", flat: 480 },
  { id: "concierge", label: "Priority concierge", desc: "Restaurant reservations, event tickets and a personal shopper", flat: 350 }
];
const TOUR_UPGRADES = [
  { label: "Signature", pct: 0 },
  { label: "Premier Suite", pct: 0.25 },
  { label: "Residence with Private Pool", pct: 0.6 }
];
const TAX_RATE = 0.08;
export const DEPOSIT_RATE = 0.2;
// The balance falls due 60 days before departure, so a deposit needs at least two weeks before that.
export const DEPOSIT_MIN_DAYS = 74;

/* ---------- helpers ---------- */
const pad = (n) => String(n).padStart(2, "0");
const DAY = 86400000;
function parseDate(s, label) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ""))) throw new PricingError(`Please choose a valid ${label}.`);
  const d = new Date(s + "T12:00:00Z");
  if (Number.isNaN(d.getTime())) throw new PricingError(`Please choose a valid ${label}.`);
  return d;
}
const iso = (d) => d.toISOString().slice(0, 10);
const todayUtc = () => { const d = new Date(); d.setUTCHours(12, 0, 0, 0); return d; };
const daysFromToday = (d) => Math.round((d - todayUtc()) / DAY);
const fmtDate = (s) => new Date(s + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const money = (n) => "$" + Math.round(n).toLocaleString("en-US");
const fmtDuration = (h) => `${Math.floor(h)}h ${pad(Math.round((h % 1) * 60))}m`;
const int = (v, min, max, label) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new PricingError(`${label} must be between ${min} and ${max}.`);
  return n;
};
export const airport = (code) => airports.find((a) => a.code === code);

export function distanceNm(a, b) {
  const R = 3440.065, toR = (d) => (d * Math.PI) / 180;
  const dLat = toR(b.lat - a.lat), dLng = toR(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function seeded(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; };
}

/* ---------- Catalogue ---------- */
export async function getCatalogue({ includeInactive = false } = {}) {
  const where = includeInactive ? "" : "WHERE active";
  // Independent reads run side by side: one round trip to the database instead of eight.
  const [tours, hotels, rooms, jets, running, events, contact] = await Promise.all([
    db.many(`SELECT * FROM tours ${where} ORDER BY sort, title`),
    db.many(`SELECT * FROM hotels ${where} ORDER BY sort, name`),
    db.many("SELECT * FROM rooms ORDER BY sort, price"),
    db.many(`SELECT * FROM aircraft ${where} ORDER BY sort, hourly_rate`),
    runningPromotions(),
    includeInactive ? Promise.resolve([]) : listEvents(),
    publicContact()
  ]);
  const bestFor = (id) => running.filter((p) => p.tour_id === id).sort((a, b) => b.discount_pct - a.discount_pct)[0];
  const featured = running.find((p) => tours.some((t) => t.id === p.tour_id && t.active));
  return {
    promotion: featured ? publicPromo(featured) : null,
    events, contact,
    tours: tours.map((t) => ({ promo: bestFor(t.id) ? publicPromo(bestFor(t.id)) : null, id: t.id, title: t.title, region: t.region, type: t.type, place: t.place, image: t.image, nights: t.nights, price: t.price, tag: t.tag, summary: t.summary, highlights: t.highlights, itinerary: t.itinerary, includes: t.includes, active: t.active, sort: t.sort })),
    hotels: hotels.map((h) => ({ id: h.id, name: h.name, place: h.place, image: h.image, rating: h.rating, tag: h.tag, summary: h.summary, amenities: h.amenities, active: h.active, sort: h.sort,
      rooms: rooms.filter((r) => r.hotel_id === h.id).map((r) => ({ id: r.id, name: r.name, price: r.price })) })),
    jets: jets.map((j) => ({ id: j.id, name: j.name, model: j.model, image: j.image, seats: j.seats, range: j.range_nm, speed: j.speed_kts, rate: j.hourly_rate, summary: j.summary, active: j.active, sort: j.sort })),
    airports, carriers, cabins, addons: ADDONS, upgrades: TOUR_UPGRADES
  };
}

/* ---------- Flights ---------- */
export function searchFlights({ from, to, date, cabin }) {
  const a = airport(from), b = airport(to);
  if (!a || !b || a.private || b.private) throw new PricingError("Please choose valid airports.");
  if (a.code === b.code) throw new PricingError("Origin and destination must be different.");
  if (!cabins[cabin]) throw new PricingError("Please choose a cabin.");
  const d = parseDate(date, "departure date");
  if (daysFromToday(d) < 1) throw new PricingError("Departure must be at least one day from today.");
  const nm = distanceNm(a, b), rnd = seeded(a.code + b.code + date);
  const baseHours = nm / 470 + 0.6;
  const n = 5 + Math.floor(rnd() * 3);
  const offers = [];
  for (let i = 0; i < n; i++) {
    const car = carriers[Math.floor(rnd() * carriers.length)];
    const stops = nm > 5200 ? (rnd() > 0.45 ? 1 : 0) : (nm > 2500 && rnd() > 0.75 ? 1 : 0);
    const dur = baseHours + stops * (1.6 + rnd() * 2);
    const depMin = 360 + Math.floor(rnd() * 15) * 60 + (rnd() > 0.5 ? 30 : 0);
    const arrMin = depMin + Math.round(dur * 60);
    const fare = Math.round((900 + nm * 1.05) * cabins[cabin].mult * (0.85 + rnd() * 0.4) * (stops ? 0.86 : 1) / 10) * 10;
    offers.push({ carrier: car, stops, duration: dur, depMin, arrMin, fare, flightNo: car.code + " " + (100 + Math.floor(rnd() * 899)) });
  }
  offers.sort((x, y) => x.depMin - y.depMin);
  offers.forEach((o, i) => { o.id = i; });
  return { from: a, to: b, date, cabin, cabinLabel: cabins[cabin].label, offers };
}
const clock = (m) => pad(Math.floor(m / 60) % 24) + ":" + pad(m % 60);

/* ---------- Build a priced item from a booking spec ---------- */
export async function buildItem(spec = {}) {
  switch (spec.kind) {
    case "Journey": {
      const t = await db.one("SELECT * FROM tours WHERE id = $1 AND active", [spec.tourId]);
      if (!t) throw new PricingError("That journey is no longer available.");
      const d = parseDate(spec.date, "departure date");
      if (daysFromToday(d) < 7) throw new PricingError("Departures must be at least 7 days from today.");
      const guests = int(spec.guests, 1, 8, "Guests");
      const up = TOUR_UPGRADES[int(spec.upgrade || 0, 0, TOUR_UPGRADES.length - 1, "Accommodation")];
      const pp = Math.round(t.price * (1 + up.pct));
      const end = iso(new Date(d.getTime() + t.nights * DAY));
      const gross = pp * guests;
      const promo = await promoForTour(t.id, iso(d));
      const off = promo ? Math.round(gross * promo.discount_pct / 100) : 0;
      return {
        kind: "Journey", itemId: t.id, title: t.title, subtitle: t.place, image: t.image, start: iso(d), end, guests,
        details: [["Departure", fmtDate(iso(d))], ["Duration", `${t.nights} nights`], ["Guests", String(guests)], ["Accommodation", up.label],
          ...(promo ? [["Offer", `${promo.headline} (${promo.discount_pct}% off)`]] : [])],
        lines: [[`${guests} × ${money(pp)} per person`, gross], ...(off ? [[`${promo.headline} · ${promo.discount_pct}% off`, -off]] : [])],
        subtotal: gross - off, taxable: true, depositAllowed: daysFromToday(d) >= DEPOSIT_MIN_DAYS, promoId: promo ? promo.id : null
      };
    }
    case "Hotel": {
      const h = await db.one("SELECT * FROM hotels WHERE id = $1 AND active", [spec.hotelId]);
      if (!h) throw new PricingError("That hotel is no longer available.");
      const r = await db.one("SELECT * FROM rooms WHERE id = $1 AND hotel_id = $2", [Number(spec.roomId), h.id]);
      if (!r) throw new PricingError("Please choose a room.");
      const a = parseDate(spec.checkIn, "check-in date"), b = parseDate(spec.checkOut, "check-out date");
      if (daysFromToday(a) < 0) throw new PricingError("Check-in can't be in the past.");
      const nights = Math.round((b - a) / DAY);
      if (nights < 1 || nights > 60) throw new PricingError("Stays must be between 1 and 60 nights.");
      const guests = int(spec.guests, 1, 6, "Guests");
      return {
        kind: "Hotel", itemId: h.id, title: h.name, subtitle: `${r.name} · ${h.place}`, image: h.image, start: iso(a), end: iso(b), guests,
        details: [["Check in", fmtDate(iso(a))], ["Check out", fmtDate(iso(b))], ["Nights", String(nights)], ["Room", r.name], ["Guests", String(guests)]],
        lines: [[`${nights} night${nights > 1 ? "s" : ""} × ${money(r.price)}`, r.price * nights]], subtotal: r.price * nights, taxable: true, depositAllowed: daysFromToday(a) >= DEPOSIT_MIN_DAYS
      };
    }
    case "Private Jet": {
      const a = airport(spec.from), b = airport(spec.to);
      if (!a || !b || a.code === b.code) throw new PricingError("Please choose two different airports.");
      const jet = await db.one("SELECT * FROM aircraft WHERE id = $1 AND active", [spec.aircraftId]);
      if (!jet) throw new PricingError("Please choose an aircraft.");
      const pax = int(spec.pax, 1, jet.seats, `Passengers for the ${jet.name}`);
      const d = parseDate(spec.date, "departure date");
      if (daysFromToday(d) < 0) throw new PricingError("Departure can't be in the past.");
      let ret = null;
      if (spec.returnDate) { ret = parseDate(spec.returnDate, "return date"); if (ret < d) throw new PricingError("Return must be after departure."); }
      const legs = ret ? 2 : 1;
      const nm = distanceNm(a, b);
      const stops = Math.max(0, Math.ceil(nm / jet.range_nm) - 1);
      const hours = nm / jet.speed_kts + 0.35 + stops * 0.75;
      const flying = Math.round(hours * jet.hourly_rate * legs);
      const fees = Math.round(hours * jet.hourly_rate * legs * 0.075) + 1850 * legs;
      return {
        kind: "Private Jet", itemId: jet.id, title: `${a.city} → ${b.city}`, subtitle: `${jet.name} · ${jet.model}`, image: jet.image,
        start: iso(d), end: ret ? iso(ret) : iso(d), guests: pax,
        details: [["Route", `${a.code} → ${b.code}${legs === 2 ? " → " + a.code : ""}`], ["Departure", fmtDate(iso(d))], ...(ret ? [["Return", fmtDate(iso(ret))]] : []),
          ["Passengers", String(pax)], ["Flight time", fmtDuration(hours) + (legs === 2 ? " each way" : "") + (stops ? ` · ${stops} tech stop${stops > 1 ? "s" : ""}` : "")]],
        lines: [[`Flight time (${legs} leg${legs > 1 ? "s" : ""})`, flying], ["Taxes, landing & handling", fees]],
        subtotal: flying + fees, taxable: false, depositAllowed: false, initialStatus: "Awaiting confirmation"
      };
    }
    case "Flight": {
      const res = searchFlights(spec);
      const o = res.offers[Number(spec.offer)];
      if (!o) throw new PricingError("That fare is no longer available. Please search again.");
      const pax = int(spec.pax, 1, 9, "Travellers");
      const fareTotal = o.fare * pax, taxes = Math.round(fareTotal * 0.12);
      return {
        kind: "Flight", itemId: `${res.from.code}-${res.to.code}`, title: `${res.from.city} → ${res.to.city}`,
        subtitle: `${o.carrier.name} ${o.flightNo} · ${res.cabinLabel}`, image: "assets/img/airliner.jpg", start: res.date, end: res.date, guests: pax,
        details: [["Flight", o.flightNo], ["Departs", `${fmtDate(res.date)}, ${clock(o.depMin)}`], ["Arrives", `${clock(o.arrMin)} local${o.arrMin >= 1440 ? " (+1)" : ""}`],
          ["Duration", fmtDuration(o.duration) + (o.stops ? " · 1 stop" : " · Non-stop")], ["Travellers", String(pax)]],
        lines: [[`${pax} × ${money(o.fare)} fare`, fareTotal], ["Taxes & carrier charges", taxes], ["Lounge & fast-track", 0]],
        subtotal: fareTotal + taxes, taxable: false, depositAllowed: false
      };
    }
    case "Event": {
      const ev = await db.one(`SELECT *, to_char(starts_on, 'YYYY-MM-DD') AS day, to_char(ends_on, 'YYYY-MM-DD') AS end_day FROM events WHERE id = $1 AND active`, [String(spec.eventId || "")]);
      if (!ev) throw new PricingError("This event is no longer available.");
      if (!ev.sales_open) throw new PricingError("Ticket sales for this event are closed.");
      if (daysFromToday(parseDate(ev.day, "event date")) < 0) throw new PricingError("This event has already started.");
      const tier = await db.one("SELECT * FROM event_tickets WHERE id = $1 AND event_id = $2 AND active", [Number(spec.ticketId) || 0, ev.id]);
      if (!tier) throw new PricingError("Please choose a ticket type.");
      const qty = int(spec.qty, 1, MAX_TICKETS_PER_ORDER, "Tickets");
      const left = Math.max(0, tier.capacity - ((await ticketsTaken([tier.id]))[String(tier.id)] || 0));
      if (left < qty) throw new PricingError(left ? `Only ${left} ${tier.name} ticket${left === 1 ? "" : "s"} left.` : `${tier.name} tickets are sold out.`);
      const when = `${fmtDate(ev.day)}${ev.start_time ? `, ${ev.start_time}` : ""}`;
      return {
        kind: "Event", itemId: ev.id, title: ev.title, subtitle: `${tier.name} · ${ev.venue}, ${ev.city}`, image: ev.image,
        start: ev.day, end: ev.end_day || ev.day, guests: qty,
        details: [["Event", ev.title], ["Date", when + (ev.end_day && ev.end_day !== ev.day ? ` to ${fmtDate(ev.end_day)}` : "")], ["Venue", `${ev.venue}, ${ev.city}`], ["Ticket", tier.name], ["Quantity", String(qty)]],
        lines: [[`${qty} × ${tier.name} at ${money(tier.price)}`, tier.price * qty]],
        subtotal: tier.price * qty, taxable: false, depositAllowed: false, noAddons: true, ticketId: tier.id, capacity: tier.capacity
      };
    }
    default: throw new PricingError("Unknown booking type.");
  }
}

/** Totals including add-ons, tax and the amount due now. */
export function priceTotals(item, addonIds = [], plan = "full") {
  const chosen = item.noAddons ? [] : ADDONS.filter((a) => addonIds.includes(a.id));
  const extras = chosen.map((a) => [a.label, Math.round(a.flat || item.subtotal * a.pct)]);
  const extrasTotal = extras.reduce((s, x) => s + x[1], 0);
  const tax = item.taxable ? Math.round((item.subtotal + extrasTotal) * TAX_RATE) : 0;
  const total = item.subtotal + extrasTotal + tax;
  const usePlan = plan === "deposit" && item.depositAllowed ? "deposit" : "full";
  const dueNow = usePlan === "deposit" ? Math.round(total * DEPOSIT_RATE) : total;
  return { addons: chosen.map((a) => a.id), extras, extrasTotal, tax, total, plan: usePlan, dueNow };
}

/** Public view of an item + totals (what the checkout renders). */
export async function quote(spec, addonIds, plan) {
  const item = await buildItem(spec);
  const totals = priceTotals(item, addonIds || [], plan);
  return { item, totals };
}
