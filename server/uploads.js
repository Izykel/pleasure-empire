/* Uploaded images (event and catalogue photos) are stored in the database and
   served from /assets/img/uploads/<name>, so the site keeps working on hosts
   whose disk is wiped on each deploy. Paths saved on events, tours and hotels
   don't change: they are still assets/img/uploads/<name>. */
import fs from "node:fs";
import path from "node:path";
import { db } from "./db.js";
import { ROOT, config } from "./config.js";

const MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", avif: "image/avif" };
const DISK_DIR = path.join(ROOT, "public", "assets", "img", "uploads");
const NAME_RE = /^[\w-]+\.(jpe?g|png|webp|avif)$/i;

export async function saveUpload(name, buf, staffId) {
  const mime = MIME[name.split(".").pop().toLowerCase()];
  await db.query("INSERT INTO uploads (name, mime, data, size, uploaded_by) VALUES ($1,$2,$3,$4,$5)",
    [name, mime, buf, buf.length, staffId || null]);
  return `assets/img/uploads/${name}`;
}

export async function listUploads() {
  const rows = await db.many("SELECT name FROM uploads ORDER BY created_at DESC");
  return rows.map((r) => `assets/img/uploads/${r.name}`);
}

/** Express handler for GET /assets/img/uploads/:name. Falls through to static files when not in the database. */
export async function serveUpload(req, res, next) {
  try {
    const name = req.params.name;
    if (!NAME_RE.test(name)) return next();
    const row = await db.one("SELECT mime, data FROM uploads WHERE name = $1", [name]);
    if (!row) return next();
    res.type(row.mime);
    res.setHeader("Cache-Control", config.isProd ? "public, max-age=31536000, immutable" : "no-cache");
    res.send(Buffer.from(row.data));
  } catch (e) { next(e); }
}

/** One-off: move images uploaded to disk before this change into the database. */
export async function importDiskUploads() {
  if (!fs.existsSync(DISK_DIR)) return;
  let n = 0;
  for (const f of fs.readdirSync(DISK_DIR)) {
    if (!NAME_RE.test(f)) continue;
    const found = await db.one("SELECT 1 AS x FROM uploads WHERE name = $1", [f]);
    if (found) continue;
    await saveUpload(f, fs.readFileSync(path.join(DISK_DIR, f)), null);
    n++;
  }
  if (n) console.log("[uploads] Moved %d uploaded image(s) from disk into the database", n);
}
