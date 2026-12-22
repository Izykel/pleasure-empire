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
