/* Pleasure Empire — checkout.
   Prices always come from the server (/api/quote). Payment uses Stripe's Payment Element
   when the server provides a publishable key, otherwise the demo gateway (development only).
   Card numbers never touch our server. */
document.addEventListener("DOMContentLoaded", async function () {
  "use strict";
  const { $, $$, money, esc, fmtDate, store, validate, toast, icon, api, currentUser } = PE;
  const root = $("#checkout-root");
  const pending = store.get("pending", null);

  function empty(title = "Nothing to check out <em>yet</em>", text = "Choose a journey, charter, flight or hotel and your reservation will appear here.") {
    root.innerHTML = `
      <div class="confirm" style="padding:60px 0">
        <p class="eyebrow" style="justify-content:center">Checkout</p>
        <h1 style="font-size:clamp(40px,5vw,64px)">${title}</h1>
        <p class="lead">${text}</p>
        <div class="hero-ctas" style="justify-content:center;margin-top:32px">
          <a class="btn btn-gold" href="vacations.html">Browse Journeys <span class="arrow">→</span></a>
          <a class="btn btn-ghost" href="hotels.html">Browse Hotels</a>
        </div>
      </div>`;
  }
  const state = { step: 1, addons: new Set(), plan: "full", method: "card", traveller: {}, quote: null };
  // Returning from a redirect-based payment method (some wallets / 3-D Secure flows)
  const returnRef = new URLSearchParams(location.search).get("ref");
  if (returnRef) {
    try { const b = await api(`/api/bookings/${encodeURIComponent(returnRef)}/sync`, { method: "POST", body: {} }); store.del("pending"); return confirmPage(b); }
    catch (err) { toast(err.message); }
  }
  if (!pending || !pending.spec) return empty();

  const [cfg, user] = await Promise.all([api("/api/config").catch(() => ({})), currentUser()]);
  const ADDONS = (window.PE_DATA && PE_DATA.addons) || [];

  async function refreshQuote() {
    state.quote = await api("/api/quote", { method: "POST", body: { spec: pending.spec, addons: [...state.addons], plan: state.plan } });
    return state.quote;
  }
  try { await refreshQuote(); }
  catch (err) { store.del("pending"); return empty("This reservation is <em>unavailable</em>", esc(err.message)); }

  const item = () => state.quote.item, totals = () => state.quote.totals;

  function summaryHTML() {
    const it = item(), t = totals();
    return `
      <aside class="summary" aria-label="Booking summary">
        <div class="s-media"><img src="${esc(it.image)}" alt=""></div>
        <div class="s-body">
          <span class="label" style="color:var(--green-300)">${esc(it.kind)}</span>
          <h3>${esc(it.title)}</h3>
          <p class="small" style="color:var(--green-300);margin:0">${esc(it.subtitle)}</p>
          <ul class="line-items">${it.details.map(([k, v]) => `<li><span>${esc(k)}</span><span>${esc(v)}</span></li>`).join("")}</ul>
          <ul class="line-items" style="margin-top:0">
            ${it.lines.map(([k, v]) => `<li><span>${esc(k)}</span><span>${v ? money(v) : "Included"}</span></li>`).join("")}
            ${t.extras.map(([k, v]) => `<li><span>${esc(k)}</span><span>${money(v)}</span></li>`).join("")}
            ${t.tax ? `<li><span>Taxes &amp; service</span><span>${money(t.tax)}</span></li>` : ""}
          </ul>
          <div class="total"><span class="label">Total (USD)</span><span class="amount">${money(t.total)}</span></div>
          ${t.plan === "deposit" ? `<div class="total" style="margin-top:10px"><span class="label">Due today (20%)</span><span style="color:#fff">${money(t.dueNow)}</span></div>` : ""}
          ${it.kind === "Private Jet" ? `<p class="small" style="color:var(--green-300);margin:16px 0 0">Your charter manager confirms the aircraft and crew within the hour.</p>` : ""}
        </div>
      </aside>`;
  }

  function stepsHTML() {
    const names = ["Traveller details", "Payment", "Confirmation"];
    return `<ol class="steps" aria-label="Checkout progress">${names.map((n, i) => `<li class="${i + 1 < state.step ? "done" : i + 1 === state.step ? "current" : ""}" ${i + 1 === state.step ? 'aria-current="step"' : ""}>${n}</li>`).join("")}</ol>`;
  }

  function layout(inner) {
    root.innerHTML = `
      <p class="crumbs" style="color:var(--ink-soft)"><a href="index.html">Home</a> / Secure Checkout</p>
      <h1 style="font-size:clamp(38px,4.6vw,58px);margin-bottom:36px">Complete your <em>reservation</em></h1>
      ${stepsHTML()}
      <div class="checkout"><div>${inner}</div>${summaryHTML()}</div>`;
    window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  async function updateQuote() {
    try { await refreshQuote(); } catch (err) { toast(err.message); }
    const s = $(".summary", root); if (s) s.outerHTML = summaryHTML();
    payLabel();
    const full = $("[data-full]"), dep = $("[data-dep]");
    if (full && dep) { full.textContent = `${money(totals().total)} today`; dep.textContent = `${money(Math.round(totals().total * 0.2))} today, the balance 60 days before departure`; }
  }
  const lockIcon = icon.lock.replace("<svg", '<svg width="16" height="16"');
  function payLabel() {
    const pb = $("#pay-btn"); if (!pb) return;
    pb.innerHTML = state.method === "wire" ? `Hold Reservation <span class="arrow">→</span>` : `${lockIcon} Pay ${money(totals().dueNow)}`;
  }
  const termsHTML = `<label class="check"><input type="checkbox" id="p-terms" data-validate="required"><span>I agree to the <a class="link" style="font-size:11px" href="legal.html#booking" target="_blank">Booking Conditions</a> and <a class="link" style="font-size:11px" href="legal.html#privacy" target="_blank">Privacy Policy</a>.</span></label>`;

  /* ---------- Step 1: traveller ---------- */
  function step1() {
    state.step = 1;
    const tv = Object.assign({ first: user ? user.first : "", last: user ? user.last : "", email: user ? user.email : "", phone: user ? user.phone || "" : "", country: (user && user.country) || "United States", requests: "" }, state.traveller);
    layout(`
      <form id="f1" novalidate>
        <div class="panel">
          <h2 class="h3">Lead traveller</h2>
          ${user ? `<div class="notice">Signed in as <strong>${esc(user.email)}</strong>. This booking will appear in your account.</div>` : `<div class="notice">Already a member? <a class="link" href="account.html?next=checkout" style="font-size:11px">Sign in</a> to use your saved details.</div>`}
          <div class="form-row">
            <div class="field"><label for="c-first">First name</label><input id="c-first" autocomplete="given-name" value="${esc(tv.first)}" data-validate="required"><span class="error">Please enter your first name.</span></div>
            <div class="field"><label for="c-last">Last name</label><input id="c-last" autocomplete="family-name" value="${esc(tv.last)}" data-validate="required"><span class="error">Please enter your last name.</span></div>
          </div>
          <div class="form-row">
            <div class="field"><label for="c-email">Email</label><input id="c-email" type="email" autocomplete="email" value="${esc(tv.email)}" data-validate="required email"><span class="error">Please enter a valid email address.</span></div>
            <div class="field"><label for="c-phone">Phone</label><input id="c-phone" type="tel" autocomplete="tel" value="${esc(tv.phone)}" data-validate="required phone"><span class="error">Please enter a contact number.</span></div>
          </div>
          <div class="field"><label for="c-country">Country of residence</label>
            <select id="c-country" autocomplete="country-name">${["United States", "United Kingdom", "United Arab Emirates", "Canada", "Australia", "France", "Germany", "Italy", "Saudi Arabia", "Singapore", "Switzerland", "Other"].map((c) => `<option ${c === tv.country ? "selected" : ""}>${c}</option>`).join("")}</select></div>
          <div class="field"><label for="c-req">Special requests <span style="text-transform:none;letter-spacing:0">(optional)</span></label>
            <textarea id="c-req" maxlength="2000" placeholder="Dietary needs, celebrations, accessibility requirements…">${esc(tv.requests)}</textarea></div>
        </div>
        ${item().kind === "Event" ? "" : `<div class="panel">
          <h2 class="h3">Enhance your trip</h2>
          ${ADDONS.map((a) => `<label class="check" style="justify-content:space-between;border:1px solid var(--line);padding:16px 18px;margin-bottom:10px">
              <span style="display:flex;gap:12px"><input type="checkbox" value="${esc(a.id)}" ${state.addons.has(a.id) ? "checked" : ""}><span><strong style="font-weight:500">${esc(a.label)}</strong><br><span class="small muted">${esc(a.desc)}</span></span></span>
              <span class="price" style="font-size:20px;white-space:nowrap"><span class="amt">${money(a.flat || Math.round(item().subtotal * a.pct))}</span></span></label>`).join("")}
        </div>`}
        <div style="display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap">
          <a href="javascript:history.back()" class="link">← Back</a>
          <button class="btn btn-gold" type="submit">Continue to Payment <span class="arrow">→</span></button>
        </div>
      </form>`);
    const f = $("#f1");
    $$("input[type=checkbox]", f).forEach((cb) => cb.addEventListener("change", () => { cb.checked ? state.addons.add(cb.value) : state.addons.delete(cb.value); updateQuote(); }));
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!validate(f)) return;
      state.traveller = { first: $("#c-first").value.trim(), last: $("#c-last").value.trim(), email: $("#c-email").value.trim(), phone: $("#c-phone").value.trim(), country: $("#c-country").value, requests: $("#c-req").value.trim() };
      step2();
    });
  }

  /* ---------- Step 2: payment ---------- */
  const luhn = (num) => { let s = 0, dbl = false; for (let i = num.length - 1; i >= 0; i--) { let d = +num[i]; if (dbl) { d *= 2; if (d > 9) d -= 9; } s += d; dbl = !dbl; } return s % 10 === 0; };
  const brandOf = (n) => /^4/.test(n) ? "VISA" : /^(5[1-5]|2[2-7])/.test(n) ? "MASTERCARD" : /^3[47]/.test(n) ? "AMEX" : /^6/.test(n) ? "DISCOVER" : "";
  let stripeJs = null, elements = null;

  async function loadStripe() {
    if (stripeJs) return stripeJs;
    await new Promise((res, rej) => { const s = document.createElement("script"); s.src = "https://js.stripe.com/v3/"; s.onload = res; s.onerror = () => rej(new Error("Couldn't load the secure payment form. Please refresh and try again.")); document.head.appendChild(s); });
    stripeJs = window.Stripe(cfg.stripePublishableKey);
    return stripeJs;
  }

  function step2() {
    state.step = 2;
    const t = totals(), it = item();
    if (!cfg.bankTransfer && state.method === "wire") state.method = "card";
    layout(`
      <form id="f2" novalidate>
        ${it.depositAllowed ? `<div class="panel"><h2 class="h3">Payment plan</h2>
          <div class="pay-methods" style="grid-template-columns:1fr 1fr" role="group" aria-label="Payment plan">
            <button type="button" class="pay-method" data-plan="full" aria-pressed="${state.plan === "full"}"><b>Pay in full</b><span class="small muted" data-full></span></button>
            <button type="button" class="pay-method" data-plan="deposit" aria-pressed="${state.plan === "deposit"}"><b>Reserve with 20% deposit</b><span class="small muted" data-dep></span></button>
          </div></div>` : ""}
        <div class="panel">
          <h2 class="h3">Payment method</h2>
          <div class="pay-methods" role="group" aria-label="Payment method">
            <button type="button" class="pay-method" data-method="card" aria-pressed="${state.method !== "wire"}"><b>Card or wallet</b><span class="small muted">Visa, Mastercard, Amex, Apple Pay, Google Pay</span></button>
            ${cfg.bankTransfer ? `<button type="button" class="pay-method" data-method="wire" aria-pressed="${state.method === "wire"}"><b>Bank transfer</b><span class="small muted">Held for 72 hours</span></button>` : ""}
          </div>
          <div id="method-body"></div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap">
          <button type="button" class="link" id="back1" style="background:none;border:0;border-bottom:1px solid;cursor:pointer">← Traveller details</button>
          <button class="btn btn-gold" type="submit" id="pay-btn"></button>
        </div>
        <p class="secure">${icon.lock} Card details go straight to our PCI-DSS Level 1 payment processor. We never see or store them.</p>
      </form>`);
    payLabel();
    const planText = () => { const tt = totals(); const full = $("[data-full]"), dep = $("[data-dep]");
      if (full) { const total = tt.total; full.textContent = `${money(total)} today`; dep.textContent = `${money(Math.round(total * 0.2))} today, the balance 60 days before departure`; } };
    planText();
    const f = $("#f2");
    $("#back1").addEventListener("click", step1);
    $$("[data-plan]", f).forEach((b) => b.addEventListener("click", async () => {
      state.plan = b.dataset.plan; $$("[data-plan]", f).forEach((x) => x.setAttribute("aria-pressed", x === b));
      await updateQuote(); if (elements) elements.update({ amount: totals().dueNow * 100 });
    }));
    $$("[data-method]", f).forEach((b) => b.addEventListener("click", () => { state.method = b.dataset.method; $$("[data-method]", f).forEach((x) => x.setAttribute("aria-pressed", x === b)); renderMethod(); payLabel(); }));

    async function renderMethod() {
      const mb = $("#method-body"); elements = null;
      if (state.method === "wire") {
        mb.innerHTML = `<p class="muted">We hold your reservation for 72 hours. Our bank details and your payment reference appear on the next screen and are emailed to you straight away. We confirm as soon as the funds arrive.</p>${termsHTML}`;
        return;
      }
      if (cfg.stripePublishableKey) {
        mb.innerHTML = `<div id="payment-element" style="min-height:220px;margin-bottom:20px"><p class="muted small">Loading secure payment form…</p></div>${termsHTML}`;
        try {
          const s = await loadStripe();
          elements = s.elements({ mode: "payment", amount: totals().dueNow * 100, currency: "usd", setupFutureUsage: state.plan === "deposit" ? "off_session" : undefined,
            appearance: { theme: "stripe", variables: { colorPrimary: "#1a4636", colorText: "#0f2a21", fontFamily: "Jost, Helvetica, sans-serif", borderRadius: "2px" } },
            fonts: [{ cssSrc: "https://fonts.googleapis.com/css2?family=Jost:wght@300;400;500" }] });
          $("#payment-element").innerHTML = "";
          elements.create("payment", { layout: "tabs", defaultValues: { billingDetails: { name: `${state.traveller.first} ${state.traveller.last}`, email: state.traveller.email, phone: state.traveller.phone } } }).mount("#payment-element");
        } catch (err) { $("#payment-element").innerHTML = `<div class="notice error">${esc(err.message)}</div>`; }
        return;
      }
      if (cfg.mockPayments) {
        const name = `${state.traveller.first} ${state.traveller.last}`;
        mb.innerHTML = `
          <div class="notice"><strong>Demo mode.</strong> No real payment is taken. Use test card <strong>4242 4242 4242 4242</strong>, any future expiry date and any CVC. Card <strong>4000 0000 0000 0002</strong> simulates a decline.</div>
          <div class="card-visual" aria-hidden="true">
            <div style="display:flex;justify-content:space-between;align-items:center"><span class="chip-ic"></span><span id="cv-brand" style="font-size:13px;letter-spacing:.2em"></span></div>
            <div class="num" id="cv-num">•••• •••• •••• ••••</div>
            <div class="meta"><span id="cv-name">${esc(name.toUpperCase())}</span><span id="cv-exp">MM/YY</span></div>
          </div>
          <div class="field"><label for="p-name">Name on card</label><input id="p-name" autocomplete="cc-name" value="${esc(name)}" data-validate="required"><span class="error">Please enter the cardholder name.</span></div>
          <div class="field"><label for="p-num">Card number</label><div class="input-icon"><input id="p-num" inputmode="numeric" autocomplete="cc-number" placeholder="1234 1234 1234 1234" maxlength="23" data-validate="required"><span class="card-brand" id="p-brand"></span></div><span class="error">Please enter a valid card number.</span></div>
          <div class="form-row three">
            <div class="field"><label for="p-exp">Expiry</label><input id="p-exp" inputmode="numeric" autocomplete="cc-exp" placeholder="MM / YY" maxlength="7" data-validate="required"><span class="error">Enter a valid future date.</span></div>
            <div class="field"><label for="p-cvc">CVC</label><input id="p-cvc" inputmode="numeric" autocomplete="cc-csc" placeholder="123" maxlength="4" data-validate="required"><span class="error">3–4 digits.</span></div>
            <div class="field"><label for="p-zip">Postcode</label><input id="p-zip" autocomplete="postal-code" placeholder="10001" data-validate="required"><span class="error">Required.</span></div>
          </div>${termsHTML}`;
        const num = $("#p-num"), exp = $("#p-exp"), cvc = $("#p-cvc"), nm = $("#p-name");
        num.addEventListener("input", () => {
          const d = num.value.replace(/\D/g, "").slice(0, 19);
          num.value = d.replace(/(.{4})/g, "$1 ").trim();
          const b = brandOf(d); $("#p-brand").textContent = b; $("#cv-brand").textContent = b;
          $("#cv-num").textContent = (d + "•".repeat(Math.max(0, 16 - d.length))).replace(/(.{4})/g, "$1 ").trim();
        });
        exp.addEventListener("input", () => {
          const d = exp.value.replace(/\D/g, "").slice(0, 4);
          exp.value = d.length > 2 ? d.slice(0, 2) + " / " + d.slice(2) : d;
          $("#cv-exp").textContent = d.length ? (d.slice(0, 2) + (d.length > 2 ? "/" + d.slice(2) : "")) : "MM/YY";
        });
        cvc.addEventListener("input", () => { cvc.value = cvc.value.replace(/\D/g, "").slice(0, 4); });
        nm.addEventListener("input", () => { $("#cv-name").textContent = nm.value.toUpperCase() || "CARDHOLDER"; });
        num._customCheck = (v) => { const d = v.replace(/\D/g, ""); return d.length >= 13 && luhn(d); };
        exp._customCheck = (v) => { const d = v.replace(/\D/g, ""); if (d.length !== 4) return false; const m = +d.slice(0, 2), y = 2000 + +d.slice(2); if (m < 1 || m > 12) return false; const now = new Date(); return y > now.getFullYear() || (y === now.getFullYear() && m >= now.getMonth() + 1); };
        cvc._customCheck = (v) => /^\d{3,4}$/.test(v);
        return;
      }
      mb.innerHTML = `<div class="notice error">Online card payments are temporarily unavailable. ${cfg.bankTransfer ? "Please choose bank transfer or call" : "Please call"} +1 800 555 0199.</div>`;
    }
    renderMethod();

    let busy = false;
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (busy) return;
      $$(".notice.error[role=alert]", f).forEach((n) => n.remove());
      if (!validate(f)) { const terms = $("#p-terms"); if (terms && !terms.checked) toast("Please accept the Booking Conditions to continue."); return; }
      busy = true; $("#pay-btn").disabled = true;
      try { await pay(); }
      catch (err) { showError(err.message); }
      finally { busy = false; const pb = $("#pay-btn"); if (pb) pb.disabled = false; overlay(false); }
    });
  }

  function overlay(on, title, text) {
    const ov = $("#processing");
    if (title) $("#proc-title").textContent = title;
    if (text) $("#proc-text").textContent = text;
    ov.classList.toggle("open", on);
  }
  function showError(msg) {
    const n = document.createElement("div"); n.className = "notice error"; n.setAttribute("role", "alert"); n.textContent = msg;
    $("#method-body").prepend(n); n.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  }

  async function pay() {
    const method = state.method === "wire" ? "wire" : "card";
    if (method === "card" && elements) { const { error } = await elements.submit(); if (error) throw new Error(error.message); }
    overlay(true, method === "wire" ? "Holding your reservation" : "Authorising your payment", "Please don't close this window.");
    // Reuse a booking already created in this checkout (e.g. after a declined card).
    let booking = state.booking;
    if (!booking || booking.plan !== totals().plan || booking.method !== method) {
      booking = await api("/api/bookings", { method: "POST", body: { spec: pending.spec, addons: [...state.addons], plan: state.plan, method, traveller: state.traveller } });
      booking.method = method; state.booking = booking;
    }
    let result;
    if (booking.payment.mode === "wire") {
      result = await api(`/api/bookings/${encodeURIComponent(booking.ref)}/confirmation`);
    } else if (booking.payment.mode === "stripe") {
      const { error } = await stripeJs.confirmPayment({ elements, clientSecret: booking.payment.clientSecret, redirect: "if_required",
        confirmParams: { return_url: `${location.origin}/checkout.html?ref=${encodeURIComponent(booking.ref)}` } });
      if (error) { state.booking = null; throw new Error(error.message); }
      $("#proc-text").textContent = "Confirming your reservation…";
      result = await api(`/api/bookings/${encodeURIComponent(booking.ref)}/sync`, { method: "POST", body: {} });
    } else {
      const d = $("#p-num").value.replace(/\D/g, "");
      $("#proc-text").textContent = "Verifying with your bank (3-D Secure)…";
      await new Promise((r) => setTimeout(r, 1400));
      result = await api(`/api/bookings/${encodeURIComponent(booking.ref)}/mock-pay`, { method: "POST",
        body: { simulate: d === "4000000000000002" ? "decline" : "success", brand: brandOf(d) || "CARD", last4: d.slice(-4) } });
    }
    store.del("pending");
    confirmPage(result);
  }

  /* ---------- Step 3: confirmation ---------- */
  function bankPanel(b) {
    const k = b.bank;
    const rows = [["Account holder", k.accountName], ["Bank", k.bankName], ["Bank address", k.bankAddress], ["Account number", k.accountNumber],
      ["Routing / sort code", k.routingNumber], ["IBAN", k.iban], ["SWIFT / BIC", k.swift], ["Currency", k.currency], ["Payment reference", b.ref]].filter(([, v]) => v);
    return `<div class="panel bank-panel" style="text-align:left">
      <h2 class="h3" style="margin-bottom:6px">Bank transfer details</h2>
      <p class="small muted" style="margin:0 0 16px">Please transfer <strong style="color:var(--gold-600)">${money(b.dueNow)}</strong> within 72 hours and quote <strong>${esc(b.ref)}</strong> as the payment reference.</p>
      <dl class="bank-rows">${rows.map(([l, v]) => `<div><dt>${esc(l)}</dt><dd><span>${esc(v)}</span><button type="button" class="copy-btn" data-copy="${esc(v)}" aria-label="Copy ${esc(l)}">Copy</button></dd></div>`).join("")}</dl>
      ${k.instructions ? `<p class="small muted" style="margin:14px 0 0">${esc(k.instructions)}</p>` : ""}
      <p class="small muted" style="margin:14px 0 0">We will never send you new bank details by email. If anyone asks you to pay a different account, call us on +1 800 555 0199 first.</p>
    </div>`;
  }

  // Shown only once the payment is approved; the server leaves whatsappGroup empty otherwise.
  function groupPanel(link) {
    return `<div class="panel group-panel" style="text-align:left">
      <div class="group-ic" aria-hidden="true">${PE.icon.wa}</div>
      <div><h2 class="h3" style="margin:0 0 6px">Join the guest group on WhatsApp</h2>
      <p class="small muted" style="margin:0 0 14px">Your payment is approved. Join our group for updates, meet-ups and on-the-day details. The link is also in your email and your account.</p>
      <a class="btn btn-sm" href="${esc(link)}" target="_blank" rel="noopener">Join the group <span class="arrow">→</span></a>
      <p class="small muted" style="margin:12px 0 0">This invite is for paying guests. Please don't share it.</p></div></div>`;
  }

  function confirmPage(b) {
    state.step = 3;
    const wire = b.status === "Awaiting payment", jet = b.status === "Awaiting confirmation";
    root.innerHTML = `
      ${stepsHTML()}
      <div class="confirm" style="padding:30px 0 20px">
        <div class="seal"><svg width="40" height="40" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M10 21l7 7 14-15"/></svg></div>
        <p class="eyebrow" style="justify-content:center">${wire ? (b.kind === "Event" ? "Tickets held" : "Reservation held") : jet ? "Charter requested · payment received" : b.kind === "Event" ? "Tickets confirmed" : "Booking confirmed"}</p>
        <h1 style="font-size:clamp(40px,5vw,66px)">Thank you, <em>${esc(b.traveller.first)}</em></h1>
        <p class="lead">${wire ? "Your reservation is held for 72 hours. The bank details below have also been sent to" : jet ? "Your charter manager is confirming the aircraft and crew now. Your itinerary has been sent to" : "Your reservation is confirmed and an itinerary has been sent to"} <strong>${esc(b.traveller.email)}</strong>.</p>
        <span class="label">Booking reference</span><br>
        <span class="ref">${esc(b.ref)}</span>
        ${b.bank ? bankPanel(b) : ""}
        ${b.whatsappGroup ? groupPanel(b.whatsappGroup) : ""}
        <div class="panel" style="text-align:left">
          <div style="display:flex;gap:24px;align-items:center;flex-wrap:wrap">
            <img src="${esc(b.image)}" alt="" style="width:140px;aspect-ratio:4/3;object-fit:cover;border-radius:4px">
            <div style="flex:1;min-width:200px"><span class="label">${esc(b.kind)}</span><h3 style="margin:6px 0">${esc(b.title)}</h3><p class="muted small" style="margin:0">${esc(b.subtitle)} · ${fmtDate(String(b.start).slice(0, 10))}${b.end && b.end !== b.start ? " – " + fmtDate(String(b.end).slice(0, 10)) : ""}</p></div>
            <div class="price" style="text-align:right"><small>${b.paid ? (b.plan === "deposit" ? "Deposit paid" : "Paid") : "Total due"}</small><span class="amt">${money(b.paid || b.total)}</span></div>
          </div>
          ${b.cardLast4 ? `<p class="small muted" style="margin:20px 0 0">Charged to ${esc(b.cardBrand)} ending ${esc(b.cardLast4)}</p>` : ""}
        </div>
        <p class="muted small">Manage this booking any time from your account. We'll email you a secure sign-in link.</p>
        <div class="hero-ctas" style="justify-content:center;margin-top:12px">
          <a class="btn btn-gold" href="account.html">View My Bookings <span class="arrow">→</span></a>
          <a class="btn btn-ghost" href="index.html">Return Home</a>
        </div>
      </div>`;
    root.querySelectorAll("[data-copy]").forEach((btn) => btn.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(btn.dataset.copy); btn.textContent = "Copied"; setTimeout(() => { btn.textContent = "Copy"; }, 1600); } catch (e) { toast("Couldn't copy. Please select the text instead."); }
    }));
    window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  step1();
});
