/* Pleasure Empire — guest account (server sessions via magic link) */
document.addEventListener("DOMContentLoaded", async function () {
  "use strict";
  const { $, $$, money, esc, fmtDate, validate, toast, openModal, closeModal, api, currentUser } = PE;
  const root = $("#account-root");
  const qs = new URLSearchParams(location.search);
  const next = qs.get("next");
  let tab = "upcoming";
  const d10 = (s) => String(s || "").slice(0, 10);
  // A confirmed booking with money still to pay (not the first payment, which checkout handles).
  const owing = (b) => b.paid > 0 && b.paid < b.total && !["Cancelled", "Awaiting payment"].includes(b.status);

  function signIn() {
    root.innerHTML = `
      <div class="split" style="align-items:stretch">
        <div class="frame" style="min-height:420px"><img src="assets/img/suite-manhattan.webp" alt="A sky suite overlooking Manhattan at dusk" style="height:100%;aspect-ratio:auto"></div>
        <div style="align-self:center" id="signin-wrap">
          <p class="eyebrow">Members</p>
          <h1 style="font-size:clamp(40px,5vw,64px)">Welcome <em>back</em></h1>
          <p class="lead">Sign in to manage your reservations, update your travel preferences and see your Empire Privileges.</p>
          ${qs.get("error") === "link" ? `<div class="notice error" role="alert">That sign-in link has expired or was already used. Request a new one below.</div>` : ""}
          <form id="signin" novalidate style="margin-top:32px">
            <div class="field"><label for="a-email">Email</label><input id="a-email" type="email" autocomplete="email" data-validate="required email"><span class="error">Please enter a valid email address.</span></div>
            <p class="small muted" style="margin:-6px 0 14px">New to Pleasure Empire? Add your name and we'll create your account.</p>
            <div class="form-row">
              <div class="field"><label for="a-first">First name</label><input id="a-first" autocomplete="given-name"></div>
              <div class="field"><label for="a-last">Last name</label><input id="a-last" autocomplete="family-name"></div>
            </div>
            <button class="btn btn-block" type="submit">Email Me a Sign-in Link <span class="arrow">→</span></button>
            <p class="small muted" style="margin-top:14px">No password needed. We'll email you a secure link that works once and expires after 20 minutes.</p>
          </form>
        </div>
      </div>`;
    $("#signin").addEventListener("submit", async function (e) {
      e.preventDefault(); if (!validate(this)) return;
      const btn = $("button[type=submit]", this); btn.disabled = true;
      try {
        const email = $("#a-email").value.trim();
        const r = await api("/api/auth/magic-link", { method: "POST", body: { email, first: $("#a-first").value.trim(), last: $("#a-last").value.trim(), next } });
        $("#signin-wrap").innerHTML = `
          <p class="eyebrow">Check your inbox</p>
          <h1 style="font-size:clamp(36px,4.6vw,56px)">A link is on its <em>way</em></h1>
          <p class="lead">We've sent a sign-in link to <strong>${esc(email)}</strong>. It expires in 20 minutes.</p>
          ${r.devLink ? `<div class="notice"><strong>Development mode:</strong> no email service is configured, so here's the link directly.<br><a class="link" style="font-size:11px;margin-top:8px" href="${esc(r.devLink)}">Open sign-in link →</a></div>` : ""}
          <button class="link" type="button" id="again" style="background:none;border:0;border-bottom:1px solid;cursor:pointer">Use a different email</button>`;
        $("#again").addEventListener("click", signIn);
      } catch (err) { toast(err.message); btn.disabled = false; }
    });
  }

  function bookingCard(b) {
    return `
      <article class="booking-item">
        <img src="${esc(b.image)}" alt="">
        <div class="bi-body">
          <span class="status ${b.status === "Cancelled" ? "cancelled" : ""}">${esc(b.status)}</span>
          <h3 style="margin:10px 0 4px;font-size:26px">${esc(b.title)}</h3>
          <p class="small muted" style="margin:0">${esc(b.kind)} · ${esc(b.subtitle)}</p>
          <p class="small" style="margin:6px 0 0">${fmtDate(d10(b.start))}${b.end && d10(b.end) !== d10(b.start) ? " – " + fmtDate(d10(b.end)) : ""} · Ref <strong style="font-weight:500">${esc(b.ref)}</strong></p>
        </div>
        <div class="bi-side">
          <div class="price"><small>Total</small><span class="amt">${money(b.total)}</span></div>
          ${owing(b) ? `<p class="small" style="margin:0 0 10px;text-align:right">Balance <strong style="font-weight:500;color:var(--gold-600)">${money(b.total - b.paid)}</strong>${b.balanceDueDate ? ` due ${fmtDate(d10(b.balanceDueDate))}` : ""}</p>` : ""}
          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end">
            ${b.canPayBalance ? `<button class="btn btn-gold btn-sm" data-pay="${esc(b.ref)}">Pay balance</button>` : ""}
            ${b.whatsappGroup ? `<a class="btn btn-ghost btn-sm" href="${esc(b.whatsappGroup)}" target="_blank" rel="noopener">WhatsApp group</a>` : ""}
            <button class="btn btn-ghost btn-sm" data-view="${esc(b.ref)}">Details</button>
            ${b.cancel.allowed ? `<button class="btn btn-ghost btn-sm" data-cancel="${esc(b.ref)}">Cancel</button>` : ""}
          </div>
        </div>
      </article>`;
  }

  async function dashboard(user) {
    root.innerHTML = `<p class="muted">Loading your bookings…</p>`;
    let all;
    try { all = await api("/api/me/bookings"); } catch (err) { if (err.status === 401) return signIn(); root.innerHTML = `<div class="notice error">${esc(err.message)}</div>`; return; }
    const todayIso = new Date().toISOString().slice(0, 10);
    const upcoming = all.filter((b) => b.status !== "Cancelled" && d10(b.end || b.start) >= todayIso).sort((a, b) => d10(a.start).localeCompare(d10(b.start)));
    const past = all.filter((b) => !upcoming.includes(b));
    const spend = all.filter((b) => b.status !== "Cancelled").reduce((s, b) => s + b.total, 0);
    const tiers = [["Emerald", 0], ["Sovereign", 50000], ["Imperial", 150000]];
    const ti = tiers.reduce((acc, t, i) => (spend >= t[1] ? i : acc), 0);
    const nextT = tiers[ti + 1];
    const pct = nextT ? Math.min(100, Math.round(((spend - tiers[ti][1]) / (nextT[1] - tiers[ti][1])) * 100)) : 100;
    const prefs = user.prefs || {};

    const tabs = [["upcoming", "Upcoming", upcoming.length], ["past", "Past & Cancelled", past.length], ["profile", "Profile", ""], ["privileges", "Privileges", ""]];
    let body = "";
    if (tab === "upcoming") body = upcoming.length ? upcoming.map(bookingCard).join("") : `<div class="empty"><h2 class="h3">No upcoming journeys</h2><p>When you book, your reservations will appear here.</p><a class="btn btn-gold" href="vacations.html">Plan a Journey <span class="arrow">→</span></a></div>`;
    if (tab === "past") body = past.length ? past.map(bookingCard).join("") : `<div class="empty">No past or cancelled bookings yet.</div>`;
    if (tab === "profile") body = `
      <form class="panel" id="profile" novalidate>
        <h2 class="h3">Personal details</h2>
        <div class="form-row">
          <div class="field"><label for="pf-first">First name</label><input id="pf-first" value="${esc(user.first)}" data-validate="required"><span class="error">Required.</span></div>
          <div class="field"><label for="pf-last">Last name</label><input id="pf-last" value="${esc(user.last)}" data-validate="required"><span class="error">Required.</span></div>
        </div>
        <div class="form-row">
          <div class="field"><label for="pf-email">Email</label><input id="pf-email" type="email" value="${esc(user.email)}" disabled></div>
          <div class="field"><label for="pf-phone">Phone</label><input id="pf-phone" type="tel" value="${esc(user.phone || "")}"></div>
        </div>
        <h2 class="h3" style="margin-top:20px">Travel preferences</h2>
        <div class="form-row">
          <div class="field"><label for="pf-seat">Seat preference</label><select id="pf-seat">${["No preference", "Window", "Aisle"].map((o) => `<option ${prefs.seat === o ? "selected" : ""}>${o}</option>`).join("")}</select></div>
          <div class="field"><label for="pf-diet">Dietary requirements</label><select id="pf-diet">${["None", "Vegetarian", "Vegan", "Gluten-free", "Halal", "Kosher"].map((o) => `<option ${prefs.diet === o ? "selected" : ""}>${o}</option>`).join("")}</select></div>
        </div>
        <label class="check"><input type="checkbox" id="pf-news" ${user.newsletter ? "checked" : ""}> Send me The Empire Letter: private offers and new journeys, once a month.</label>
        <button class="btn" type="submit">Save Changes</button>
      </form>`;
    if (tab === "privileges") body = `
      <div class="tier-card">
        <span class="label" style="color:var(--green-300)">Your tier</span>
        <div class="tier">${tiers[ti][0]}</div>
        <div class="bar"><span style="width:${pct}%"></span></div>
        <p class="small" style="color:var(--green-200);margin:0">${nextT ? `${money(nextT[1] - spend)} more to reach ${nextT[0]}` : "You've reached our highest tier."}</p>
      </div>
      <div class="grid grid-2" style="margin-top:24px">
        <div class="feature"><h3>Emerald</h3><p>Breakfast and a $100 credit at partner hotels, plus a dedicated travel designer.</p></div>
        <div class="feature"><h3>Sovereign</h3><p>Guaranteed upgrades, airport meet-and-greet and 4-hour jet call-out.</p></div>
        <div class="feature"><h3>Imperial</h3><p>A private aviation account, 2% back on every booking and invitation-only events.</p></div>
        <div class="feature"><h3>Always</h3><p>24/7 concierge and free changes up to 60 days before departure.</p></div>
      </div>`;

    root.innerHTML = `
      <div class="section-head" style="margin-bottom:48px">
        <div><p class="eyebrow">My Account</p><h1 style="font-size:clamp(40px,5vw,64px);margin:0">Good to see you, <em>${esc(user.first)}</em></h1></div>
        <div style="display:flex;gap:28px;align-items:center;flex-wrap:wrap">
          <div class="price"><small>Member tier</small>${tiers[ti][0]}</div>
          <div class="price"><small>Lifetime travel</small><span class="amt">${money(spend)}</span></div>
          <button class="btn btn-ghost btn-sm" id="signout">Sign out</button>
        </div>
      </div>
      <div class="account-layout">
        <div class="side-nav" role="tablist" aria-label="Account sections">
          ${tabs.map(([id, l, n]) => `<button role="tab" data-tab="${id}" aria-selected="${tab === id}">${l}<span>${n === "" ? "" : n}</span></button>`).join("")}
        </div>
        <div role="tabpanel">${body}</div>
      </div>`;

    $$("[data-tab]").forEach((b) => b.addEventListener("click", () => { tab = b.dataset.tab; dashboard(user); }));
    $("#signout").addEventListener("click", async () => { await api("/api/auth/logout", { method: "POST", body: {} }).catch(() => {}); location.href = "account.html"; });
    const pf = $("#profile");
    if (pf) pf.addEventListener("submit", async (e) => {
      e.preventDefault(); if (!validate(pf)) return;
      try {
        const r = await api("/api/me", { method: "PUT", body: { first: $("#pf-first").value.trim(), last: $("#pf-last").value.trim(), phone: $("#pf-phone").value.trim(),
          prefs: { seat: $("#pf-seat").value, diet: $("#pf-diet").value }, newsletter: $("#pf-news").checked } });
        Object.assign(user, r.user); toast("Your profile has been saved."); dashboard(user);
      } catch (err) { toast(err.message); }
    });
    const payBalance = (b) => {
      closeModal();
      const m = openModal(`<div class="m-body" style="grid-column:1/-1;max-width:560px">
        <p class="eyebrow">Pay balance · ${esc(b.ref)}</p><h3 style="font-size:32px">Pay ${money(b.total - b.paid)} now?</h3>
        <p class="muted">This settles your booking for ${esc(b.title)} in full. ${PE_PAY.stripe ? "You'll pay on Stripe's secure page and come straight back here." : `Demo mode: no real money moves, and the payment is recorded against ${b.cardLast4 ? `${esc(b.cardBrand)} •••• ${esc(b.cardLast4)}` : "your card"}.`} You'll get a receipt by email.</p>
        <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:24px"><button class="btn btn-gold" data-confirm>Pay ${money(b.total - b.paid)}</button><button class="btn btn-ghost" data-modal-close>Not now</button></div></div>`, { label: "Pay balance" });
      $(".modal-dialog", m).style.gridTemplateColumns = "1fr"; $(".modal-dialog", m).style.width = "min(600px,100%)";
      $("[data-confirm]", m).addEventListener("click", async (ev) => {
        ev.target.disabled = true;
        try {
          const r = await api(`/api/me/bookings/${encodeURIComponent(b.ref)}/pay-balance`, { method: "POST", body: {} });
          if (r.url) { location.href = r.url; return; }
          closeModal(); toast(`Thank you. ${b.ref} is paid in full and your receipt is on its way.`); dashboard(user);
        } catch (err) { toast(err.message); ev.target.disabled = false; }
      });
    };
    root.onclick = async (e) => {
      const pay = e.target.closest("[data-pay]");
      if (pay && !pay.closest(".modal")) return payBalance(all.find((x) => x.ref === pay.dataset.pay));
      const v = e.target.closest("[data-view]"), c = e.target.closest("[data-cancel]");
      if (v) {
        const b = all.find((x) => x.ref === v.dataset.view);
        openModal(`<div class="m-media"><img src="${esc(b.image)}" alt=""></div><div class="m-body">
          <p class="eyebrow">${esc(b.kind)} · ${esc(b.ref)}</p><h3 style="font-size:32px">${esc(b.title)}</h3><p class="muted">${esc(b.subtitle)}</p>
          <ul class="line-items" style="color:var(--ink)">${b.details.map(([k, val]) => `<li style="color:var(--ink-soft);border-color:var(--line)"><span>${esc(k)}</span><span style="color:var(--ink)">${esc(val)}</span></li>`).join("")}
          <li style="color:var(--ink-soft);border-color:var(--line)"><span>Payment</span><span style="color:var(--ink)">${b.paymentMethod === "wire" ? "Bank transfer" : "Card"}${b.cardLast4 ? " · " + esc(b.cardBrand) + " •••• " + esc(b.cardLast4) : ""}</span></li>
          <li style="color:var(--ink-soft);border-color:var(--line)"><span>Paid</span><span style="color:var(--ink)">${money(b.paid)} of ${money(b.total)}</span></li>
          ${b.refunded ? `<li style="color:var(--ink-soft);border-color:var(--line)"><span>Refunded</span><span style="color:var(--ink)">${money(b.refunded)}</span></li>` : ""}
          ${b.balanceDueDate && b.paid < b.total && b.status !== "Cancelled" ? `<li style="color:var(--ink-soft);border-color:var(--line)"><span>Balance due</span><span style="color:var(--ink)">${money(b.total - b.paid)} by ${fmtDate(d10(b.balanceDueDate))}</span></li>` : ""}</ul>
          ${b.bank ? `<div class="panel" style="padding:18px 20px;margin:18px 0"><p class="label" style="margin:0 0 8px">Bank transfer details</p>
            <p class="small" style="margin:0 0 10px">Please transfer ${money(b.transferAmount)} quoting <strong>${esc(b.ref)}</strong>.</p>
            <dl class="bank-rows">${[["Account holder", b.bank.accountName], ["Bank", b.bank.bankName], ["Bank address", b.bank.bankAddress], ["Account number", b.bank.accountNumber], ["Routing / sort code", b.bank.routingNumber], ["IBAN", b.bank.iban], ["SWIFT / BIC", b.bank.swift], ["Currency", b.bank.currency]].filter(([, x]) => x).map(([l, x]) => `<div><dt>${esc(l)}</dt><dd><span>${esc(x)}</span></dd></div>`).join("")}</dl>
            ${b.bank.instructions ? `<p class="small muted" style="margin:10px 0 0">${esc(b.bank.instructions)}</p>` : ""}</div>` : ""}
          ${b.whatsappGroup ? `<div class="panel group-panel" style="padding:18px 20px;margin:18px 0"><div class="group-ic" aria-hidden="true">${PE.icon.wa}</div>
            <div><p class="label" style="margin:0 0 6px">Guest group on WhatsApp</p><p class="small" style="margin:0 0 12px">Updates, meet-ups and on-the-day details for paying guests.</p>
            <a class="btn btn-sm" href="${esc(b.whatsappGroup)}" target="_blank" rel="noopener">Join the group <span class="arrow">→</span></a></div></div>` : ""}
          ${b.receipts.length ? `<p class="label" style="margin:22px 0 6px">Payments and receipts</p>
            <ul class="line-items" style="color:var(--ink)">${b.receipts.map((r) => `<li style="color:var(--ink-soft);border-color:var(--line)">
              <span>${fmtDate(r.date)} · ${esc(r.method)}<br><a class="link" style="font-size:11px" href="/api/me/receipts/${esc(r.no)}" target="_blank" rel="noopener">Receipt ${esc(r.no)}</a></span>
              <span style="color:var(--ink)">${money(r.kind === "refund" ? -r.amount : r.amount)}</span></li>`).join("")}</ul>` : ""}
          ${!b.cancel.allowed && b.cancel.reason && b.status !== "Cancelled" ? `<p class="small muted">${esc(b.cancel.reason)}</p>` : ""}
          ${b.canPayBalance ? `<button class="btn btn-gold btn-block" data-pay="${esc(b.ref)}" style="margin-bottom:10px">Pay balance of ${money(b.total - b.paid)}</button>` : ""}
          <a class="btn btn-block" href="contact.html">Contact my travel designer</a></div>`, { label: "Booking details" });
        const inModal = $(".modal [data-pay]");
        if (inModal) inModal.addEventListener("click", () => payBalance(b));
      }
      if (c) {
        const b = all.find((x) => x.ref === c.dataset.cancel);
        const m = openModal(`<div class="m-body" style="grid-column:1/-1;max-width:560px">
          <p class="eyebrow">Cancel reservation</p><h3 style="font-size:32px">Cancel ${esc(b.title)}?</h3>
          <p class="muted">You're within the free cancellation window. ${b.cancel.refund ? `${money(b.cancel.refund)} will be refunded to your original payment method within 5–10 business days.` : "Nothing has been charged, so there's nothing to refund."} This can't be undone.</p>
          <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:24px"><button class="btn" data-confirm>Yes, cancel booking</button><button class="btn btn-ghost" data-modal-close>Keep booking</button></div></div>`, { label: "Cancel booking" });
        $(".modal-dialog", m).style.gridTemplateColumns = "1fr"; $(".modal-dialog", m).style.width = "min(600px,100%)";
        $("[data-confirm]", m).addEventListener("click", async (ev) => {
          ev.target.disabled = true;
          try { await api(`/api/me/bookings/${encodeURIComponent(b.ref)}/cancel`, { method: "POST", body: {} }); closeModal(); toast(`Booking ${b.ref} has been cancelled.`); dashboard(user); }
          catch (err) { toast(err.message); ev.target.disabled = false; }
        });
      }
    };
  }

  const PE_PAY = await api("/api/config").then((c) => ({ stripe: Boolean(c.stripePublishableKey) })).catch(() => ({ stripe: false }));
  const user = await currentUser();
  // Back from Stripe Checkout after paying a balance: record it straight away, then tidy the address bar.
  if (user && qs.get("paid") && qs.get("session")) {
    try { const r = await api("/api/me/balance-return", { method: "POST", body: { session: qs.get("session") } }); toast(r.paid ? `Thank you. ${r.ref} is paid in full and your receipt is on its way.` : "Your payment is processing. We'll email your receipt once it clears."); }
    catch (err) { toast(err.message); }
    history.replaceState(null, "", "account.html");
  }
  user ? dashboard(user) : signIn();
});
