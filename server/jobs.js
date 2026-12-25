/* Housekeeping, run hourly: payment reminders and clearing expired sign-in data.
   Each reminder is claimed with an atomic UPDATE, so two servers never send the same one twice. */
import { db } from "./db.js";
import { balanceReminderEmail, wireReminderEmail } from "./email.js";

const BALANCE_NOTICE_DAYS = 14;

export async function runJobs() {
  const balance = await db.many(`UPDATE bookings SET reminder_balance_at = now()
    WHERE reminder_balance_at IS NULL AND plan = 'deposit' AND total > amount_paid AND balance_due_date IS NOT NULL
      AND status IN ('Confirmed', 'Awaiting confirmation') AND balance_due_date <= current_date + ${BALANCE_NOTICE_DAYS}
    RETURNING *`);
  for (const b of balance) await balanceReminderEmail(b);

  const wire = await db.many(`UPDATE bookings SET reminder_wire_at = now()
    WHERE reminder_wire_at IS NULL AND status = 'Awaiting payment' AND amount_paid = 0
      AND created_at < now() - interval '48 hours' RETURNING *`);
  for (const b of wire) await wireReminderEmail(b);

  await db.query("DELETE FROM sessions WHERE expires_at < now()");
  await db.query("DELETE FROM magic_tokens WHERE expires_at < now() - interval '1 day'");
  return { balance: balance.length, wire: wire.length };
}

export function startJobs() {
  const tick = () => runJobs()
    .then((r) => { if (r.balance || r.wire) console.log(`[jobs] reminders sent: ${r.balance} balance, ${r.wire} bank transfer`); })
    .catch((e) => console.error("[jobs]", e.message));
  setTimeout(tick, 15e3);
  return setInterval(tick, 60 * 60e3);
}
