/* Copies everything in the local development database (.data/pglite) into the
   database named by DATABASE_URL (your Neon project): catalogue, events,
   customers, bookings, payments, staff, settings, bank accounts and uploaded images.

   Usage (stop the local server first; the local database allows one process at a time):
     npm run db:copy-to-neon              copies into an empty Neon database
     npm run db:copy-to-neon -- --replace empties the Neon tables first, then copies

   Sign-in sessions and sign-in links are not copied: everyone signs in again. */
import fs from "node:fs";
import path from "node:path";
import { ROOT, config } from "./config.js";

const replace = process.argv.includes("--replace");
const SKIP = new Set(["sessions", "magic_tokens"]);
const die = (msg) => { console.error(`\n${msg}\n`); process.exit(1); };

if (!config.databaseUrl) die("DATABASE_URL is empty. Paste your Neon connection string into .env first.");
const localDir = path.join(ROOT, ".data", "pglite");
if (!fs.existsSync(localDir)) die("There is no local database in .data/pglite to copy.");

const { PGlite } = await import("@electric-sql/pglite");
let local;
try { local = new PGlite(localDir); await local.waitReady; }
catch (e) { die(`Could not open the local database (${e.message}). Stop the local server and try again.`); }

const pg = (await import("pg")).default;
const target = new pg.Client({
  connectionString: config.databaseUrl,
  ssl: /@(localhost|127\.0\.0\.1)[:/]/.test(config.databaseUrl) ? false : { rejectUnauthorized: true },
  connectionTimeoutMillis: 20_000
});
await target.connect();
const host = new URL(config.databaseUrl).hostname;
console.log(`Copying local data into ${host}`);

/* Tables in the local database, ordered so that referenced tables come first. */
const tables = (await local.query(`SELECT table_name FROM information_schema.tables
  WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`)).rows.map((r) => r.table_name).filter((t) => !SKIP.has(t));
const deps = (await local.query(`SELECT tc.table_name AS child, ccu.table_name AS parent
  FROM information_schema.table_constraints tc
  JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name
  WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'`)).rows;
const order = [];
const visit = (t, seen = new Set()) => {
  if (order.includes(t) || seen.has(t)) return;
  seen.add(t);
  for (const d of deps) if (d.child === t && d.parent !== t && tables.includes(d.parent)) visit(d.parent, seen);
  order.push(t);
};
tables.forEach((t) => visit(t));

try {
  await target.query("BEGIN");
  await target.query("SELECT pg_advisory_xact_lock(726200101)");
  await target.query(fs.readFileSync(path.join(ROOT, "server", "schema.sql"), "utf8"));

  const counts = {};
  for (const t of order) counts[t] = Number((await target.query(`SELECT count(*) AS n FROM "${t}"`)).rows[0].n);
  const filled = order.filter((t) => counts[t] > 0);
  if (filled.length && !replace) {
    throw new Error(`The Neon database already has data (${filled.map((t) => `${t}: ${counts[t]}`).join(", ")}).\n` +
      "Nothing was changed. To overwrite it with your local data, run: npm run db:copy-to-neon -- --replace");
  }
  if (filled.length) {
    console.log("Emptying the Neon tables first (--replace)…");
    await target.query(`TRUNCATE ${[...order, ...SKIP].map((t) => `"${t}"`).join(", ")} RESTART IDENTITY CASCADE`);
  }

  for (const t of order) {
    const rows = (await local.query(`SELECT row_to_json(x) AS r FROM "${t}" x`)).rows.map((r) => r.r);
    const batch = t === "uploads" ? 10 : 200;
    for (let i = 0; i < rows.length; i += batch) {
      await target.query(`INSERT INTO "${t}" SELECT * FROM json_populate_recordset(NULL::"${t}", $1::json)`, [JSON.stringify(rows.slice(i, i + batch))]);
    }
    // Keep SERIAL counters ahead of the copied ids.
    const hasId = (await target.query("SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = 'id'", [t])).rows.length > 0;
    const seq = hasId ? (await target.query("SELECT pg_get_serial_sequence($1, 'id') AS s", [`public.${t}`])).rows[0].s : null;
    if (seq) await target.query(`SELECT setval($1, COALESCE((SELECT MAX(id) FROM "${t}"), 0) + 1, false)`, [seq]);
    const n = Number((await target.query(`SELECT count(*) AS n FROM "${t}"`)).rows[0].n);
    if (n !== rows.length) throw new Error(`${t}: copied ${n} rows but expected ${rows.length}`);
    console.log(`  ${t.padEnd(16)} ${String(n).padStart(5)} rows`);
  }
  await target.query("COMMIT");
  console.log("\nDone. Start the server (npm start) and it will use Neon.");
} catch (e) {
  await target.query("ROLLBACK").catch(() => {});
  console.error(`\nCopy cancelled, Neon is unchanged.\n${e.message}`);
  process.exitCode = 1;
} finally {
  await target.end();
  await local.close();
}
