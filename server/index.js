/* Pleasure Empire: web server, booking API and admin. */
import express from "express";
import path from "node:path";
import { config, stripeEnabled, ROOT, setupWarnings } from "./config.js";
import { initDb, db } from "./db.js";
import { loadUser, loadStaff } from "./auth.js";
import { getCatalogue } from "./pricing.js";
import { router as publicRouter, webhookHandler } from "./routes/public.js";
import { router as adminRouter } from "./routes/admin.js";
import { startJobs } from "./jobs.js";
import { seo } from "./seo.js";
import { serveUpload, importDiskUploads } from "./uploads.js";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

/* Security headers */
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy", [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://js.stripe.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: https://*.stripe.com",
    "frame-src https://js.stripe.com https://hooks.stripe.com",
    "connect-src 'self' https://api.stripe.com",
    "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self'"
  ].join("; "));
  if (config.isProd) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  next();
});

/* Stripe webhook needs the raw body, so it is mounted before the JSON parser. */
app.post("/api/stripe/webhook", express.raw({ type: "application/json" }), webhookHandler);

/* CSRF protection: state-changing API calls must be JSON (cross-site forms can't send JSON without CORS). */
app.use("/api", (req, res, next) => {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && !req.is("application/json")) {
    return res.status(415).json({ error: "Requests must be sent as JSON." });
  }
  if (req.method === "POST" && req.path === "/admin/images") return next(); // has its own larger limit
  express.json({ limit: "100kb" })(req, res, next);
});

app.use("/api", loadUser, loadStaff);
app.use("/api", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
app.use("/api/admin", adminRouter);
app.use("/api", publicRouter);
app.use("/api", (_req, res) => res.status(404).json({ error: "Not found." }));

/* The front end reads the catalogue as window.PE_DATA, generated live from the database. */
app.get("/assets/js/data.js", async (_req, res, next) => {
  try {
    const c = await getCatalogue();
    res.type("application/javascript").setHeader("Cache-Control", "no-cache");
    res.send(`window.PE_DATA = ${JSON.stringify(c).replace(/</g, "\\u003c")};`);
  } catch (e) { next(e); }
});

/* Liveness for the host's health checks: answers 200 only when the database responds. */
app.get("/healthz", async (_req, res) => {
  try { const ms = await db.ping(); res.setHeader("Cache-Control", "no-store"); res.json({ ok: true, db: db.driverName, ms }); }
  catch (e) { res.status(503).json({ ok: false, error: "database unreachable" }); }
});

/* Uploaded images are served from the database (see server/uploads.js). */
app.get("/assets/img/uploads/:name", serveUpload);

app.use("/admin", (_req, res, next) => { res.setHeader("X-Robots-Tag", "noindex, nofollow"); next(); });
seo(app);
app.use(express.static(path.join(ROOT, "public"), { extensions: ["html"], maxAge: config.isProd ? "7d" : 0 }));
app.use((_req, res) => res.status(404).sendFile(path.join(ROOT, "public", "404.html")));

/* Errors: known validation errors carry a status; everything else is logged and hidden. */
app.use((err, req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(`[error] ${req.method} ${req.originalUrl}`, err);
  const message = status >= 500 ? "Something went wrong on our side. Please try again or call our concierge." : err.message;
  if (req.originalUrl.startsWith("/api")) return res.status(status).json({ error: message });
  res.status(status).send(message);
});

await initDb();
await importDiskUploads();
const server = app.listen(config.port, () => {
  console.log(`\nPleasure Empire running at ${config.baseUrl}`);
  console.log(`  Admin:     ${config.baseUrl}/admin/`);
  console.log(`  Database:  ${db.driverName}`);
  console.log(`  Payments:  ${stripeEnabled ? "Stripe" : config.allowMockPayments ? "demo mode (no real charges)" : "disabled"}`);
  console.log(`  Email:     ${config.email.resendKey ? "Resend" : "console only"}\n`);
  for (const w of setupWarnings()) console.warn(`  ! ${w}`);
});

const jobs = process.env.DISABLE_JOBS === "true" ? null : startJobs();

const shutdown = async () => { clearInterval(jobs); server.close(); await db.close(); process.exit(0); };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
