/* Search and sharing: robots.txt, sitemap.xml, and canonical / Open Graph tags added to public pages as they are served.
   Absolute URLs come from BASE_URL, so the HTML files themselves stay environment-free. */
import fs from "node:fs";
import path from "node:path";
import { config, ROOT } from "./config.js";

// Pages search engines should index, with the image shown when a link is shared.
const PAGES = {
  "index": { path: "/", image: "red-sea.webp", priority: "1.0" },
  "vacations": { image: "great-barrier-reef.webp", priority: "0.9" },
  "private-jets": { image: "jet-clouds.jpg", priority: "0.9" },
  "flights": { image: "airliner.jpg", priority: "0.8" },
  "hotels": { image: "suite-manhattan.webp", priority: "0.9" },
  "events": { image: "red-sea.webp", priority: "0.8" },
  "about": { image: "lake-como.webp", priority: "0.6" },
  "contact": { image: "ha-long-bay.webp", priority: "0.6" },
  "legal": { image: "red-sea.webp", priority: "0.3" }
};
const pageUrl = (name) => `${config.baseUrl}${PAGES[name].path || `/${name}.html`}`;

const cache = new Map();
const escAttr = (s) => String(s).replace(/&(?!amp;|lt;|gt;|quot;|#39;)/g, "&amp;").replace(/"/g, "&quot;");

function withTags(name) {
  if (config.isProd && cache.has(name)) return cache.get(name);
  let html = fs.readFileSync(path.join(ROOT, "public", `${name}.html`), "utf8");
  const title = (html.match(/<title>([^<]*)<\/title>/) || [])[1] || "Pleasure Empire";
  const desc = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || "";
  const tags = [
    `<link rel="canonical" href="${escAttr(pageUrl(name))}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Pleasure Empire">`,
    `<meta property="og:title" content="${escAttr(title)}">`,
    desc ? `<meta property="og:description" content="${escAttr(desc)}">` : "",
    `<meta property="og:url" content="${escAttr(pageUrl(name))}">`,
    `<meta property="og:image" content="${escAttr(`${config.baseUrl}/assets/img/${PAGES[name].image}`)}">`,
    `<meta name="twitter:card" content="summary_large_image">`
  ].filter(Boolean).join("\n  ");
  html = html.replace("</head>", `  ${tags}\n</head>`);
  cache.set(name, html);
  return html;
}

export function seo(app) {
  app.get("/robots.txt", (_req, res) => res.type("text/plain").send(
    `User-agent: *\nDisallow: /admin/\nDisallow: /api/\nDisallow: /account.html\nDisallow: /checkout.html\n\nSitemap: ${config.baseUrl}/sitemap.xml\n`));

  app.get("/sitemap.xml", (_req, res) => res.type("application/xml").send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.keys(PAGES)
      .map((n) => `  <url><loc>${pageUrl(n)}</loc><priority>${PAGES[n].priority}</priority></url>`).join("\n")}\n</urlset>\n`));

  app.get(["/", "/:page.html", "/:page"], (req, res, next) => {
    const name = req.path === "/" ? "index" : req.params.page;
    if (!Object.prototype.hasOwnProperty.call(PAGES, name)) return next();
    try { res.type("html").setHeader("Cache-Control", "no-cache"); res.send(withTags(name)); } catch (e) { next(e); }
  });
}
