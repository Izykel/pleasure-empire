/* Journey promotions. Dates are whole days in UTC: a promotion runs from the start of
   starts_on to the end of ends_on. Pricing reads the discount from here, never from the browser. */
import { db } from "./db.js";

const COLS = `p.id, p.tour_id, p.headline, p.message, p.discount_pct, p.active, p.created_at, p.updated_at,
  to_char(p.starts_on, 'YYYY-MM-DD') AS starts_on, to_char(p.ends_on, 'YYYY-MM-DD') AS ends_on,
  to_char(p.departure_on, 'YYYY-MM-DD') AS departure_on`;
const RUNNING = "p.active AND t.active AND (now() AT TIME ZONE 'UTC')::date BETWEEN p.starts_on AND p.ends_on";

/** Running promotions, the one ending soonest first (that one is featured on the homepage). */
export const runningPromotions = () =>
  db.many(`SELECT ${COLS} FROM promotions p JOIN tours t ON t.id = p.tour_id WHERE ${RUNNING} ORDER BY p.ends_on, p.id`);

/** The best running discount for this journey departing on this date (YYYY-MM-DD), or null. */
export const promoForTour = (tourId, date) =>
  db.one(`SELECT ${COLS} FROM promotions p JOIN tours t ON t.id = p.tour_id
          WHERE p.tour_id = $1 AND (p.departure_on IS NULL OR p.departure_on = $2::date) AND ${RUNNING}
          ORDER BY p.discount_pct DESC, p.ends_on LIMIT 1`, [tourId, date]);

export const allPromotions = () =>
  db.many(`SELECT ${COLS}, t.title AS tour_title, t.price AS tour_price, t.active AS tour_active,
             CASE WHEN NOT p.active THEN 'Paused'
                  WHEN (now() AT TIME ZONE 'UTC')::date < p.starts_on THEN 'Scheduled'
                  WHEN (now() AT TIME ZONE 'UTC')::date > p.ends_on THEN 'Ended'
                  WHEN NOT t.active THEN 'Journey hidden'
                  ELSE 'Live' END AS state
           FROM promotions p JOIN tours t ON t.id = p.tour_id
           ORDER BY CASE WHEN p.active AND (now() AT TIME ZONE 'UTC')::date BETWEEN p.starts_on AND p.ends_on THEN 0
                         WHEN p.active AND (now() AT TIME ZONE 'UTC')::date < p.starts_on THEN 1 ELSE 2 END, p.starts_on DESC, p.id DESC`);

export const publicPromo = (p) => ({ id: p.id, tourId: p.tour_id, headline: p.headline, message: p.message, pct: p.discount_pct, startsOn: p.starts_on, endsOn: p.ends_on, departureOn: p.departure_on });

/** Validate an admin form. Returns { value } or { error }. */
export async function cleanPromotion(b = {}) {
  const s = (v, max) => String(v ?? "").trim().slice(0, max);
  const tourId = s(b.tour_id, 80);
  if (!tourId || !(await db.one("SELECT id FROM tours WHERE id = $1", [tourId]))) return { error: "Please choose a journey." };
  const headline = s(b.headline, 80);
  if (!headline) return { error: "Please add a headline." };
  const pct = Number(b.discount_pct);
  if (!Number.isInteger(pct) || pct < 1 || pct > 70) return { error: "The discount must be a whole number between 1 and 70%." };
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const startsOn = s(b.starts_on, 10), endsOn = s(b.ends_on, 10);
  if (!day.test(startsOn) || Number.isNaN(Date.parse(startsOn))) return { error: "Please choose a start date." };
  if (!day.test(endsOn) || Number.isNaN(Date.parse(endsOn))) return { error: "Please choose an end date." };
  if (endsOn < startsOn) return { error: "The end date must be on or after the start date." };
  const departureOn = s(b.departure_on, 10);
  if (!day.test(departureOn) || Number.isNaN(Date.parse(departureOn))) return { error: "Please choose the departure date for this offer." };
  // Journeys need 7 days' notice, so the last guest to book before the offer ends must still be able to travel.
  const earliest = new Date(Date.parse(endsOn + "T00:00:00Z") + 7 * 864e5).toISOString().slice(0, 10);
  if (departureOn < earliest) return { error: `The departure must be on or after ${new Date(earliest + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}: at least 7 days after the offer ends, so everyone who books in time can travel.` };
  return { value: { tour_id: tourId, headline, message: s(b.message, 280), discount_pct: pct, starts_on: startsOn, ends_on: endsOn, departure_on: departureOn, active: b.active !== false } };
}
