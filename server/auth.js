/* Authentication: scrypt password hashing (staff), passwordless magic links (guests),
   and opaque server-side sessions stored hashed in the database. */
import crypto from "node:crypto";
import { promisify } from "node:util";
import { db } from "./db.js";
import { config } from "./config.js";

const scrypt = promisify(crypto.scrypt);
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}

export async function verifyPassword(password, stored) {
  const [alg, saltHex, keyHex] = String(stored).split("$");
  if (alg !== "scrypt" || !saltHex || !keyHex) return false;
  const key = await scrypt(password, Buffer.from(saltHex, "hex"), 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(keyHex, "hex");
  return expected.length === key.length && crypto.timingSafeEqual(expected, key);
}

/* ---------- Cookies ---------- */
const COOKIE = { user: "pe_session", staff: "pe_staff" };
const TTL = { user: 30 * 24 * 3600, staff: 12 * 3600 };

export function parseCookies(header = "") {
  const out = {};
  header.split(";").forEach((part) => {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

function cookieString(name, value, maxAge, pathName = "/") {
  return [
    `${name}=${encodeURIComponent(value)}`, `Path=${pathName}`, `Max-Age=${maxAge}`,
    "HttpOnly", "SameSite=Lax", config.isProd ? "Secure" : ""
  ].filter(Boolean).join("; ");
}

export async function createSession(res, kind, subjectId) {
  const token = crypto.randomBytes(32).toString("base64url");
  await db.query("INSERT INTO sessions (token_hash, kind, subject_id, expires_at) VALUES ($1,$2,$3, now() + make_interval(secs => $4::int))",
    [sha256(token), kind, subjectId, TTL[kind]]);
  res.append("Set-Cookie", cookieString(COOKIE[kind], token, TTL[kind]));
}

export async function destroySession(req, res, kind) {
  const token = parseCookies(req.headers.cookie)[COOKIE[kind]];
  if (token) await db.query("DELETE FROM sessions WHERE token_hash = $1", [sha256(token)]);
  res.append("Set-Cookie", cookieString(COOKIE[kind], "", 0));
}

async function sessionSubject(req, kind) {
  const token = parseCookies(req.headers.cookie)[COOKIE[kind]];
  if (!token) return null;
  const row = await db.one("SELECT subject_id FROM sessions WHERE token_hash = $1 AND kind = $2 AND expires_at > now()", [sha256(token), kind]);
  return row ? row.subject_id : null;
}

/* ---------- Middleware ---------- */
export async function loadUser(req, _res, next) {
  try {
    const id = await sessionSubject(req, "user");
    req.user = id ? await db.one("SELECT * FROM users WHERE id = $1", [id]) : null;
    next();
  } catch (e) { next(e); }
}

export async function loadStaff(req, _res, next) {
  try {
    const id = await sessionSubject(req, "staff");
    req.staff = id ? await db.one("SELECT id, email, name, role FROM staff WHERE id = $1 AND active", [id]) : null;
    next();
  } catch (e) { next(e); }
}

export const requireUser = (req, res, next) => (req.user ? next() : res.status(401).json({ error: "Please sign in." }));
export const requireStaff = (req, res, next) => (req.staff ? next() : res.status(401).json({ error: "Staff sign-in required." }));
export const requireAdmin = (req, res, next) => (req.staff && req.staff.role === "admin" ? next() : res.status(403).json({ error: "Administrator access required." }));

/* ---------- Magic links ---------- */
export async function createMagicToken(email) {
  const token = crypto.randomBytes(32).toString("base64url");
  await db.query("INSERT INTO magic_tokens (token_hash, email, expires_at) VALUES ($1, $2, now() + interval '20 minutes')", [sha256(token), email]);
  return token;
}

/** Returns the email for a valid, unused token and marks it used. */
export async function consumeMagicToken(token) {
  const row = await db.one(
    "UPDATE magic_tokens SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING email",
    [sha256(String(token || ""))]
  );
  return row ? row.email : null;
}

/* ---------- Simple in-memory rate limiter ---------- */
const buckets = new Map();
export function rateLimit({ windowMs, max, key = (req) => req.ip }) {
  return (req, res, next) => {
    const k = key(req) + ":" + req.path;
    const now = Date.now();
    const b = buckets.get(k) || { count: 0, reset: now + windowMs };
    if (now > b.reset) { b.count = 0; b.reset = now + windowMs; }
    b.count += 1; buckets.set(k, b);
    if (b.count > max) return res.status(429).json({ error: "Too many attempts. Please wait a few minutes and try again." });
    next();
  };
}
