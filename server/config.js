import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENV_FILE = path.join(ROOT, ".env");
dotenv.config({ path: ENV_FILE });

const isProd = process.env.NODE_ENV === "production";

/** In local development, generate any missing secrets once and keep them in .env. */
function ensureDevSecret(name, make) {
  if (process.env[name]) return process.env[name];
  if (isProd) throw new Error(`Missing required environment variable ${name}`);
  const value = make();
  fs.appendFileSync(ENV_FILE, `${fs.existsSync(ENV_FILE) ? "\n" : ""}${name}=${value}\n`);
  process.env[name] = value;
  console.log(`[config] Generated ${name} for local development and saved it to .env`);
  return value;
}

export const config = {
  isProd,
  port: Number(process.env.PORT) || 5520,
  baseUrl: (process.env.BASE_URL || `http://localhost:${Number(process.env.PORT) || 5520}`).replace(/\/$/, ""),
  databaseUrl: process.env.DATABASE_URL || "",
  sessionSecret: ensureDevSecret("SESSION_SECRET", () => crypto.randomBytes(32).toString("hex")),
  admin: {
    email: ensureDevSecret("ADMIN_EMAIL", () => "admin@pleasureempire.test"),
    password: ensureDevSecret("ADMIN_PASSWORD", () => crypto.randomBytes(12).toString("base64url")),
    name: process.env.ADMIN_NAME || "Site Administrator"
  },
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY || "",
    publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || "",
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || ""
  },
  email: {
    resendKey: process.env.RESEND_API_KEY || "",
    from: process.env.EMAIL_FROM || "Pleasure Empire <concierge@pleasureempire.travel>"
  },
  // Mock payments are for demos only. They are refused in production unless explicitly allowed.
  allowMockPayments: !isProd || process.env.ALLOW_MOCK_PAYMENTS === "true"
};

export const stripeEnabled = Boolean(config.stripe.secretKey && config.stripe.publishableKey);

/* Production must not run on the embedded local database (its files vanish on most hosts)
   or without a public address (used in emails, payment returns and sign-in links). */
if (isProd) {
  if (!config.databaseUrl) throw new Error("DATABASE_URL is required in production (your Neon connection string).");
  if (!process.env.BASE_URL) throw new Error("BASE_URL is required in production, e.g. https://pleasureempire.travel");
}

/** Things that still work but need attention before taking real bookings. */
export function setupWarnings() {
  const w = [];
  if (!config.databaseUrl) w.push("Using the local database in .data/. Set DATABASE_URL to use Neon.");
  if (!config.email.resendKey) w.push("No RESEND_API_KEY: emails (sign-in links, confirmations, receipts) are only printed to this console.");
  if (!stripeEnabled) w.push("No Stripe keys: card payments run in demo mode" + (isProd ? " and are refused." : "."));
  else if (!config.stripe.webhookSecret) w.push("STRIPE_WEBHOOK_SECRET is missing: payments that finish after the guest closes the page won't be recorded.");
  if (isProd && /^sk_test_/.test(config.stripe.secretKey)) w.push("Stripe is in test mode on a production server.");
  return w;
}
