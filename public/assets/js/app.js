/* Pleasure Empire — shared site behaviour */
(function () {
  "use strict";

  /* ---------- Utilities ---------- */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const money = (n, dp = 0) => (Number(n) < 0 ? "−$" : "$") + Math.abs(Number(n)).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");
  const isoDate = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const fmtDate = (s) => { if (!s) return ""; const d = new Date(s + "T12:00:00"); return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };
  const nightsBetween = (a, b) => Math.max(0, Math.round((new Date(b) - new Date(a)) / 86400000));

  const store = {
    get(k, f) { try { const v = localStorage.getItem("pe_" + k); return v ? JSON.parse(v) : f; } catch (e) { return f; } },
    set(k, v) { try { localStorage.setItem("pe_" + k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem("pe_" + k); } catch (e) {} }
  };

  /* ---------- Icons ---------- */
  const icon = {
    user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M3 8h18M3 16h18"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M5 5l14 14M19 5L5 19"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="4" y="10" width="16" height="11" rx="1"/><path d="M8 10V7a4 4 0 018 0v3"/></svg>',
    arrow: '<span class="arrow" aria-hidden="true">→</span>',
    ig: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".8" fill="currentColor"/></svg>',
    li: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4.98 3.5a2.5 2.5 0 110 5 2.5 2.5 0 010-5zM3 9h4v12H3zM9 9h3.8v1.7h.1c.5-1 1.8-2 3.8-2 4 0 4.8 2.6 4.8 6V21h-4v-5.6c0-1.3 0-3-1.9-3s-2.1 1.4-2.1 2.9V21H9z"/></svg>',
    wa: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 004.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91A9.85 9.85 0 0012.04 2zm0 18.15h-.01a8.23 8.23 0 01-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 01-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24a8.24 8.24 0 018.24 8.25c0 4.54-3.7 8.23-8.24 8.23zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.13-.16.24-.64.8-.78.97-.15.16-.29.18-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.01-.38.11-.5.11-.11.25-.29.37-.43.13-.15.17-.25.25-.42.08-.16.04-.31-.02-.43-.06-.12-.56-1.34-.76-1.84-.2-.48-.41-.42-.56-.43h-.48c-.16 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.15-1.18-.07-.1-.23-.16-.48-.28z"/></svg>',
    yt: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M23 7.2a3 3 0 00-2.1-2.1C19 4.6 12 4.6 12 4.6s-7 0-8.9.5A3 3 0 001 7.2 31 31 0 00.5 12a31 31 0 00.5 4.8 3 3 0 002.1 2.1c1.9.5 8.9.5 8.9.5s7 0 8.9-.5a3 3 0 002.1-2.1 31 31 0 00.5-4.8 31 31 0 00-.5-4.8zM9.8 15V9l5.7 3z"/></svg>'
  };

  const logo = '<svg class="brand-mark" viewBox="0 0 40 40" fill="none" aria-hidden="true"><circle cx="20" cy="20" r="19" stroke="currentColor" stroke-width="1"/><path d="M13 29V11h7.5a5.5 5.5 0 010 11H13" stroke="currentColor" stroke-width="1.3"/><path d="M20 6l1.6 3.2L25 10l-3.4.8L20 14l-1.6-3.2L15 10l3.4-.8z" fill="#c5a059"/></svg>';

  /* ---------- Header & footer ---------- */
  const navItems = [
    ["vacations.html", "Journeys"],
    ["private-jets.html", "Private Jets"],
    ["flights.html", "Flights"],
    ["hotels.html", "Hotels"],
    ["events.html", "Events"],
    ["about.html", "About"],
    ["contact.html", "Contact"]
  ];

  /* WhatsApp chat support: the number and opening message are set by the admin. */
  function waLink(text) {
    const c = window.PE_DATA && PE_DATA.contact;
    if (!c || !c.whatsapp) return "";
    return `https://wa.me/${encodeURIComponent(c.whatsapp)}?text=${encodeURIComponent(text || c.whatsappMessage || "")}`;
  }
  function renderWhatsApp() {
    const href = waLink();
    if (!href || document.body.classList.contains("admin") || document.querySelector(".wa-float")) return;
    const a = document.createElement("a");
    a.className = "wa-float"; a.href = href; a.target = "_blank"; a.rel = "noopener";
    a.setAttribute("aria-label", "Chat with us on WhatsApp (opens WhatsApp)");
    a.innerHTML = `${icon.wa}<span>Chat with us</span>`;
    document.body.appendChild(a);
  }

  function renderChrome() {
    const page = (location.pathname.split("/").pop() || "index.html").toLowerCase();
    const user = null; // updated once /api/me responds
    const count = 0;
    const header = $("[data-header]");
    if (header) {
      header.className = "site-header";
      header.innerHTML = `
        <div class="container">
          <a href="index.html" class="brand" aria-label="Pleasure Empire home">${logo}<span class="brand-name">Pleasure Empire<small>Travels and Experience</small></span></a>
          <nav class="nav" aria-label="Primary">
            ${navItems.map(([h, l]) => `<a class="nav-link" href="${h}" ${page === h ? 'aria-current="page"' : ""}>${l}</a>`).join("")}
          </nav>
          <div class="header-actions">
            <a class="icon-btn" href="account.html" aria-label="${user ? "My account" : "Sign in"}">${icon.user}${count ? `<span class="badge-dot">${count}</span>` : ""}</a>
            <a class="btn btn-gold btn-reserve" href="vacations.html">Book Now</a>
            <button class="icon-btn menu-toggle" aria-label="Open menu" aria-expanded="false" aria-controls="mobile-nav">${icon.menu}</button>
          </div>
        </div>`;
      const mob = document.createElement("div");
      mob.className = "mobile-nav"; mob.id = "mobile-nav"; mob.setAttribute("aria-label", "Menu");
      mob.innerHTML = `
        <div class="top"><a href="index.html" class="brand">${logo}<span class="brand-name">Pleasure Empire</span></a>
        <button class="icon-btn" data-close-menu aria-label="Close menu">${icon.close}</button></div>
        <nav>${navItems.map(([h, l]) => `<a href="${h}">${l}</a>`).join("")}<a href="account.html">${user ? "My Account" : "Sign In"}</a></nav>
        <div class="bottom"><a class="btn btn-gold btn-block" href="vacations.html">Book Now</a><a class="btn btn-light btn-block" href="tel:+18005550199">+1 800 555 0199</a></div>`;
      document.body.appendChild(mob);
      const toggle = $(".menu-toggle", header);
      const setOpen = (o) => { mob.classList.toggle("open", o); toggle.setAttribute("aria-expanded", o); document.body.style.overflow = o ? "hidden" : ""; if (o) $("[data-close-menu]", mob).focus(); };
      toggle.addEventListener("click", () => setOpen(true));
      $("[data-close-menu]", mob).addEventListener("click", () => { setOpen(false); toggle.focus(); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && mob.classList.contains("open")) setOpen(false); });
      const onScroll = () => header.classList.toggle("scrolled", window.scrollY > 40);
      onScroll(); window.addEventListener("scroll", onScroll, { passive: true });
      // Reflect the signed-in state from the server session
      currentUser().then((u) => {
        if (!u) return;
        const acc = $('.header-actions a[href="account.html"]', header);
        if (acc) { acc.setAttribute("aria-label", `My account (${u.first})`); acc.insertAdjacentHTML("beforeend", '<span class="badge-dot" aria-hidden="true">✓</span>'); }
        const m = $('nav a[href="account.html"]', mob); if (m) m.textContent = "My Account";
      });
    }

    const footer = $("[data-footer]");
    if (footer) {
      footer.className = "site-footer";
      footer.innerHTML = `
        <div class="container">
          <div class="footer-top">
            <div>
              <a href="index.html" class="brand" style="color:#fff">${logo}<span class="brand-name">Pleasure Empire<small>Travels and Experience</small></span></a>
              <p style="margin-top:24px;max-width:36ch">Private journeys, charter aviation and hand-picked hotels, arranged with discretion since 2009.</p>
              <form class="newsletter" data-newsletter novalidate>
                <label class="sr-only" for="nl-email">Email address</label>
                <input id="nl-email" type="email" placeholder="Receive The Empire Letter" required>
                <button type="submit">Subscribe</button>
              </form>
              <div class="socials">
                <a href="#" aria-label="Instagram">${icon.ig}</a><a href="#" aria-label="LinkedIn">${icon.li}</a><a href="#" aria-label="YouTube">${icon.yt}</a>
              </div>
            </div>
            <div><h2>Travel</h2><ul>
              <li><a href="vacations.html">Journeys &amp; Tours</a></li><li><a href="private-jets.html">Private Jet Charter</a></li>
              <li><a href="flights.html">First &amp; Business Flights</a></li><li><a href="hotels.html">Hotels &amp; Villas</a></li>
              <li><a href="events.html">Events &amp; Tickets</a></li></ul></div>
            <div><h2>Company</h2><ul>
              <li><a href="about.html">Our Story</a></li><li><a href="about.html#concierge">Concierge</a></li>
              <li><a href="contact.html">Contact</a></li><li><a href="account.html">My Account</a></li></ul></div>
            <div><h2>Reach Us</h2><ul>
              <li><a href="tel:+18005550199">+1 800 555 0199</a></li>${waLink() ? `<li><a href="${waLink()}" target="_blank" rel="noopener">Chat on WhatsApp</a></li>` : ""}<li><a href="mailto:concierge@pleasureempire.travel">concierge@pleasureempire.travel</a></li>
              <li>24 / 7 private concierge</li><li>London · New York · Dubai</li></ul></div>
          </div>
          <div class="footer-bottom">
            <span>© ${new Date().getFullYear()} Pleasure Empire Travel Ltd. All rights reserved.</span>
            <nav aria-label="Legal"><a href="legal.html#terms">Terms</a><a href="legal.html#privacy">Privacy</a><a href="legal.html#cookies">Cookies</a><a href="legal.html#booking">Booking Conditions</a></nav>
          </div>
        </div>`;
      const nl = $("[data-newsletter]", footer);
      nl.addEventListener("submit", (e) => {
        e.preventDefault();
        const inp = $("input", nl);
        if (!/^\S+@\S+\.\S+$/.test(inp.value)) { toast("Please enter a valid email address."); inp.focus(); return; }
        api("/api/newsletter", { method: "POST", body: { email: inp.value.trim() } })
          .then(() => { inp.value = ""; toast("Thank you. The next Empire Letter is on its way to you."); })
          .catch((err) => toast(err.message));
      });
    }
  }

  /* ---------- Toast ---------- */
  let toastEl, toastTimer;
  function toast(msg) {
    if (!toastEl) { toastEl = document.createElement("div"); toastEl.className = "toast"; toastEl.setAttribute("role", "status"); toastEl.setAttribute("aria-live", "polite"); document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove("show"), 3600);
  }

  /* ---------- Reveal on scroll ---------- */
  function initReveal() {
    const els = $$(".reveal:not(.in)");
    if (!("IntersectionObserver" in window)) { els.forEach((e) => e.classList.add("in")); return; }
    const io = new IntersectionObserver((entries) => entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } }), { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    els.forEach((e) => io.observe(e));
  }

  /* ---------- Modal ---------- */
  function openModal(html, opts = {}) {
    let m = $("#pe-modal");
    if (!m) {
      m = document.createElement("div"); m.id = "pe-modal"; m.className = "modal";
      m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true");
      document.body.appendChild(m);
      m.addEventListener("click", (e) => { if (e.target.closest("[data-modal-close]") || e.target.classList.contains("modal-backdrop")) closeModal(); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && m.classList.contains("open")) closeModal(); });
    }
    m._return = document.activeElement;
    m.innerHTML = `<div class="modal-backdrop"></div><div class="modal-dialog" ${opts.label ? `aria-label="${esc(opts.label)}"` : ""}>
      <button class="modal-close" data-modal-close aria-label="Close">${icon.close}</button>${html}</div>`;
    m.classList.add("open"); document.body.style.overflow = "hidden";
    setTimeout(() => { const f = $("input, select, button:not(.modal-close)", m); (f || $(".modal-close", m)).focus(); }, 50);
    return m;
  }
  function closeModal() {
    const m = $("#pe-modal"); if (!m) return;
    m.classList.remove("open"); document.body.style.overflow = "";
    if (m._return) m._return.focus();
  }

  /* ---------- API ---------- */
  async function api(url, { method = "GET", body } = {}) {
    let res;
    try {
      res = await fetch(url, { method, credentials: "same-origin", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    } catch (e) { throw new Error("We couldn't reach our servers. Please check your connection and try again."); }
    const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
    if (!res.ok) { const err = new Error((data && data.error) || "Something went wrong. Please try again."); err.status = res.status; throw err; }
    return data;
  }
  let mePromise;
  const currentUser = () => (mePromise ||= api("/api/me").then((d) => d.user).catch(() => null));

  /* ---------- Booking hand-off ---------- */
  // The checkout receives only the booking *spec*; the server prices it.
  function startCheckout(spec) {
    store.set("pending", { spec, at: Date.now() });
    location.href = "checkout.html";
  }

  /* ---------- Stepper control ---------- */
  function initSteppers(root = document) {
    $$(".stepper", root).forEach((s) => {
      if (s._init) return; s._init = true;
      const out = $("output", s), min = +s.dataset.min || 0, max = +s.dataset.max || 20;
      s.addEventListener("click", (e) => {
        const b = e.target.closest("button"); if (!b) return;
        let v = +out.value + (b.dataset.step === "up" ? 1 : -1);
        v = Math.min(max, Math.max(min, v)); out.value = v; out.textContent = v;
        s.dispatchEvent(new CustomEvent("change", { bubbles: true }));
      });
    });
  }
  const stepperHTML = (name, val, min, max, label) =>
    `<div class="stepper" data-name="${name}" data-min="${min}" data-max="${max}" role="group" aria-label="${label}">
      <button type="button" data-step="down" aria-label="Decrease ${label}">−</button><output aria-live="polite" value="${val}">${val}</output><button type="button" data-step="up" aria-label="Increase ${label}">+</button></div>`;

  /* ---------- Geo helpers ---------- */
  function distanceNm(a, b) {
    const R = 3440.065, toR = (d) => (d * Math.PI) / 180;
    const dLat = toR(b.lat - a.lat), dLng = toR(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const airport = (code) => window.PE_DATA.airports.find((a) => a.code === code);
  const fmtDuration = (hrs) => Math.floor(hrs) + "h " + pad(Math.round((hrs % 1) * 60)) + "m";

  // Deterministic pseudo-random from a string seed
  function seeded(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; }; }

  /* ---------- Form validation ---------- */
  function validate(form) {
    let ok = true, first = null;
    $$("[data-validate]", form).forEach((inp) => {
      const field = inp.closest(".field"); const rule = inp.dataset.validate; const v = inp.value.trim();
      let valid = true;
      if (rule.includes("required") && !v) valid = false;
      if (valid && rule.includes("email") && v && !/^\S+@\S+\.\S+$/.test(v)) valid = false;
      if (valid && rule.includes("phone") && v && v.replace(/\D/g, "").length < 7) valid = false;
      if (valid && inp.type === "checkbox" && rule.includes("required") && !inp.checked) valid = false;
      if (valid && inp._customCheck) valid = inp._customCheck(v);
      if (field) field.classList.toggle("invalid", !valid);
      inp.setAttribute("aria-invalid", !valid);
      if (!valid) { ok = false; if (!first) first = inp; }
    });
    if (first) first.focus();
    return ok;
  }

  /* ---------- Testimonials ---------- */
  function initSlider() {
    $$("[data-slider]").forEach((sl) => {
      const slides = $$(".quote-slide", sl), dots = $(".slider-dots", sl);
      if (!slides.length || !dots) return;
      let i = 0, timer;
      dots.innerHTML = slides.map((_, n) => `<button type="button" aria-label="Show testimonial ${n + 1}"></button>`).join("");
      const go = (n) => { i = n; slides.forEach((s, k) => s.classList.toggle("active", k === n)); $$("button", dots).forEach((d, k) => d.setAttribute("aria-current", k === n)); };
      const auto = () => { clearInterval(timer); timer = setInterval(() => go((i + 1) % slides.length), 7000); };
      $$("button", dots).forEach((d, n) => d.addEventListener("click", () => { go(n); auto(); }));
      go(0); auto();
    });
  }

  /* ---------- Date defaults ---------- */
  function initDates() {
    const today = new Date();
    $$("input[type=date]").forEach((d) => {
      if (!d.min) d.min = isoDate(today);
      if (!d.value && d.dataset.offset) d.value = isoDate(addDays(today, +d.dataset.offset));
    });
  }

  /* ---------- Expose ---------- */
  window.PE = { api, currentUser, $, $$, money, esc, fmtDate, isoDate, addDays, nightsBetween, store, toast, openModal, closeModal, startCheckout, initSteppers, stepperHTML, distanceNm, airport, fmtDuration, seeded, validate, icon, initReveal, waLink };

  document.addEventListener("DOMContentLoaded", () => {
    renderChrome(); renderWhatsApp(); initDates(); initSteppers(); initSlider(); initReveal();
  });
})();
