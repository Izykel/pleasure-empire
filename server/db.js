/* Database adapter.
   - With DATABASE_URL set (e.g. a Neon connection string) it uses node-postgres.
   - Without it, it runs an embedded Postgres (PGlite) stored in .data/ so the
     project works locally with zero setup. Both speak the same SQL. */
import fs from "node:fs";
import path from "node:path";
import { config, ROOT } from "./config.js";
import { hashPassword } from "./auth.js";

let driver;

async function connect() {
  if (config.databaseUrl) {
    const pg = (await import("pg")).default;
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(config.databaseUrl);
    const pool = new pg.Pool({
      connectionString: config.databaseUrl,
      ssl: local ? false : { rejectUnauthorized: true },
      max: Number(process.env.DB_POOL_MAX) || 10,
      idleTimeoutMillis: 30_000,
      // Neon suspends idle databases; waking one takes a few seconds.
      connectionTimeoutMillis: 15_000
    });
    // Neon closes idle connections; without a listener that error would crash the process.
    pool.on("error", (err) => console.error("[db] idle connection closed:", err.message));
    // Wait for the database to wake before going further.
    for (let attempt = 1; ; attempt++) {
      try { await pool.query("SELECT 1"); break; }
      catch (err) {
        if (attempt >= 5) throw new Error(`Could not reach the database: ${err.message}`);
        console.warn(`[db] database not reachable yet (${err.message}), retrying…`);
        await new Promise((r) => setTimeout(r, attempt * 2000));
      }
    }
    const host = (() => { try { return new URL(config.databaseUrl).hostname; } catch { return "postgres"; } })();
    driver = {
      name: /neon\.tech$/.test(host) ? `Neon Postgres (${host.split(".")[0]})` : "postgres",
      query: (text, params) => pool.query(text, params),
      exec: (text) => pool.query(text),
      // Schema changes run in one transaction under a lock, so several server
      // instances starting together (or a pooled Neon connection) can't collide.
      async migrate(sql) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          await client.query("SELECT pg_advisory_xact_lock(726200101)");
          await client.query(sql);
          await client.query("COMMIT");
        } catch (err) { await client.query("ROLLBACK").catch(() => {}); throw err; }
        finally { client.release(); }
      },
      close: () => pool.end()
    };
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const dir = path.join(ROOT, ".data", "pglite");
    fs.mkdirSync(dir, { recursive: true });
    const lite = new PGlite(dir);
    await lite.waitReady;
    driver = {
      name: "pglite (local)",
      query: (text, params) => lite.query(text, params),
      exec: (text) => lite.exec(text),
      migrate: (sql) => lite.exec(sql),
      close: () => lite.close()
    };
  }
}

export const db = {
  /** Run a parameterised query; returns { rows }. */
  query: (text, params = []) => driver.query(text, params),
  /** Convenience: first row or null. */
  async one(text, params = []) { const r = await driver.query(text, params); return r.rows[0] || null; },
  async many(text, params = []) { const r = await driver.query(text, params); return r.rows; },
  get driverName() { return driver ? driver.name : "not connected"; },
  /** Quick liveness check for /healthz. */
  async ping() { const t = Date.now(); await driver.query("SELECT 1"); return Date.now() - t; },
  close: () => driver && driver.close()
};

async function seedCatalogue() {
  const existing = await db.one("SELECT count(*)::int AS n FROM tours");
  if (existing.n > 0) return;
  const seed = JSON.parse(fs.readFileSync(path.join(ROOT, "server", "seed-catalog.json"), "utf8"));
  for (const [i, t] of seed.tours.entries()) {
    await db.query(
      `INSERT INTO tours (id, title, region, type, place, image, nights, price, tag, summary, highlights, itinerary, includes, sort)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [t.id, t.title, t.region, t.type, t.place, t.image, t.nights, t.price, t.tag || null, t.summary,
       JSON.stringify(t.highlights), JSON.stringify(t.itinerary), JSON.stringify(t.includes), i]
    );
  }
  for (const [i, h] of seed.hotels.entries()) {
    await db.query(
      `INSERT INTO hotels (id, name, place, image, rating, tag, summary, amenities, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [h.id, h.name, h.place, h.image, h.rating, h.tag, h.summary, JSON.stringify(h.amenities), i]
    );
    for (const [j, r] of h.rooms.entries()) {
      await db.query("INSERT INTO rooms (hotel_id, name, price, sort) VALUES ($1,$2,$3,$4)", [h.id, r.name, r.price, j]);
    }
  }
  for (const [i, j] of seed.jets.entries()) {
    await db.query(
      `INSERT INTO aircraft (id, name, model, image, seats, range_nm, speed_kts, hourly_rate, summary, sort)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [j.id, j.name, j.model, j.image, j.seats, j.range, j.speed, j.rate, j.summary, i]
    );
  }
  console.log("[db] Seeded catalogue: %d journeys, %d hotels, %d aircraft", seed.tours.length, seed.hotels.length, seed.jets.length);
}

async function seedAdmin() {
  const email = config.admin.email.toLowerCase();
  const found = await db.one("SELECT id FROM staff WHERE email = $1", [email]);
  if (found) return;
  await db.query("INSERT INTO staff (email, name, role, password_hash) VALUES ($1,$2,'admin',$3)",
    [email, config.admin.name, await hashPassword(config.admin.password)]);
  console.log("[db] Created admin account %s (password in ADMIN_PASSWORD)", email);
}

export async function initDb() {
  await connect();
  await driver.migrate(fs.readFileSync(path.join(ROOT, "server", "schema.sql"), "utf8"));
  await seedCatalogue();
  await seedAdmin();
  console.log("[db] Ready (%s)", driver.name);
}
