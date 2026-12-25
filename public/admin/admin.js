/* Pleasure Empire — admin console (single-page, hash routed). All data comes from /api/admin. */
(function () {
  "use strict";

  /* ---------- Utilities ---------- */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => { const v = Math.round(Number(n) || 0); return (v < 0 ? "−$" : "$") + Math.abs(v).toLocaleString("en-US"); };
  const d10 = (s) => String(s || "").slice(0, 10);
  const fmtDate = (s) => (s ? new Date(d10(s) + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");
  const fmtDT = (s) => (s ? new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");
  const app = $("#app");
  let me = null, staffList = [], navCounts = {};

  async function api(url, { method = "GET", body } = {}) {
    const res = await fetch(url, { method, credentials: "same-origin", headers: body !== undefined ? { "Content-Type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
    const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
    if (res.status === 401 && !url.endsWith("/login")) { me = null; renderLogin(); throw new Error("Your session has ended. Please sign in again."); }
    if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
    return data;
  }

  let toastEl, toastT;
  function toast(msg, isErr) {
    if (!toastEl) { toastEl = document.createElement("div"); toastEl.className = "toast"; toastEl.setAttribute("role", "status"); document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.style.background = isErr ? "#7a2e24" : ""; toastEl.classList.add("show");
    clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove("show"), 3800);
  }
  const fail = (err) => toast(err.message, true);

  const STATUS_CLASS = { "Confirmed": "", "Completed": "", "Awaiting confirmation": "warn", "Awaiting payment": "warn", "Pending payment": "muted-p", "Cancelled": "muted-p", "New": "warn", "In progress": "info", "Closed": "muted-p", "Live": "", "Scheduled": "info", "Ended": "muted-p", "Paused": "muted-p", "Journey hidden": "warn", "Refund": "muted-p", "On sale": "", "Sold out": "warn", "Sales closed": "muted-p", "Hidden": "muted-p" };
  const pill = (s) => `<span class="pill ${STATUS_CLASS[s] ?? ""}">${esc(s)}</span>`;
  const logo = '<svg class="brand-mark" viewBox="0 0 40 40" fill="none" aria-hidden="true"><circle cx="20" cy="20" r="19" stroke="currentColor" stroke-width="1"/><path d="M13 29V11h7.5a5.5 5.5 0 010 11H13" stroke="currentColor" stroke-width="1.3"/><path d="M20 6l1.6 3.2L25 10l-3.4.8L20 14l-1.6-3.2L15 10l3.4-.8z" fill="#c5a059"/></svg>';

  /* ---------- Login ---------- */
  function renderLogin() {
    app.innerHTML = `
      <div class="a-login">
        <div class="art"><img src="/assets/img/red-sea.webp" alt=""><a class="brand" href="/">${logo}<span class="brand-name">Pleasure Empire<small>Staff Console</small></span></a></div>
        <div class="form">
          <form id="login" novalidate>
            <p class="eyebrow">Staff only</p>
            <h1 style="font-size:44px;margin-bottom:28px">Sign in</h1>
            <div id="login-err"></div>
            <div class="field"><label for="l-email">Email</label><input id="l-email" type="email" autocomplete="username" required></div>
            <div class="field"><label for="l-pass">Password</label><input id="l-pass" type="password" autocomplete="current-password" required></div>
            <button class="btn btn-block" type="submit">Sign in <span class="arrow">→</span></button>
            <p class="small muted" style="margin-top:18px"><a class="link" style="font-size:11px" href="/">← Back to website</a></p>
          </form>
        </div>
      </div>`;
    $("#login").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("#login button"); btn.disabled = true;
      try {
        const r = await api("/api/admin/login", { method: "POST", body: { email: $("#l-email").value, password: $("#l-pass").value } });
        me = r.staff; boot();
      } catch (err) { $("#login-err").innerHTML = `<div class="notice error" role="alert">${esc(err.message)}</div>`; btn.disabled = false; }
    });
    $("#l-email").focus();
  }

  /* ---------- Shell ---------- */
  const NAV = [["dashboard", "Dashboard"], ["bookings", "Bookings"], ["payments", "Payments"], ["enquiries", "Enquiries"], ["customers", "Customers"], ["catalogue", "Catalogue"], ["promotions", "Promotions"], ["events", "Events"], ["subscribers", "Subscribers"], ["banks", "Bank accounts"], ["whatsapp", "WhatsApp"], ["sep"], ["staff", "Staff"], ["activity", "Activity log"]];
  function shell() {
    app.innerHTML = `
      <div class="a-shell">
        <aside class="a-side" id="side">
          <a class="brand" href="#/dashboard">${logo}<span class="brand-name">Pleasure Empire<small>Staff Console</small></span></a>
          <nav class="a-nav" aria-label="Admin">${NAV.map(([id, l]) => id === "sep" ? '<div class="sep"></div>' : `<a href="#/${id}" data-nav="${id}">${l}<span class="count" data-count="${id}" hidden></span></a>`).join("")}
            <div class="sep"></div><a href="/" target="_blank" rel="noopener">View website ↗</a></nav>
          <div class="a-user"><strong>${esc(me.name)}</strong>${esc(me.email)} · ${esc(me.role)}<br><button id="chpw">Change password</button><br><button id="logout">Sign out</button></div>
        </aside>
        <main class="a-main" id="view"></main>
      </div>`;
    $("#chpw").addEventListener("click", () => {
      const d = drawer("Change your password", `<form id="cpf">${fld("current", "Current password", "", 'type="password" autocomplete="current-password" required')}
        ${fld("next", "New password (min. 10 characters)", "", 'type="password" autocomplete="new-password" minlength="10" required')}
        ${fld("again", "Repeat new password", "", 'type="password" autocomplete="new-password" minlength="10" required')}
        <p class="small muted">You'll stay signed in here. Any other device signed in to your account will be signed out.</p>
        <div class="actions"><button class="btn" type="submit">Change password</button><button class="btn btn-ghost" type="button" data-close>Cancel</button></div></form>`);
      $("#cpf", d).addEventListener("submit", async (e) => {
        e.preventDefault();
        if ($("#f-next", d).value !== $("#f-again", d).value) return toast("The new passwords don't match.");
        try { await api("/api/admin/me/password", { method: "POST", body: { current: $("#f-current", d).value, next: $("#f-next", d).value } }); closeDrawer(); toast("Password changed."); }
        catch (err) { fail(err); }
      });
    });
    $("#logout").addEventListener("click", async () => { await api("/api/admin/logout", { method: "POST", body: {} }).catch(() => {}); me = null; location.hash = ""; renderLogin(); });
  }
  function setNav(id) {
    $$("[data-nav]").forEach((a) => (a.dataset.nav === id ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
    $("#side").classList.remove("open");
    Object.entries(navCounts).forEach(([k, n]) => { const c = $(`[data-count="${k}"]`); if (c) { c.hidden = !n; c.textContent = n; } });
  }
  function top(title, sub = "", actions = "") {
    return `<div class="a-top"><div><button class="icon-btn a-menu" id="menu" aria-label="Open navigation">☰</button><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ""}</div><div class="actions">${actions}</div></div>`;
  }
  function bindMenu() { const m = $("#menu"); if (m) m.addEventListener("click", () => $("#side").classList.toggle("open")); }

  async function refreshCounts() {
    try {
      const s = await api("/api/admin/stats");
      navCounts = { bookings: s.pending.confirm + s.pending.wire, enquiries: s.enquiries.new };
      setNav(currentRoute()[0]);
      return s;
    } catch (e) { return null; }
  }

  /* ---------- Router ---------- */
  const currentRoute = () => (location.hash.replace(/^#\/?/, "").split("?")[0] || "dashboard").split("/");
  async function route() {
    if (!me) return;
    const [view, id] = currentRoute();
    setNav(view);
    const v = $("#view"); v.innerHTML = `<p class="skeleton">Loading…</p>`;
    try {
      if (view === "dashboard") await viewDashboard(v);
      else if (view === "bookings" && id) await viewBooking(v, decodeURIComponent(id));
      else if (view === "bookings") await viewBookings(v);
      else if (view === "payments") await viewPayments(v);
      else if (view === "enquiries") await viewEnquiries(v);
      else if (view === "customers") await viewCustomers(v, id);
      else if (view === "catalogue") await viewCatalogue(v, id || "journeys");
      else if (view === "promotions") await viewPromotions(v);
      else if (view === "banks") await viewBanks(v);
      else if (view === "subscribers") await viewSubscribers(v);
      else if (view === "events") await viewEvents(v);
      else if (view === "whatsapp") await viewWhatsApp(v);
      else if (view === "staff") await viewStaff(v);
      else if (view === "activity") await viewActivity(v);
      else v.innerHTML = top("Not found");
    } catch (err) { v.innerHTML = top("Something went wrong") + `<div class="notice error">${esc(err.message)}</div>`; }
    bindMenu();
  }
  window.addEventListener("hashchange", route);

  /* ---------- Dashboard ---------- */
  async function viewDashboard(v) {
    const s = await refreshCounts() || await api("/api/admin/stats");
    const max = Math.max(1, ...s.series.map((x) => x.value));
    const kindMax = Math.max(1, ...s.byKind.map((x) => x.value));
    const monthName = (m) => new Date(m + "-01T12:00:00").toLocaleDateString("en-GB", { month: "short" });
    v.innerHTML = top(`Good ${new Date().getHours() < 12 ? "morning" : new Date().getHours() < 18 ? "afternoon" : "evening"}, ${esc(me.name.split(" ")[0])}`, new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
      `<a class="btn btn-ghost btn-sm" href="#/bookings">All bookings</a>`) + (s.receivingBank ? "" : `<div class="notice" style="margin-bottom:18px">Bank transfer is switched off at checkout because no receiving bank account is set. <a class="link" style="font-size:11px" href="#/banks">Add one</a></div>`) + `
      <div class="a-grid a-kpis">
        <div class="a-card kpi"><span class="label">Bookings this month</span><div class="v">${s.month.n}</div><div class="hint">${money(s.month.value)} booked value</div></div>
        <div class="a-card kpi"><span class="label">Cash collected · month</span><div class="v gold">${money(s.month.cash)}</div><div class="hint">${money(s.all.cash)} all time</div></div>
        <div class="a-card kpi"><span class="label">Balances outstanding</span><div class="v">${money(s.outstanding.amount)}</div><div class="hint">across ${s.outstanding.n} booking${s.outstanding.n === 1 ? "" : "s"}</div></div>
        <div class="a-card kpi"><span class="label">Needs attention</span><div class="v">${s.pending.confirm + s.pending.wire + s.enquiries.new}</div>
          <div class="hint"><a href="#/bookings?status=Awaiting%20confirmation">${s.pending.confirm} charter${s.pending.confirm === 1 ? "" : "s"} to confirm</a> · ${s.pending.wire} wire · <a href="#/enquiries">${s.enquiries.new} new enquir${s.enquiries.new === 1 ? "y" : "ies"}</a></div></div>
      </div>
      ${s.overdueWire.length || s.balancesDue.length ? `<div class="a-card attention" style="margin-bottom:18px"><h2>Needs attention</h2>
        ${s.overdueWire.length ? `<p class="label">Bank transfers past the 72-hour hold</p><ul class="timeline">${s.overdueWire.map((b) => `<li><a href="#/bookings/${encodeURIComponent(b.ref)}"><span class="ref-code">${esc(b.ref)}</span> · ${esc(b.traveller.first)} ${esc(b.traveller.last)} · ${money(b.amount)}</a><br><span class="muted">Booked ${fmtDT(b.created_at)}${b.reminder_wire_at ? " · reminder sent" : ""}. Check your bank, then record the transfer or cancel the booking.</span></li>`).join("")}</ul>` : ""}
        ${s.balancesDue.length ? `<p class="label" ${s.overdueWire.length ? 'style="margin-top:16px"' : ""}>Balances due in the next 14 days</p><ul class="timeline">${s.balancesDue.map((b) => `<li><a href="#/bookings/${encodeURIComponent(b.ref)}"><span class="ref-code">${esc(b.ref)}</span> · ${esc(b.traveller.first)} ${esc(b.traveller.last)} · ${money(b.amount)}</a><br><span class="muted">${b.due < isoDay(new Date()) ? `<strong style="color:#9b2c2c;font-weight:500">Overdue since ${fmtDate(b.due)}</strong>` : `Due ${fmtDate(b.due)}`} · ${b.payment_method === "wire" ? "bank transfer" : "card"}</span></li>`).join("")}</ul>` : ""}
      </div>` : ""}
      <div class="a-grid a-two" style="margin-bottom:18px">
        <div class="a-card"><h2>Booked value, last 6 months</h2>
          <div class="chart" role="img" aria-label="Booked value by month: ${s.series.map((x) => `${monthName(x.month)} ${money(x.value)}`).join(", ")}">
            ${s.series.map((x) => `<div class="bar" title="${monthName(x.month)}: ${money(x.value)}"><em>${x.value ? money(x.value / 1000) + "k" : ""}</em><span style="height:${Math.round((x.value / max) * 150)}px"></span><small>${monthName(x.month)}</small></div>`).join("")}
          </div></div>
        <div class="a-card"><h2>By service</h2>
          ${s.byKind.length ? s.byKind.map((k) => `<div class="mix-row"><span>${esc(k.kind)}</span><span class="track"><span style="width:${Math.round((k.value / kindMax) * 100)}%"></span></span><span class="num">${money(k.value)} <span class="muted small">(${k.n})</span></span></div>`).join("") : `<p class="muted">No bookings yet.</p>`}
        </div>
      </div>
      <div class="a-grid a-two">
        <div class="a-card"><h2>Recent bookings</h2>${recentTable(s.recent)}</div>
        <div class="a-card"><h2>Departing in the next 30 days</h2>
          ${s.upcoming.length ? `<ul class="timeline">${s.upcoming.map((b) => `<li><a href="#/bookings/${encodeURIComponent(b.ref)}"><strong style="font-weight:500">${fmtDate(b.start_date)}</strong> · ${esc(b.title)}</a><br><span class="muted">${esc(b.kind)} · ${b.guests} guest${b.guests > 1 ? "s" : ""} · ${esc(b.status)}</span></li>`).join("")}</ul>` : `<p class="muted">No departures in the next 30 days.</p>`}
        </div>
      </div>`;
    $$("tr[data-ref]", v).forEach((tr) => tr.addEventListener("click", () => { location.hash = `#/bookings/${encodeURIComponent(tr.dataset.ref)}`; }));
  }
  function recentTable(rows) {
    if (!rows.length) return `<p class="muted">No bookings yet. They'll appear here as guests check out.</p>`;
    return `<div style="overflow-x:auto"><table class="a-table"><thead><tr><th>Ref</th><th>Guest</th><th>Booking</th><th class="num">Total</th><th>Status</th></tr></thead><tbody>
      ${rows.map((b) => `<tr data-ref="${esc(b.ref)}"><td class="ref-code">${esc(b.ref)}</td><td>${esc(b.traveller.first)} ${esc(b.traveller.last)}</td><td>${esc(b.title)}<div class="muted">${esc(b.kind)} · ${fmtDT(b.created_at)}</div></td><td class="num">${money(b.total)}</td><td>${pill(b.status)}</td></tr>`).join("")}
    </tbody></table></div>`;
  }

  /* ---------- Bookings ---------- */
  const bState = { q: "", status: "", kind: "", page: 1 };
  async function viewBookings(v) {
    const hs = new URLSearchParams(location.hash.split("?")[1] || "");
    if (hs.get("status") !== null) { bState.status = hs.get("status"); bState.page = 1; }
    const params = new URLSearchParams({ q: bState.q, status: bState.status, kind: bState.kind, page: bState.page, limit: 25 });
    const data = await api(`/api/admin/bookings?${params}`);
    const pages = Math.max(1, Math.ceil(data.total / data.limit));
    v.innerHTML = top("Bookings", `${data.total} booking${data.total === 1 ? "" : "s"}`, `<a class="btn btn-ghost btn-sm" href="/api/admin/bookings.csv?${new URLSearchParams({ q: bState.q, status: bState.status, kind: bState.kind })}">Export CSV</a>`) + `
      <div class="filters">
        <input class="input search" id="bq" type="search" placeholder="Search ref, guest, email or trip" value="${esc(bState.q)}" aria-label="Search bookings">
        <select id="bs" aria-label="Status"><option value="">All statuses</option>${data.statuses.map((s) => `<option ${s === bState.status ? "selected" : ""}>${esc(s)}</option>`).join("")}</select>
        <select id="bk" aria-label="Service"><option value="">All services</option>${["Journey", "Hotel", "Private Jet", "Flight", "Event"].map((k) => `<option ${k === bState.kind ? "selected" : ""}>${k}</option>`).join("")}</select>
      </div>
      <div class="a-table-wrap"><table class="a-table">
        <thead><tr><th>Ref</th><th>Guest</th><th>Booking</th><th>Travel</th><th class="num">Total</th><th class="num">Paid</th><th>Status</th><th>Owner</th></tr></thead>
        <tbody>${data.rows.length ? data.rows.map((b) => `
          <tr data-ref="${esc(b.ref)}" tabindex="0">
            <td class="ref-code">${esc(b.ref)}<div class="muted">${fmtDT(b.created_at)}</div></td>
            <td>${esc(b.traveller.first)} ${esc(b.traveller.last)}<div class="muted">${esc(b.traveller.email)}</div></td>
            <td>${esc(b.title)}<div class="muted">${esc(b.kind)}</div></td>
            <td>${fmtDate(b.start_date)}</td>
            <td class="num">${money(b.total)}</td>
            <td class="num">${money(b.amount_paid - b.amount_refunded)}${b.amount_paid < b.total && b.status !== "Cancelled" ? `<div class="muted">${money(b.total - b.amount_paid)} due</div>` : ""}</td>
            <td>${pill(b.status)}</td><td class="muted">${esc(b.assignee || "—")}</td>
          </tr>`).join("") : `<tr class="empty-row"><td colspan="8">No bookings match these filters.</td></tr>`}</tbody>
      </table></div>
      <div class="pager"><span>Page ${data.page} of ${pages}</span><div>
        <button class="btn btn-ghost btn-sm" id="prev" ${data.page <= 1 ? "disabled" : ""}>Previous</button>
        <button class="btn btn-ghost btn-sm" id="next" ${data.page >= pages ? "disabled" : ""}>Next</button></div></div>`;
    let t;
    $("#bq").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { bState.q = e.target.value; bState.page = 1; reloadBookings(); }, 300); });
    $("#bs").addEventListener("change", (e) => { bState.status = e.target.value; bState.page = 1; reloadBookings(); });
    $("#bk").addEventListener("change", (e) => { bState.kind = e.target.value; bState.page = 1; reloadBookings(); });
    $("#prev").addEventListener("click", () => { bState.page--; reloadBookings(); });
    $("#next").addEventListener("click", () => { bState.page++; reloadBookings(); });
    $$("tr[data-ref]", v).forEach((tr) => {
      const go = () => { location.hash = `#/bookings/${encodeURIComponent(tr.dataset.ref)}`; };
      tr.addEventListener("click", go); tr.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    });
    if ($("#bq") && bState.q) { $("#bq").focus(); $("#bq").setSelectionRange(bState.q.length, bState.q.length); }
  }
  function reloadBookings() {
    if (location.hash.includes("?")) location.hash = "#/bookings"; else viewBookings($("#view")).then(bindMenu).catch(fail);
  }

  async function viewBooking(v, ref) {
    if (!staffList.length) staffList = await api("/api/admin/staff");
    const b = await api(`/api/admin/bookings/${encodeURIComponent(ref)}`);
    const t = b.traveller || {};
    const net = b.amount_paid - b.amount_refunded, outstanding = b.total - b.amount_paid, cancelled = b.status === "Cancelled";
    v.innerHTML = `<a class="back" href="#/bookings">← All bookings</a>` + top(`${esc(b.title)}`, `<span class="ref-code">${esc(b.ref)}</span> · ${esc(b.kind)} · booked ${fmtDT(b.created_at)}`, pill(b.status)) + `
      <div class="detail-grid">
        <div class="a-grid">
          <div class="a-card"><h2>Trip</h2>
            <dl class="kv"><dt>Product</dt><dd>${esc(b.subtitle)}</dd>
              ${(b.details || []).map(([k, val]) => `<dt>${esc(k)}</dt><dd>${esc(val)}</dd>`).join("")}
              ${b.addons.length ? `<dt>Add-ons</dt><dd>${b.addons.map(esc).join(", ")}</dd>` : ""}
              ${b.requests ? `<dt>Guest requests</dt><dd style="white-space:pre-wrap">${esc(b.requests)}</dd>` : ""}</dl></div>
          <div class="a-card"><h2>Lead traveller</h2>
            <dl class="kv"><dt>Name</dt><dd>${esc(t.first)} ${esc(t.last)}${b.customer ? ` · <a class="link" style="font-size:11px" href="#/customers/${b.customer.id}">Customer profile</a>` : ""}</dd>
              <dt>Email</dt><dd><a href="mailto:${esc(t.email)}">${esc(t.email)}</a></dd><dt>Phone</dt><dd><a href="tel:${esc(t.phone)}">${esc(t.phone)}</a></dd><dt>Country</dt><dd>${esc(t.country || "—")}</dd></dl></div>
          <div class="a-card"><h2>Payments</h2>
            ${b.payments.length ? `<div style="overflow-x:auto"><table class="a-table"><thead><tr><th>Received</th><th>Method</th><th>Reference</th><th class="num">Amount</th><th>Receipt</th></tr></thead><tbody>
              ${b.payments.map((p) => `<tr style="cursor:default"><td>${fmtDate(p.received_on || p.created_at)}<div class="muted">${esc(p.recorded_by_name ? `by ${p.recorded_by_name}` : "automatic")}</div></td>
                <td>${esc(methodLabel(p))}${p.note ? `<div class="muted">${esc(p.note)}</div>` : ""}</td>
                <td class="ref-code">${p.provider_ref ? esc(p.provider_ref.slice(0, 32)) : "—"}</td><td class="num">${money(p.kind === "refund" ? -p.amount : p.amount)}</td>
                <td><a class="link" style="font-size:11px" href="/api/admin/receipts/${esc(p.receipt_no)}" target="_blank" rel="noopener">${esc(p.receipt_no)}</a><div><button class="link-btn" data-resend="${esc(p.receipt_no)}">Email again</button></div></td></tr>`).join("")}
            </tbody></table></div>` : `<p class="muted">No payments recorded yet.</p>`}</div>
          <div class="a-card"><h2>History</h2>
            ${b.history.length ? `<ul class="timeline">${b.history.map((h) => `<li><strong style="font-weight:500">${esc(h.action.replace("_", " "))}</strong> by ${esc(h.staff || "system")} · ${fmtDT(h.created_at)}<div class="muted">${esc(Object.entries(h.detail || {}).filter(([, x]) => x !== undefined && x !== null).map(([k, x]) => `${k}: ${x}`).join(" · "))}</div></li>`).join("")}</ul>` : `<p class="muted">No staff actions yet.</p>`}</div>
        </div>
        <div class="a-grid">
          <div class="a-card"><h2>Money</h2>
            <ul class="money-rows">${(b.lines || []).map(([k, val]) => `<li><span>${esc(k)}</span><span>${val ? money(val) : "Included"}</span></li>`).join("")}
              <li class="total"><span>Total</span><span>${money(b.total)}</span></li>
              <li><span>Paid</span><span>${money(b.amount_paid)}</span></li>
              ${b.amount_refunded ? `<li><span>Refunded</span><span>−${money(b.amount_refunded)}</span></li>` : ""}
              <li><span>Outstanding</span><span>${money(cancelled ? 0 : outstanding)}${b.balance_due_date && outstanding > 0 && !cancelled ? `<span class="muted"> · due ${fmtDate(b.balance_due_date)}</span>` : ""}</span></li></ul>
            ${b.bank ? `<details style="margin-top:12px"><summary class="small" style="cursor:pointer">Bank details given to the guest</summary><dl class="kv" style="margin-top:10px;font-size:13px">${bankPairs(b.bank).map(([k, x]) => `<dt>${esc(k)}</dt><dd class="ref-code">${esc(x)}</dd>`).join("")}<dt>Reference</dt><dd class="ref-code">${esc(b.ref)}</dd></dl></details>` : ""}
            <p class="small muted" style="margin:12px 0 0">Plan: ${b.plan === "deposit" ? "20% deposit" : "paid in full"} · Method: ${esc(b.payment_method)}${b.card_last4 ? ` · ${esc(b.card_brand)} •••• ${esc(b.card_last4)}` : ""}</p>
            <div class="actions" style="margin-top:18px">
              ${!cancelled && outstanding > 0 && b.plan === "deposit" && b.amount_paid > 0 && b.payment_method !== "wire" ? `<button class="btn btn-sm" data-act="charge">Charge balance ${money(outstanding)}</button>` : ""}
              ${!cancelled && outstanding > 0 ? `<button class="btn btn-ghost btn-sm" data-act="mark">Record bank transfer</button>` : ""}
              ${net > 0 ? `<button class="btn btn-ghost btn-sm" data-act="refund">Refund…</button>` : ""}
              ${!cancelled ? `<button class="btn btn-ghost btn-sm" data-act="cancel">Cancel booking</button>` : ""}
            </div>
            <form id="act-form" hidden style="margin-top:16px"></form>
          </div>
          <div class="a-card"><h2>Manage</h2>
            <form id="manage">
              <div class="field"><label for="m-status">Status</label><select id="m-status" ${cancelled ? "disabled" : ""}>${["Pending payment", "Awaiting payment", "Awaiting confirmation", "Confirmed", "Completed"].concat(cancelled ? ["Cancelled"] : []).map((s) => `<option ${s === b.status ? "selected" : ""}>${s}</option>`).join("")}</select></div>
              <div class="field"><label for="m-assign">Travel designer</label><select id="m-assign"><option value="">Unassigned</option>${staffList.filter((s) => s.active).map((s) => `<option value="${s.id}" ${s.id === b.assigned_to ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></div>
              <div class="field"><label for="m-notes">Internal notes</label><textarea id="m-notes" style="min-height:110px" placeholder="Visible to staff only">${esc(b.internal_notes)}</textarea></div>
              <button class="btn btn-sm" type="submit">Save changes</button>
            </form>
          </div>
        </div>
      </div>`;

    $$("[data-resend]", v).forEach((btn) => btn.addEventListener("click", async () => {
      btn.disabled = true;
      try { const r = await api(`/api/admin/receipts/${encodeURIComponent(btn.dataset.resend)}/email`, { method: "POST", body: {} }); toast(`Receipt ${btn.dataset.resend} sent to ${r.to}.`); }
      catch (err) { fail(err); } finally { btn.disabled = false; }
    }));
    $("#manage").addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = { assigned_to: $("#m-assign").value || null, internal_notes: $("#m-notes").value };
      if (!cancelled && $("#m-status").value !== b.status) body.status = $("#m-status").value;
      try { await api(`/api/admin/bookings/${encodeURIComponent(ref)}`, { method: "PATCH", body }); toast("Booking updated."); viewBooking(v, ref).then(bindMenu); refreshCounts(); } catch (err) { fail(err); }
    });
    const af = $("#act-form");
    const post = async (path, body, msg) => {
      try { await api(`/api/admin/bookings/${encodeURIComponent(ref)}/${path}`, { method: "POST", body }); toast(msg); viewBooking(v, ref).then(bindMenu); refreshCounts(); } catch (err) { fail(err); }
    };
    $$("[data-act]", v).forEach((btn) => btn.addEventListener("click", () => {
      const act = btn.dataset.act;
      if (act === "charge") {
        if (confirm(`Charge the remaining ${money(outstanding)} to the guest's saved payment method?`)) post("charge-balance", {}, "Balance collected.");
      } else if (act === "mark") {
        af.hidden = false;
        const today = new Date().toISOString().slice(0, 10);
        af.innerHTML = `<p class="small muted" style="margin:0 0 12px">Record it once the money shows on the bank statement. Copy the details from the statement.</p>
          <div class="form-row"><div class="field"><label for="a-amt">Amount received (USD)</label><input id="a-amt" type="number" min="1" max="${outstanding}" value="${outstanding}" required></div>
          <div class="field"><label for="a-date">Date received</label><input id="a-date" type="date" max="${today}" min="${d10(b.created_at)}" value="${today}" required></div></div>
          <div class="field"><label for="a-ref">Bank reference</label><input id="a-ref" maxlength="60" autocomplete="off" required placeholder="Transaction ID on the statement"></div>
          <div class="field"><label for="a-note">Note (optional)</label><input id="a-note" maxlength="300" placeholder="e.g. Paid by the guest's company, bank fee deducted"></div>
          <div class="actions"><button class="btn btn-sm" type="submit">Record payment</button><button class="btn btn-ghost btn-sm" type="button" data-x>Cancel</button></div>`;
        af.onsubmit = (e) => {
          e.preventDefault();
          if ($("#a-ref").value.trim().length < 3) { toast("Enter the bank reference from the statement.", true); $("#a-ref").focus(); return; }
          post("mark-paid", { amount: +$("#a-amt").value, received_on: $("#a-date").value, reference: $("#a-ref").value.trim(), note: $("#a-note").value.trim() }, "Payment recorded.");
        };
      } else if (act === "refund") {
        af.hidden = false;
        af.innerHTML = `<div class="field"><label for="a-amt">Refund amount (USD), up to ${money(net)}</label><input id="a-amt" type="number" min="1" max="${net}" value="${net}"></div>
          <div class="field"><label for="a-note">Reason</label><input id="a-note" placeholder="e.g. Goodwill gesture, room downgrade"></div>
          <div class="actions"><button class="btn btn-sm" type="submit">Issue refund</button><button class="btn btn-ghost btn-sm" type="button" data-x>Cancel</button></div>`;
        af.onsubmit = (e) => { e.preventDefault(); if (confirm(`Refund ${money($("#a-amt").value)} to the guest? This can't be undone.`)) post("refund", { amount: +$("#a-amt").value, note: $("#a-note").value }, "Refund issued."); };
      } else if (act === "cancel") {
        af.hidden = false;
        af.innerHTML = `<p class="small">Cancel <strong>${esc(b.ref)}</strong>? The guest will see it as cancelled in their account.</p>
          ${net > 0 ? `<label class="check"><input type="checkbox" id="a-refund" checked> Refund ${money(net)} to the original payment method</label>` : ""}
          <div class="actions"><button class="btn btn-sm" type="submit">Cancel booking</button><button class="btn btn-ghost btn-sm" type="button" data-x>Keep booking</button></div>`;
        af.onsubmit = (e) => { e.preventDefault(); post("cancel", { refund: Boolean($("#a-refund") && $("#a-refund").checked) }, "Booking cancelled."); };
      }
      const x = $("[data-x]", af); if (x) x.addEventListener("click", () => { af.hidden = true; af.innerHTML = ""; });
      const first = $("input", af); if (first) first.focus();
    }));
  }

  /* ---------- Payments ledger ---------- */
  const methodLabel = (p) => p.method || (p.kind === "refund" ? "Refund" : p.provider === "wire" ? "Bank transfer" : p.provider === "mock" ? "Card (demo)" : p.provider === "stripe" ? "Card" : p.provider);
  const isoDay = (d) => d.toISOString().slice(0, 10);
  const pState = { from: isoDay(new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth(), 1))), to: isoDay(new Date()), method: "", q: "" };

  async function viewPayments(v) {
    const qs = new URLSearchParams(pState);
    const data = await api(`/api/admin/payments?${qs}`);
    const t = data.totals;
    const preset = (label, from, to) => `<button class="btn btn-ghost btn-sm" type="button" data-from="${from}" data-to="${to}">${label}</button>`;
    const now = new Date(), y = now.getFullYear(), m = now.getMonth();
    v.innerHTML = top("Payments", "Every payment received and refunded, by the date the money arrived.", `<a class="btn btn-ghost btn-sm" href="/api/admin/payments.csv?${qs}">Export CSV</a>`) + `
      <div class="a-grid a-kpis">
        <div class="a-card kpi"><span class="label">Received</span><div class="v gold">${money(t.received)}</div><div class="hint">${money(t.card)} card · ${money(t.wire)} bank transfer</div></div>
        <div class="a-card kpi"><span class="label">Refunded</span><div class="v">${money(t.refunded)}</div></div>
        <div class="a-card kpi"><span class="label">Net</span><div class="v">${money(t.net)}</div></div>
        <div class="a-card kpi"><span class="label">Payments</span><div class="v">${t.n}</div><div class="hint">in this period</div></div>
      </div>
      <div class="filters">
        <label class="small muted" for="pf-from">From</label><input class="input" id="pf-from" type="date" value="${esc(pState.from)}">
        <label class="small muted" for="pf-to">To</label><input class="input" id="pf-to" type="date" value="${esc(pState.to)}">
        <select id="pf-method" aria-label="Method"><option value="">All methods</option>${[["card", "Card"], ["wire", "Bank transfer"], ["refund", "Refunds"]].map(([k, l]) => `<option value="${k}" ${k === pState.method ? "selected" : ""}>${l}</option>`).join("")}</select>
        <input class="input search" id="pf-q" type="search" placeholder="Search ref, guest, email or bank reference" value="${esc(pState.q)}" aria-label="Search payments">
      </div>
      <div class="filters">
        ${preset("This month", isoDay(new Date(Date.UTC(y, m, 1))), isoDay(now))}
        ${preset("Last month", isoDay(new Date(Date.UTC(y, m - 1, 1))), isoDay(new Date(Date.UTC(y, m, 0))))}
        ${preset("Last 30 days", isoDay(new Date(now - 29 * 864e5)), isoDay(now))}
        ${preset("This year", isoDay(new Date(Date.UTC(y, 0, 1))), isoDay(now))}
        ${preset("All time", "", "")}
      </div>
      <div class="a-table-wrap"><table class="a-table">
        <thead><tr><th>Received</th><th>Booking</th><th>Guest</th><th>Method</th><th>Reference</th><th class="num">Amount</th></tr></thead>
        <tbody>${data.rows.length ? data.rows.map((p) => `
          <tr data-ref="${esc(p.ref)}" tabindex="0">
            <td>${fmtDate(p.received_on)}<div class="muted">${esc(p.recorded_by_name ? `by ${p.recorded_by_name}` : "automatic")}</div></td>
            <td class="ref-code">${esc(p.ref)}<div class="muted" style="font-family:inherit">${esc(p.title)}</div></td>
            <td>${esc(p.traveller.first)} ${esc(p.traveller.last)}<div class="muted">${esc(p.traveller.email)}</div></td>
            <td>${p.kind === "refund" ? pill("Refund") : esc(p.method)}${p.kind !== "refund" && p.provider !== "wire" && p.card_last4 ? `<div class="muted">${esc(p.card_brand || "")} •••• ${esc(p.card_last4)}</div>` : ""}${p.note ? `<div class="muted">${esc(p.note)}</div>` : ""}</td>
            <td class="ref-code">${p.provider_ref ? esc(p.provider_ref.slice(0, 32)) : "—"}</td>
            <td class="num">${money(p.kind === "refund" ? -p.amount : p.amount)}<div class="muted ref-code">${esc(p.receipt_no)}</div></td>
          </tr>`).join("") : `<tr class="empty-row"><td colspan="6">No payments match these filters.</td></tr>`}</tbody>
      </table></div>
      ${data.limited ? `<p class="small muted" style="margin-top:12px">Showing the latest 500. Narrow the dates, or export the CSV for everything.</p>` : ""}`;
    const reload = () => viewPayments(v).then(bindMenu);
    $("#pf-from").addEventListener("change", (e) => { pState.from = e.target.value; reload(); });
    $("#pf-to").addEventListener("change", (e) => { pState.to = e.target.value; reload(); });
    $("#pf-method").addEventListener("change", (e) => { pState.method = e.target.value; reload(); });
    let tm; $("#pf-q").addEventListener("input", (e) => { clearTimeout(tm); tm = setTimeout(() => { pState.q = e.target.value; reload().then(() => { const q = $("#pf-q"); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }); }, 300); });
    $$("[data-from]", v).forEach((b) => b.addEventListener("click", () => { pState.from = b.dataset.from; pState.to = b.dataset.to; reload(); }));
    $$("tr[data-ref]", v).forEach((tr) => {
      const go = () => { location.hash = `#/bookings/${encodeURIComponent(tr.dataset.ref)}`; };
      tr.addEventListener("click", go); tr.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    });
  }

  /* ---------- Enquiries ---------- */
  async function viewEnquiries(v) {
    if (!staffList.length) staffList = await api("/api/admin/staff");
    const rows = await api("/api/admin/enquiries");
    v.innerHTML = top("Enquiries", `${rows.filter((r) => r.status === "New").length} new · ${rows.length} total`) + `
      <div class="a-table-wrap"><table class="a-table">
        <thead><tr><th>Received</th><th>From</th><th>Interested in</th><th>Message</th><th>Status</th><th>Owner</th></tr></thead>
        <tbody>${rows.length ? rows.map((e) => `
          <tr data-id="${e.id}" style="cursor:default">
            <td class="muted">${fmtDT(e.created_at)}</td>
            <td>${esc(e.name)}<div class="muted"><a href="mailto:${esc(e.email)}">${esc(e.email)}</a>${e.phone ? ` · ${esc(e.phone)}` : ""}</div></td>
            <td>${esc(e.topic)}<div class="muted">${esc(e.dates)}${e.dates && e.budget ? " · " : ""}${esc(e.budget)}</div></td>
            <td style="max-width:360px;white-space:pre-wrap">${esc(e.message)}</td>
            <td><select data-f="status" aria-label="Status">${["New", "In progress", "Closed"].map((s) => `<option ${s === e.status ? "selected" : ""}>${s}</option>`).join("")}</select></td>
            <td><select data-f="assigned_to" aria-label="Owner"><option value="">—</option>${staffList.filter((s) => s.active).map((s) => `<option value="${s.id}" ${s.id === e.assigned_to ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></td>
          </tr>`).join("") : `<tr class="empty-row"><td colspan="6">No enquiries yet. Messages from the contact form appear here.</td></tr>`}</tbody>
      </table></div>`;
    $$("select[data-f]", v).forEach((sel) => sel.addEventListener("change", async () => {
      const id = sel.closest("tr").dataset.id;
      try { await api(`/api/admin/enquiries/${id}`, { method: "PATCH", body: { [sel.dataset.f]: sel.value || null } }); toast("Enquiry updated."); refreshCounts(); } catch (err) { fail(err); }
    }));
  }

  /* ---------- Customers ---------- */
  let cq = "";
  async function viewCustomers(v, id) {
    const rows = await api(`/api/admin/customers?q=${encodeURIComponent(cq)}`);
    v.innerHTML = top("Customers", `${rows.length} shown`) + `
      <div class="filters"><input class="input search" id="cq" type="search" placeholder="Search name or email" value="${esc(cq)}" aria-label="Search customers"></div>
      <div class="a-table-wrap"><table class="a-table">
        <thead><tr><th>Customer</th><th>Country</th><th class="num">Bookings</th><th class="num">Lifetime value</th><th>Last booking</th><th>Joined</th></tr></thead>
        <tbody>${rows.length ? rows.map((c) => `<tr data-id="${c.id}" tabindex="0"><td>${esc(c.first_name)} ${esc(c.last_name)}<div class="muted">${esc(c.email)}</div></td><td>${esc(c.country || "—")}</td>
          <td class="num">${c.bookings}</td><td class="num">${money(c.lifetime)}</td><td class="muted">${c.last_booking ? fmtDate(c.last_booking) : "—"}</td><td class="muted">${fmtDate(c.created_at)}</td></tr>`).join("") : `<tr class="empty-row"><td colspan="6">No customers found.</td></tr>`}</tbody>
      </table></div>`;
    let t;
    $("#cq").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { cq = e.target.value; viewCustomers(v).then(() => { const i = $("#cq"); i.focus(); i.setSelectionRange(cq.length, cq.length); }).catch(fail); }, 300); });
    $$("tr[data-id]", v).forEach((tr) => tr.addEventListener("click", () => { location.hash = `#/customers/${tr.dataset.id}`; }));
    if (id) openCustomer(id);
  }
  async function openCustomer(id) {
    const c = await api(`/api/admin/customers/${encodeURIComponent(id)}`);
    drawer(`${esc(c.first_name)} ${esc(c.last_name)}`, `
      <dl class="kv"><dt>Email</dt><dd><a href="mailto:${esc(c.email)}">${esc(c.email)}</a></dd><dt>Phone</dt><dd>${esc(c.phone || "—")}</dd>
        <dt>Country</dt><dd>${esc(c.country || "—")}</dd><dt>Preferences</dt><dd>${esc(Object.entries(c.prefs || {}).filter(([, x]) => x).map(([k, x]) => `${k}: ${x}`).join(" · ") || "—")}</dd>
        <dt>Newsletter</dt><dd>${c.newsletter ? "Subscribed" : "No"}</dd><dt>Customer since</dt><dd>${fmtDate(c.created_at)}</dd></dl>
      <h3 style="margin-top:28px">Bookings</h3>
      ${c.bookings.length ? `<table class="a-table"><tbody>${c.bookings.map((b) => `<tr data-ref="${esc(b.ref)}"><td class="ref-code">${esc(b.ref)}</td><td>${esc(b.title)}<div class="muted">${esc(b.kind)} · ${fmtDate(b.start_date)}</div></td><td class="num">${money(b.total)}</td><td>${pill(b.status)}</td></tr>`).join("")}</tbody></table>` : `<p class="muted">No bookings.</p>`}`,
      () => { if (location.hash.startsWith("#/customers/")) history.replaceState(null, "", "#/customers"); });
    $$("#drawer tr[data-ref]").forEach((tr) => tr.addEventListener("click", () => { closeDrawer(); location.hash = `#/bookings/${encodeURIComponent(tr.dataset.ref)}`; }));
  }

  /* ---------- Drawer ---------- */
  let drawerOnClose = null;
  function drawer(title, html, onClose) {
    closeDrawer();
    const d = document.createElement("div"); d.className = "drawer open"; d.id = "drawer"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true"); d.setAttribute("aria-label", title.replace(/<[^>]+>/g, ""));
    d.innerHTML = `<div class="bk"></div><div class="panel-d"><div class="d-head"><h2 style="margin:0">${title}</h2><button class="icon-btn" data-close aria-label="Close">✕</button></div>${html}</div>`;
    document.body.appendChild(d); drawerOnClose = onClose || null;
    d.addEventListener("click", (e) => { if (e.target.classList.contains("bk") || e.target.closest("[data-close]")) closeDrawer(); });
    const f = $("input, select, textarea, button:not([data-close])", d); (f || $("[data-close]", d)).focus();
    return d;
  }
  function closeDrawer() { const d = $("#drawer"); if (d) { d.remove(); if (drawerOnClose) drawerOnClose(); drawerOnClose = null; } }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDrawer(); });

  /* ---------- Catalogue ---------- */
  let images = [];
  async function viewCatalogue(v, tab) {
    const [cat, imgs] = await Promise.all([api("/api/admin/catalog"), api("/api/admin/images")]);
    images = imgs;
    const tabs = [["journeys", "Journeys", cat.tours.length], ["hotels", "Hotels", cat.hotels.length], ["aircraft", "Aircraft", cat.jets.length]];
    const addBtn = tab === "journeys" ? `<button class="btn btn-sm" id="add">Add journey</button>` : tab === "hotels" ? `<button class="btn btn-sm" id="add">Add hotel</button>` : "";
    let table = "";
    if (tab === "journeys") table = `<thead><tr><th></th><th>Journey</th><th>Region · Style</th><th class="num">Nights</th><th class="num">From (pp)</th><th>Status</th></tr></thead><tbody>
      ${cat.tours.map((t) => `<tr data-id="${esc(t.id)}"><td style="width:72px"><img src="/${esc(t.image)}" alt="" style="width:64px;height:48px;object-fit:cover;border-radius:2px"></td><td>${esc(t.title)}<div class="muted">${esc(t.place)}</div></td><td>${esc(t.region)} · ${esc(t.type)}</td><td class="num">${t.nights}</td><td class="num">${money(t.price)}</td><td>${t.active ? pill("Live") : '<span class="pill muted-p">Hidden</span>'}</td></tr>`).join("")}</tbody>`;
    if (tab === "hotels") table = `<thead><tr><th></th><th>Hotel</th><th>Setting</th><th class="num">Rooms</th><th class="num">From / night</th><th>Status</th></tr></thead><tbody>
      ${cat.hotels.map((h) => `<tr data-id="${esc(h.id)}"><td style="width:72px"><img src="/${esc(h.image)}" alt="" style="width:64px;height:48px;object-fit:cover;border-radius:2px"></td><td>${esc(h.name)}<div class="muted">${esc(h.place)}</div></td><td>${esc(h.tag)}</td><td class="num">${h.rooms.length}</td><td class="num">${money(Math.min(...h.rooms.map((r) => r.price)))}</td><td>${h.active ? pill("Live") : '<span class="pill muted-p">Hidden</span>'}</td></tr>`).join("")}</tbody>`;
    if (tab === "aircraft") table = `<thead><tr><th></th><th>Category</th><th class="num">Seats</th><th class="num">Range</th><th class="num">Speed</th><th class="num">Hourly rate</th><th>Status</th></tr></thead><tbody>
      ${cat.jets.map((j) => `<tr data-id="${esc(j.id)}"><td style="width:72px"><img src="/${esc(j.image)}" alt="" style="width:64px;height:48px;object-fit:cover;border-radius:2px"></td><td>${esc(j.name)}<div class="muted">${esc(j.model)}</div></td><td class="num">${j.seats}</td><td class="num">${j.range.toLocaleString()} nm</td><td class="num">${j.speed} kts</td><td class="num">${money(j.rate)}</td><td>${j.active ? pill("Live") : '<span class="pill muted-p">Hidden</span>'}</td></tr>`).join("")}</tbody>`;
    v.innerHTML = top("Catalogue", "Changes go live on the website immediately. Existing bookings keep the price they were booked at.", addBtn) + `
      <div class="segmented" style="margin-bottom:16px">${tabs.map(([id, l, n]) => `<button type="button" aria-pressed="${id === tab}" data-tab="${id}">${l} (${n})</button>`).join("")}</div>
      <div class="a-table-wrap"><table class="a-table">${table}</table></div>`;
    $$("[data-tab]", v).forEach((b) => b.addEventListener("click", () => { location.hash = `#/catalogue/${b.dataset.tab}`; }));
    $$("tr[data-id]", v).forEach((tr) => tr.addEventListener("click", () => {
      const id = tr.dataset.id;
      if (tab === "journeys") editTour(cat.tours.find((t) => t.id === id), cat);
      if (tab === "hotels") editHotel(cat.hotels.find((h) => h.id === id));
      if (tab === "aircraft") editAircraft(cat.jets.find((j) => j.id === id));
    }));
    const add = $("#add"); if (add) add.addEventListener("click", () => (tab === "journeys" ? editTour(null, cat) : editHotel(null)));
  }

  function imagePicker(current) {
    return `<div class="field"><span class="label">Image</span>
      <div class="img-pick" role="group" aria-label="Choose image">${images.map((p) => `<button type="button" data-img="${esc(p)}" aria-pressed="${p === current}" title="${esc(p.split("/").pop())}"><img src="/${esc(p)}" alt="" loading="lazy"></button>`).join("")}</div>
      <label class="small muted" style="margin-top:8px;cursor:pointer">or <span class="link" style="font-size:11px">upload a new image</span><input type="file" accept="image/jpeg,image/png,image/webp,image/avif" data-upload hidden></label>
      <input type="hidden" name="image" value="${esc(current || "")}"></div>`;
  }
  function bindPicker(root) {
    const hidden = $("input[name=image]", root);
    const pick = (p) => { hidden.value = p; $$("[data-img]", root).forEach((b) => b.setAttribute("aria-pressed", b.dataset.img === p)); };
    $(".img-pick", root).addEventListener("click", (e) => { const b = e.target.closest("[data-img]"); if (b) pick(b.dataset.img); });
    $("[data-upload]", root).addEventListener("change", (e) => {
      const file = e.target.files[0]; if (!file) return;
      if (file.size > 6 * 1024 * 1024) return toast("Images must be under 6 MB.", true);
      const r = new FileReader();
      r.onload = async () => {
        try {
          const { path } = await api("/api/admin/images", { method: "POST", body: { data: r.result } });
          images.unshift(path);
          $(".img-pick", root).insertAdjacentHTML("afterbegin", `<button type="button" data-img="${esc(path)}" aria-pressed="false"><img src="/${esc(path)}" alt=""></button>`);
          pick(path); toast("Image uploaded.");
        } catch (err) { fail(err); }
      };
      r.readAsDataURL(file);
    });
  }
  const fld = (name, label, value, attrs = "") => `<div class="field"><label for="f-${name}">${label}</label><input id="f-${name}" name="${name}" value="${esc(value ?? "")}" ${attrs}></div>`;
  const area = (name, label, value, hint = "") => `<div class="field"><label for="f-${name}">${label}${hint ? ` <span style="text-transform:none;letter-spacing:0">${hint}</span>` : ""}</label><textarea id="f-${name}" name="${name}" style="min-height:96px">${esc(value ?? "")}</textarea></div>`;
  const activeBox = (on) => `<label class="check"><input type="checkbox" name="active" ${on !== false ? "checked" : ""}> Live on the website</label>`;
  const formData = (f) => Object.fromEntries(new FormData(f).entries());

  function editTour(t, cat) {
    const isNew = !t; t = t || { nights: 7, price: 5000, region: "Asia", type: "Island", highlights: [], itinerary: [], includes: [], active: true, image: images[0] };
    const d = drawer(isNew ? "New journey" : esc(t.title), `
      <form id="ef" novalidate>
        ${fld("title", "Title", t.title, "required")}
        <div class="form-row">${fld("place", "Place", t.place, "required")}${fld("tag", "Badge (optional)", t.tag, 'placeholder="e.g. New for 2027"')}</div>
        <div class="form-row">
          <div class="field"><label for="f-region">Region</label><input id="f-region" name="region" list="regions" value="${esc(t.region)}" required><datalist id="regions">${[...new Set(cat.tours.map((x) => x.region))].map((r) => `<option>${esc(r)}</option>`).join("")}</datalist></div>
          <div class="field"><label for="f-type">Style</label><input id="f-type" name="type" list="types" value="${esc(t.type)}" required><datalist id="types">${[...new Set(cat.tours.map((x) => x.type))].map((r) => `<option>${esc(r)}</option>`).join("")}</datalist></div>
        </div>
        <div class="form-row">${fld("nights", "Nights", t.nights, 'type="number" min="1" required')}${fld("price", "Price per person (USD)", t.price, 'type="number" min="1" required')}</div>
        ${area("summary", "Summary", t.summary)}
        ${area("highlights", "Highlights", t.highlights.join("\n"), "(one per line)")}
        ${area("itinerary", "Itinerary", t.itinerary.join("\n"), "(one day per line)")}
        ${area("includes", "What's included", t.includes.join("\n"), "(one per line)")}
        ${imagePicker(t.image)}
        ${fld("sort", "Display order", t.sort ?? 0, 'type="number"')}
        ${activeBox(t.active)}
        <div class="actions"><button class="btn" type="submit">${isNew ? "Create journey" : "Save changes"}</button><button class="btn btn-ghost" type="button" data-close>Cancel</button></div>
      </form>`);
    bindPicker(d);
    $("#ef", d).addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      const body = { ...f, nights: +f.nights, price: +f.price, sort: +f.sort, active: $("[name=active]", d).checked, highlights: f.highlights.split("\n"), itinerary: f.itinerary.split("\n"), includes: f.includes.split("\n") };
      try { await api(isNew ? "/api/admin/tours" : `/api/admin/tours/${encodeURIComponent(t.id)}`, { method: isNew ? "POST" : "PUT", body }); toast(isNew ? "Journey created." : "Journey saved."); closeDrawer(); route(); }
      catch (err) { fail(err); }
    });
  }

  function editHotel(h) {
    const isNew = !h; h = h || { rating: 5, amenities: [], rooms: [{ name: "", price: "" }], active: true, image: images[0] };
    const roomRow = (r) => `<div class="room-row"><input class="input" name="room-name" placeholder="Room name" value="${esc(r.name)}" data-id="${r.id || ""}" aria-label="Room name" style="padding:10px 12px;border:1px solid var(--line)"><input class="input" name="room-price" type="number" min="1" placeholder="Per night" value="${esc(r.price)}" aria-label="Price per night" style="padding:10px 12px;border:1px solid var(--line)"><button type="button" class="icon-btn" data-rm aria-label="Remove room">✕</button></div>`;
    const d = drawer(isNew ? "New hotel" : esc(h.name), `
      <form id="ef" novalidate>
        ${fld("name", "Name", h.name, "required")}
        <div class="form-row">${fld("place", "Location", h.place, "required")}${fld("tag", "Setting", h.tag, 'placeholder="e.g. Beach, City"')}</div>
        <div class="form-row">${fld("rating", "Stars", h.rating, 'type="number" min="1" max="5"')}${fld("sort", "Display order", h.sort ?? 0, 'type="number"')}</div>
        ${area("summary", "Summary", h.summary)}
        ${area("amenities", "Amenities", h.amenities.join("\n"), "(one per line)")}
        <div class="field"><span class="label">Rooms &amp; nightly rates (USD)</span><div id="rooms">${h.rooms.map(roomRow).join("")}</div>
          <button type="button" class="btn btn-ghost btn-sm" id="add-room" style="align-self:flex-start">Add room</button></div>
        ${imagePicker(h.image)}
        ${activeBox(h.active)}
        <div class="actions"><button class="btn" type="submit">${isNew ? "Create hotel" : "Save changes"}</button><button class="btn btn-ghost" type="button" data-close>Cancel</button></div>
      </form>`);
    bindPicker(d);
    $("#add-room", d).addEventListener("click", () => $("#rooms", d).insertAdjacentHTML("beforeend", roomRow({ name: "", price: "" })));
    $("#rooms", d).addEventListener("click", (e) => { const b = e.target.closest("[data-rm]"); if (b && $$(".room-row", d).length > 1) b.parentElement.remove(); });
    $("#ef", d).addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      const rooms = $$(".room-row", d).map((row) => ({ id: $("[name=room-name]", row).dataset.id || null, name: $("[name=room-name]", row).value, price: +$("[name=room-price]", row).value }));
      const body = { name: f.name, place: f.place, tag: f.tag, rating: +f.rating, sort: +f.sort, summary: f.summary, amenities: f.amenities.split("\n"), image: f.image, active: $("[name=active]", d).checked, rooms };
      try { await api(isNew ? "/api/admin/hotels" : `/api/admin/hotels/${encodeURIComponent(h.id)}`, { method: isNew ? "POST" : "PUT", body }); toast(isNew ? "Hotel created." : "Hotel saved."); closeDrawer(); route(); }
      catch (err) { fail(err); }
    });
  }

  function editAircraft(j) {
    const d = drawer(esc(j.name), `
      <form id="ef" novalidate>
        <div class="form-row">${fld("name", "Category", j.name, "required")}${fld("model", "Typical model", j.model)}</div>
        <div class="form-row">${fld("seats", "Seats", j.seats, 'type="number" min="1"')}${fld("rate", "Hourly rate (USD)", j.rate, 'type="number" min="100"')}</div>
        <div class="form-row">${fld("range", "Range (nm)", j.range, 'type="number" min="100"')}${fld("speed", "Cruise speed (kts)", j.speed, 'type="number" min="100"')}</div>
        ${area("summary", "Summary", j.summary)}
        ${imagePicker(j.image)}
        ${activeBox(j.active)}
        <p class="small muted">The hourly rate, speed and range drive the instant charter estimate on the website.</p>
        <div class="actions"><button class="btn" type="submit">Save changes</button><button class="btn btn-ghost" type="button" data-close>Cancel</button></div>
      </form>`);
    bindPicker(d);
    $("#ef", d).addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = formData(e.target);
      try { await api(`/api/admin/aircraft/${encodeURIComponent(j.id)}`, { method: "PUT", body: { ...f, seats: +f.seats, rate: +f.rate, range: +f.range, speed: +f.speed, active: $("[name=active]", d).checked } }); toast("Aircraft saved."); closeDrawer(); route(); }
      catch (err) { fail(err); }
    });
  }

  /* ---------- Promotions ---------- */
  async function viewPromotions(v) {
    const [rows, cat] = await Promise.all([api("/api/admin/promotions"), api("/api/admin/catalog")]);
    const admin = me.role === "admin";
    const featured = cat.promotion ? cat.promotion.id : null;
    v.innerHTML = top("Promotions", "A promotion takes a percentage off one journey between two dates. The live promotion ending soonest is featured on the homepage, straight after the hero.",
      admin ? `<button class="btn btn-sm" id="add">New promotion</button>` : "") + `
      ${featured ? "" : `<div class="notice" style="margin-bottom:18px">No promotion is running, so the homepage offer section is hidden.</div>`}
      ${admin ? "" : `<p class="small muted">Only admins can create or change promotions.</p>`}
      <div class="a-table-wrap"><table class="a-table">
        <thead><tr><th>Promotion</th><th>Journey</th><th class="num">Discount</th><th class="num">Price per person</th><th>Departure</th><th>On sale</th><th>Status</th></tr></thead>
        <tbody>${rows.length ? rows.map((p) => `<tr data-id="${p.id}" style="${admin ? "" : "cursor:default"}">
          <td>${esc(p.headline)}${p.id === featured ? `<div class="muted">Featured on the homepage</div>` : ""}</td>
          <td>${esc(p.tour_title)}</td>
          <td class="num">${p.discount_pct}%</td>
          <td class="num"><span class="muted" style="text-decoration:line-through">${money(p.tour_price)}</span> ${money(Math.round(p.tour_price * (100 - p.discount_pct) / 100))}</td>
          <td>${p.departure_on ? fmtDate(p.departure_on) : `<span class="muted">Any date</span>`}</td>
          <td class="muted">${fmtDate(p.starts_on)} – ${fmtDate(p.ends_on)}</td>
          <td>${pill(p.state)}</td></tr>`).join("") : `<tr class="empty-row"><td colspan="7">No promotions yet.${admin ? " Create one to feature a journey on the homepage." : ""}</td></tr>`}</tbody>
      </table></div>
      <p class="small muted" style="margin-top:14px">Dates are whole days in UTC. Guests who book while a promotion is live keep the discounted price, even after it ends.</p>`;
    if (!admin) return;
    $$("tr[data-id]", v).forEach((tr) => tr.addEventListener("click", () => editPromotion(rows.find((p) => String(p.id) === tr.dataset.id), cat.tours, v)));
    $("#add").addEventListener("click", () => editPromotion(null, cat.tours, v));
  }

  function editPromotion(p, tours, v) {
    const isNew = !p;
    const today = new Date().toISOString().slice(0, 10);
    const in14 = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
    const in35 = new Date(Date.now() + 35 * 864e5).toISOString().slice(0, 10);
    p = p || { tour_id: (tours.find((t) => t.active) || tours[0] || {}).id, discount_pct: 15, starts_on: today, ends_on: in14, departure_on: in35, active: true };
    const d = drawer(isNew ? "New promotion" : `Edit · ${esc(p.headline)}`, `
      <form id="pf" novalidate>
        <div class="field"><label for="f-tour_id">Journey</label><select id="f-tour_id" name="tour_id">${tours.map((t) => `<option value="${esc(t.id)}" ${t.id === p.tour_id ? "selected" : ""}>${esc(t.title)} · ${money(t.price)} pp${t.active ? "" : " (hidden)"}</option>`).join("")}</select></div>
        ${fld("headline", "Headline", p.headline, 'required maxlength="80" placeholder="e.g. Winter Escape"')}
        ${area("message", "Short message (optional)", p.message, "(shown under the headline, max. 280 characters)")}
        <div class="form-row">${fld("discount_pct", "Discount (%)", p.discount_pct, 'type="number" min="1" max="70" step="1" required')}
          <div class="field"><span class="label">New price per person</span><p id="pp" style="margin:12px 0 0"></p></div></div>
        ${fld("departure_on", "Departure date", d10(p.departure_on), 'type="date" required')}
        <p class="small muted" style="margin-top:-6px" id="dep-hint"></p>
        <div class="form-row">${fld("starts_on", "On sale from", d10(p.starts_on), 'type="date" required')}${fld("ends_on", "On sale until (last day)", d10(p.ends_on), 'type="date" required')}</div>
        <label class="check"><input type="checkbox" name="active" ${p.active !== false ? "checked" : ""}> Active (untick to pause it)</label>
        <p class="small muted">The discount applies to the whole journey price, including accommodation upgrades, for guests who book this departure while it is on sale. Other dates stay at the normal price.</p>
        <div class="actions"><button class="btn" type="submit">${isNew ? "Create promotion" : "Save changes"}</button><button class="btn btn-ghost" type="button" data-close>Cancel</button></div>
      </form>`);
    const preview = () => {
      const t = tours.find((x) => x.id === $("#f-tour_id", d).value), pct = Math.round(+$("#f-discount_pct", d).value);
      const t2 = tours.find((x) => x.id === $("#f-tour_id", d).value), dep = $("#f-departure_on", d).value;
      $("#dep-hint", d).textContent = t2 && dep ? `${t2.nights} nights: returns ${fmtDate(new Date(Date.parse(dep + "T12:00:00Z") + t2.nights * 864e5).toISOString().slice(0, 10))}. Must be at least 7 days after the sale ends.` : "Must be at least 7 days after the sale ends.";
      $("#pp", d).innerHTML = t && pct >= 1 && pct <= 70 ? `<span class="muted" style="text-decoration:line-through">${money(t.price)}</span> <strong>${money(Math.round(t.price * (100 - pct) / 100))}</strong>` : "—";
    };
    preview(); $("#pf", d).addEventListener("input", preview);
    $("#pf", d).addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = { ...formData(e.target), discount_pct: Math.round(+$("#f-discount_pct", d).value), active: $("[name=active]", d).checked };
      try { await api(isNew ? "/api/admin/promotions" : `/api/admin/promotions/${p.id}`, { method: isNew ? "POST" : "PUT", body }); toast(isNew ? "Promotion created." : "Promotion saved."); closeDrawer(); viewPromotions(v).then(bindMenu); }
      catch (err) { fail(err); }
    });
  }

  /* ---------- Bank accounts ---------- */
  const bankPairs = (a) => [["Account holder", a.accountName ?? a.account_name], ["Bank", a.bankName ?? a.bank_name], ["Bank address", a.bankAddress ?? a.bank_address],
    ["Account number", a.accountNumber ?? a.account_number], ["Routing / sort code", a.routingNumber ?? a.routing_number], ["IBAN", a.iban], ["SWIFT / BIC", a.swift], ["Currency", a.currency]].filter(([, x]) => x);

  /* ---------- WhatsApp settings ---------- */
  async function viewWhatsApp(v) {
    const st = await api("/api/admin/settings");
    const admin = me.role === "admin";
    const num = st.whatsapp_support_number;
    v.innerHTML = top("WhatsApp", "The group guests join after paying, and the chat button on every page of the website.") + `
      <form id="waf" class="a-grid a-two" style="align-items:start">
        <div class="a-card"><h2>Guest group</h2>
          <p class="muted small" style="margin-top:-6px">Guests receive this invite once their payment is approved: on the confirmation screen, in their confirmation email and in their account. It is never shown to anyone who hasn't paid.</p>
          ${fld("whatsapp_group_link", "Group invite link", st.whatsapp_group_link, `placeholder="https://chat.whatsapp.com/…" ${admin ? "" : "disabled"}`)}
          <p class="small muted">In WhatsApp, open the group → <em>Invite via link</em> → <em>Copy link</em>. If the link gets shared around, choose <em>Reset link</em> there and paste the new one here: everyone with a paid booking sees the new link straight away. Events can have their own group, set on the event.</p>
          ${st.whatsapp_group_link ? `<p class="small"><a class="link" style="font-size:11px" href="${esc(st.whatsapp_group_link)}" target="_blank" rel="noopener">Test the link ↗</a></p>` : `<div class="notice">No group link yet, so paying guests aren't given one.</div>`}
        </div>
        <div class="a-card"><h2>Chat support</h2>
          <p class="muted small" style="margin-top:-6px">Shows a "Chat with us" WhatsApp button on every page of the website. Leave the number empty to hide it.</p>
          ${fld("whatsapp_support_number", "WhatsApp number, with country code", num ? "+" + num : "", `placeholder="+44 7700 900123" inputmode="tel" ${admin ? "" : "disabled"}`)}
          ${area("whatsapp_support_message", "Opening message", st.whatsapp_support_message, "(typed for the guest, they can edit it)")}
          ${num ? `<p class="small"><a class="link" style="font-size:11px" href="https://wa.me/${esc(num)}" target="_blank" rel="noopener">Test the chat ↗</a></p>` : ""}
        </div>
        ${admin ? `<div><button class="btn" type="submit">Save WhatsApp settings</button></div>` : `<p class="muted small">Only admins can change these settings.</p>`}
      </form>`;
    if (!admin) { $$("#waf textarea", v).forEach((t) => { t.disabled = true; }); return; }
    $("#waf", v).addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(["whatsapp_group_link", "whatsapp_support_number", "whatsapp_support_message"].map((k) => [k, $(`[name=${k}]`, v).value]));
      try { await api("/api/admin/settings", { method: "PUT", body }); toast("WhatsApp settings saved."); viewWhatsApp(v).then(bindMenu); } catch (err) { fail(err); }
    });
  }

  /* ---------- Events ---------- */
  async function viewEvents(v) {
    const [{ events, categories }, imgs] = await Promise.all([api("/api/admin/events"), api("/api/admin/images")]);
    images = imgs;
    const today = isoDay(new Date());
    const state = (e) => !e.active ? "Hidden" : (e.endsOn || e.startsOn) < today ? "Ended" : !e.salesOpen ? "Sales closed" : e.soldOut ? "Sold out" : "On sale";
    const sold = (e) => e.tickets.reduce((n, t) => n + t.sold, 0), cap = (e) => e.tickets.filter((t) => t.active).reduce((n, t) => n + t.capacity, 0);
    v.innerHTML = top("Events", "Raves, carnivals and hangouts. Guests buy tickets on the website's Events page.", `<button class="btn btn-sm" id="add">Add event</button>`) + `
      <div class="a-table-wrap"><table class="a-table">
        <thead><tr><th>Event</th><th>Date</th><th>Tickets sold</th><th class="num">From</th><th>Status</th></tr></thead>
        <tbody>${events.length ? events.map((e) => `<tr data-id="${esc(e.id)}" tabindex="0">
          <td><div style="display:flex;gap:12px;align-items:center"><img src="/${esc(e.image)}" alt="" style="width:56px;height:42px;object-fit:cover;border-radius:2px"><div>${esc(e.title)}<div class="muted">${esc(e.category)} · ${esc(e.venue)}, ${esc(e.city)}</div></div></div></td>
          <td>${fmtDate(e.startsOn)}${e.startTime ? `<div class="muted">${esc(e.startTime)}${e.endTime ? `–${esc(e.endTime)}` : ""}</div>` : ""}</td>
          <td>${sold(e)} of ${cap(e)}<div class="muted">${e.tickets.filter((t) => t.active).map((t) => `${esc(t.name)} ${t.sold}/${t.capacity}`).join(" · ")}</div></td>
          <td class="num">${e.fromPrice ? money(e.fromPrice) : "—"}</td><td>${pill(state(e))}</td></tr>`).join("")
          : `<tr class="empty-row"><td colspan="5">No events yet. Add your first rave, carnival or hangout.</td></tr>`}</tbody>
      </table></div>`;
    $$("tr[data-id]", v).forEach((tr) => {
      const go = () => editEvent(events.find((e) => e.id === tr.dataset.id), categories, v);
      tr.addEventListener("click", go); tr.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    });
    $("#add", v).addEventListener("click", () => editEvent(null, categories, v));
  }

  function editEvent(e, categories, v) {
    const isNew = !e;
    e = e || { category: categories[0], active: true, salesOpen: true, image: images[0], tickets: [{ name: "General Admission", price: "", capacity: "" }] };
    const tierRow = (t, i) => `<div class="tier" data-tier="${t.id || ""}" style="border:1px solid var(--line);padding:12px;margin-bottom:10px">
      <div class="form-row" style="grid-template-columns:2fr 1fr 1fr">
        ${fld(`t-name-${i}`, "Ticket name", t.name, 'placeholder="e.g. VIP" data-k="name"')}
        ${fld(`t-price-${i}`, "Price (USD)", t.price, 'type="number" min="1" step="1" data-k="price"')}
        ${fld(`t-cap-${i}`, "Tickets available", t.capacity, 'type="number" min="0" step="1" data-k="capacity"')}</div>
      ${fld(`t-desc-${i}`, "What's included (optional)", t.description, 'placeholder="e.g. Fast-track entry and a welcome drink" data-k="description"')}
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <label class="check small"><input type="checkbox" data-k="active" ${t.active !== false ? "checked" : ""}> On sale</label>
        ${t.sold ? `<span class="small muted">${t.sold} sold</span>` : `<button type="button" class="link-btn" data-remove-tier>Remove</button>`}</div></div>`;
    const d = drawer(isNew ? "Add event" : `Edit event · ${esc(e.title)}`, `<form id="evf">
      ${fld("title", "Event title", e.title, 'required maxlength="120" placeholder="e.g. Sunset Rave on the Water"')}
      <div class="form-row">
        <div class="field"><label for="f-category">Category</label><select id="f-category" name="category">${categories.map((c) => `<option ${c === e.category ? "selected" : ""}>${c}</option>`).join("")}</select></div>
        ${fld("city", "City", e.city, 'required maxlength="80"')}</div>
      ${fld("venue", "Venue", e.venue, 'required maxlength="120"')}
      <div class="form-row">
        ${fld("starts_on", "Date", e.startsOn, `type="date" required ${isNew ? `min="${isoDay(new Date())}"` : ""}`)}
        ${fld("ends_on", "Ends (multi-day events)", e.endsOn, 'type="date"')}</div>
      <div class="form-row">
        ${fld("start_time", "Doors open", e.startTime, 'type="time"')}
        ${fld("end_time", "Ends at", e.endTime, 'type="time"')}</div>
      ${fld("summary", "One-line summary", e.summary, 'maxlength="300" placeholder="Shown on the event card"')}
      ${area("description", "Full description", e.description, "(line-up, dress code, what to expect)")}
      ${imagePicker(e.image)}
      <h3 style="margin-top:22px">Tickets</h3>
      <div id="tiers">${e.tickets.map(tierRow).join("")}</div>
      <button type="button" class="btn btn-ghost btn-sm" id="add-tier" style="margin-bottom:18px">Add ticket type</button>
      ${fld("whatsapp_link", "Event WhatsApp group (optional)", e.whatsappLink, 'placeholder="https://chat.whatsapp.com/…"')}
      <p class="small muted" style="margin-top:-8px">Ticket buyers get this group after paying. Leave it empty to give them the main group.</p>
      <label class="check"><input type="checkbox" name="sales_open" ${e.salesOpen ? "checked" : ""}> Ticket sales open</label>
      <label class="check"><input type="checkbox" name="active" ${e.active ? "checked" : ""}> Show on the website</label>
      <div class="actions" style="margin-top:18px"><button class="btn" type="submit">${isNew ? "Publish event" : "Save event"}</button><button class="btn btn-ghost" type="button" data-close>Cancel</button></div></form>`);
    bindPicker(d);
    let n = e.tickets.length;
    $("#add-tier", d).addEventListener("click", () => { $("#tiers", d).insertAdjacentHTML("beforeend", tierRow({ name: "", price: "", capacity: "" }, n++)); });
    $("#tiers", d).addEventListener("click", (ev) => { const b = ev.target.closest("[data-remove-tier]"); if (b) b.closest(".tier").remove(); });
    $("#evf", d).addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const val = (k) => $(`[name=${k}]`, d).value;
      const body = { title: val("title"), category: val("category"), city: val("city"), venue: val("venue"), starts_on: val("starts_on"), ends_on: val("ends_on"),
        start_time: val("start_time"), end_time: val("end_time"), summary: val("summary"), description: val("description"), image: val("image"),
        whatsapp_link: val("whatsapp_link"), sales_open: $("[name=sales_open]", d).checked, active: $("[name=active]", d).checked,
        tickets: $$(".tier", d).map((row) => ({ id: row.dataset.tier || null, name: $("[data-k=name]", row).value, price: $("[data-k=price]", row).value,
          capacity: $("[data-k=capacity]", row).value, description: $("[data-k=description]", row).value, active: $("[data-k=active]", row).checked })) };
      try {
        await api(isNew ? "/api/admin/events" : `/api/admin/events/${encodeURIComponent(e.id)}`, { method: isNew ? "POST" : "PUT", body });
        closeDrawer(); toast(isNew ? "Event published." : "Event saved."); viewEvents(v).then(bindMenu);
      } catch (err) { fail(err); }
    });
  }

  /* ---------- Newsletter subscribers ---------- */
  async function viewSubscribers(v) {
    const rows = await api("/api/admin/subscribers");
    v.innerHTML = top("Subscribers", `${rows.length} ${rows.length === 1 ? "person has" : "people have"} opted in to The Empire Letter, from the website footer or their account.`,
      rows.length ? `<a class="btn btn-sm" href="/api/admin/subscribers.csv">Export CSV</a>` : "") + `
      <div class="a-table-wrap"><table class="a-table">
        <thead><tr><th>Email</th><th>Name</th><th>Source</th><th>Subscribed</th><th></th></tr></thead>
        <tbody>${rows.length ? rows.map((r) => `<tr style="cursor:default"><td>${esc(r.email)}</td><td>${esc(r.name || "—")}</td><td>${r.account ? "Guest account" : "Website footer"}</td>
          <td class="muted">${fmtDate(r.since)}</td><td class="num"><button class="btn btn-ghost btn-sm" data-unsub="${esc(r.email)}">Unsubscribe</button></td></tr>`).join("")
          : `<tr class="empty-row"><td colspan="5">No subscribers yet. Sign-ups from the website footer and guest accounts appear here.</td></tr>`}</tbody>
      </table></div>
      <p class="small muted" style="margin-top:12px">Import the CSV into your mailing tool to send the letter. Unsubscribe anyone who asks, here, so they aren't added back on your next export.</p>`;
    $$("[data-unsub]", v).forEach((b) => b.addEventListener("click", async () => {
      if (!confirm(`Unsubscribe ${b.dataset.unsub}?`)) return;
      try { await api("/api/admin/subscribers/remove", { method: "POST", body: { email: b.dataset.unsub } }); toast("Unsubscribed."); viewSubscribers(v).then(bindMenu); } catch (err) { fail(err); }
    }));
  }

  async function viewBanks(v) {
    const rows = await api("/api/admin/banks");
    const admin = me.role === "admin";
    const receiving = rows.find((a) => a.is_default && a.active);
    v.innerHTML = top("Bank accounts", "Guests who choose bank transfer at checkout are sent the receiving account's details, with their booking reference.", admin ? `<button class="btn btn-sm" id="add">Add bank account</button>` : "") + `
      ${receiving ? "" : `<div class="notice" style="margin-bottom:18px">Bank transfer is switched off at checkout until an active account is set to receive payments.</div>`}
      ${admin ? "" : `<p class="small muted">Only admins can add or change bank accounts.</p>`}
      <div class="a-grid" style="grid-template-columns:repeat(auto-fill,minmax(340px,1fr))">
      ${rows.length ? rows.map((a) => `
        <div class="a-card" data-id="${a.id}" style="${a.active ? "" : "opacity:.65"}">
          <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;margin-bottom:14px">
            <h3 style="margin:0">${esc(a.label)}</h3>
            ${a.is_default && a.active ? pill("Receiving payments") : a.active ? `<span class="pill muted-p">Standby</span>` : `<span class="pill muted-p">Deactivated</span>`}
          </div>
          <dl class="kv" style="font-size:13px;grid-template-columns:130px 1fr">${bankPairs(a).map(([k, x]) => `<dt>${esc(k)}</dt><dd class="ref-code">${esc(x)}</dd>`).join("")}</dl>
          ${a.instructions ? `<p class="small muted" style="margin:12px 0 0">${esc(a.instructions)}</p>` : ""}
          ${a.currency !== "USD" && a.active ? `<p class="small muted" style="margin:12px 0 0">Can't receive website payments: prices are in USD.</p>` : ""}
          <p class="small muted" style="margin:12px 0 0">Updated ${fmtDT(a.updated_at)}</p>
          ${admin ? `<div class="actions" style="margin-top:16px">
            ${a.active && !a.is_default && a.currency === "USD" ? `<button class="btn btn-sm" data-default>Use for payments</button>` : ""}
            <button class="btn btn-ghost btn-sm" data-edit>Edit</button>
            <button class="btn btn-ghost btn-sm" data-toggle>${a.active ? "Deactivate" : "Reactivate"}</button></div>` : ""}
        </div>`).join("") : `<div class="a-card"><p class="muted" style="margin:0">No bank accounts yet.${admin ? " Add the account guests should pay into." : ""}</p></div>`}
      </div>`;
    const find = (el) => rows.find((a) => String(a.id) === el.closest("[data-id]").dataset.id);
    const save = async (a, body, msg) => {
      try { await api(`/api/admin/banks/${a.id}`, { method: "PUT", body: { ...a, ...body } }); toast(msg); viewBanks(v).then(bindMenu); } catch (err) { fail(err); }
    };
    $$("[data-default]", v).forEach((b) => b.addEventListener("click", async () => {
      const a = find(b);
      if (!confirm(`Send all new bank transfer payments to "${a.label}"?\n\nGuests who already booked keep the details they were given.`)) return;
      try { await api(`/api/admin/banks/${a.id}/default`, { method: "POST", body: {} }); toast(`New transfers now go to ${a.label}.`); viewBanks(v).then(bindMenu); } catch (err) { fail(err); }
    }));
    $$("[data-toggle]", v).forEach((b) => b.addEventListener("click", () => {
      const a = find(b);
      if (a.active && !confirm(a.is_default ? `Deactivate "${a.label}"? It is the receiving account, so bank transfer will be switched off at checkout until you choose another.` : `Deactivate "${a.label}"?`)) return;
      save(a, { active: !a.active }, a.active ? "Bank account deactivated." : "Bank account reactivated.");
    }));
    $$("[data-edit]", v).forEach((b) => b.addEventListener("click", () => editBank(find(b), v)));
    const add = $("#add"); if (add) add.addEventListener("click", () => editBank(null, v, !receiving));
  }

  function editBank(a, v, firstDefault) {
    const isNew = !a; a = a || { currency: "USD", active: true };
    const d = drawer(isNew ? "Add bank account" : `Edit · ${esc(a.label)}`, `
      <form id="bf" novalidate>
        ${fld("label", "Nickname (staff only)", a.label, 'placeholder="e.g. Main USD account"')}
        ${fld("account_name", "Account holder name", a.account_name, 'required placeholder="Pleasure Empire Travel Ltd"')}
        <div class="form-row">${fld("bank_name", "Bank name", a.bank_name, "required")}${fld("currency", "Currency", a.currency, 'maxlength="3" style="text-transform:uppercase"')}</div>
        ${fld("bank_address", "Bank address (for international transfers)", a.bank_address)}
        <div class="form-row">${fld("account_number", "Account number", a.account_number, 'autocomplete="off"')}${fld("routing_number", "Routing / sort code", a.routing_number, 'autocomplete="off"')}</div>
        <div class="form-row">${fld("iban", "IBAN", a.iban, 'autocomplete="off" style="text-transform:uppercase"')}${fld("swift", "SWIFT / BIC", a.swift, 'maxlength="11" autocomplete="off" style="text-transform:uppercase"')}</div>
        <p class="small muted" style="margin-top:-6px">Enter an account number, an IBAN, or both.</p>
        ${area("instructions", "Note for guests (optional)", a.instructions, "(shown under the bank details)")}
        <label class="check"><input type="checkbox" name="active" ${a.active !== false ? "checked" : ""}> Active</label>
        ${a.is_default ? `<p class="small">${pill("Receiving payments")} New bank transfers go to this account.</p>` : `<label class="check"><input type="checkbox" name="is_default" ${firstDefault ? "checked" : ""}> Use this account for new bank transfer payments <span class="muted">(USD accounts only, as prices are in USD)</span></label>`}
        <div class="notice" style="font-size:13px">Double-check every digit. Guests are sent these exact details. Bookings already made keep the details they were given, and all admins are emailed about the change.</div>
        <div class="actions"><button class="btn" type="submit">${isNew ? "Add bank account" : "Save changes"}</button><button class="btn btn-ghost" type="button" data-close>Cancel</button></div>
      </form>`);
    $("#bf", d).addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = { ...formData(e.target), active: $("[name=active]", d).checked, is_default: Boolean($("[name=is_default]", d) && $("[name=is_default]", d).checked) };
      try { await api(isNew ? "/api/admin/banks" : `/api/admin/banks/${a.id}`, { method: isNew ? "POST" : "PUT", body }); toast(isNew ? "Bank account added." : "Bank account saved."); closeDrawer(); viewBanks(v).then(bindMenu); }
      catch (err) { fail(err); }
    });
  }

  /* ---------- Staff ---------- */
  async function viewStaff(v) {
    staffList = await api("/api/admin/staff");
    const admin = me.role === "admin";
    v.innerHTML = top("Staff", "Travel designers can manage bookings, enquiries and the catalogue. Admins can also manage staff.", admin ? `<button class="btn btn-sm" id="add">Add staff member</button>` : "") + `
      <div class="a-table-wrap"><table class="a-table">
        <thead><tr><th>Name</th><th>Role</th><th>Status</th><th>Last sign-in</th>${admin ? "<th></th>" : ""}</tr></thead>
        <tbody>${staffList.map((s) => `<tr data-id="${s.id}" style="cursor:default"><td>${esc(s.name)}${s.id === me.id ? ' <span class="muted">(you)</span>' : ""}<div class="muted">${esc(s.email)}</div></td>
          <td>${admin && s.id !== me.id ? `<select data-role aria-label="Role"><option value="designer" ${s.role === "designer" ? "selected" : ""}>Travel designer</option><option value="admin" ${s.role === "admin" ? "selected" : ""}>Admin</option></select>` : esc(s.role === "admin" ? "Admin" : "Travel designer")}</td>
          <td>${s.active ? pill("Active") : '<span class="pill muted-p">Deactivated</span>'}</td><td class="muted">${fmtDT(s.last_login_at)}</td>
          ${admin ? `<td class="num"><div class="actions" style="justify-content:flex-end"><button class="btn btn-ghost btn-sm" data-pw>Reset password</button>${s.id !== me.id ? `<button class="btn btn-ghost btn-sm" data-toggle>${s.active ? "Deactivate" : "Reactivate"}</button>` : ""}</div></td>` : ""}</tr>`).join("")}</tbody>
      </table></div>`;
    const patch = async (id, body, msg) => { try { await api(`/api/admin/staff/${id}`, { method: "PATCH", body }); toast(msg); viewStaff(v).then(bindMenu); } catch (err) { fail(err); } };
    $$("[data-role]", v).forEach((sel) => sel.addEventListener("change", () => patch(sel.closest("tr").dataset.id, { role: sel.value }, "Role updated.")));
    $$("[data-toggle]", v).forEach((b) => b.addEventListener("click", () => {
      const s = staffList.find((x) => String(x.id) === b.closest("tr").dataset.id);
      if (!s.active || confirm(`Deactivate ${s.name}? They'll be signed out immediately.`)) patch(s.id, { active: !s.active }, s.active ? "Staff member deactivated." : "Staff member reactivated.");
    }));
    $$("[data-pw]", v).forEach((b) => b.addEventListener("click", () => {
      const s = staffList.find((x) => String(x.id) === b.closest("tr").dataset.id);
      const d = drawer(`Reset password · ${esc(s.name)}`, `<form id="pf">${fld("password", "New password (min. 10 characters)", "", 'type="password" autocomplete="new-password" minlength="10" required')}
        <p class="small muted">Share it with them securely. They'll be signed out of any open sessions.</p>
        <div class="actions"><button class="btn" type="submit">Set password</button><button class="btn btn-ghost" type="button" data-close>Cancel</button></div></form>`);
      $("#pf", d).addEventListener("submit", (e) => { e.preventDefault(); closeDrawer(); patch(s.id, { password: $("#f-password", d).value }, "Password updated."); });
    }));
    const add = $("#add");
    if (add) add.addEventListener("click", () => {
      const d = drawer("Add staff member", `<form id="sf" novalidate>
        ${fld("name", "Full name", "", "required")}${fld("email", "Email", "", 'type="email" required')}
        <div class="field"><label for="f-role">Role</label><select id="f-role" name="role"><option value="designer">Travel designer</option><option value="admin">Admin</option></select></div>
        ${fld("password", "Temporary password (min. 10 characters)", "", 'type="password" autocomplete="new-password" minlength="10" required')}
        <div class="actions"><button class="btn" type="submit">Add staff member</button><button class="btn btn-ghost" type="button" data-close>Cancel</button></div></form>`);
      $("#sf", d).addEventListener("submit", async (e) => {
        e.preventDefault();
        try { await api("/api/admin/staff", { method: "POST", body: formData(e.target) }); toast("Staff member added."); closeDrawer(); viewStaff(v).then(bindMenu); } catch (err) { fail(err); }
      });
    });
  }

  /* ---------- Activity ---------- */
  async function viewActivity(v) {
    const rows = await api("/api/admin/audit");
    const link = (a) => (a.entity === "booking" ? `<a href="#/bookings/${encodeURIComponent(a.entity_id)}" class="ref-code">${esc(a.entity_id)}</a>` : `${esc(a.entity)} ${esc(a.entity_id || "")}`);
    v.innerHTML = top("Activity log", "The last 200 staff actions") + `
      <div class="a-table-wrap"><table class="a-table"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Item</th><th>Detail</th></tr></thead><tbody>
      ${rows.length ? rows.map((a) => `<tr style="cursor:default"><td class="muted">${fmtDT(a.created_at)}</td><td>${esc(a.staff || "system")}</td><td>${esc(a.action.replace("_", " "))}</td><td>${link(a)}</td>
        <td class="muted">${esc(Object.entries(a.detail || {}).filter(([, x]) => x !== undefined && x !== null).map(([k, x]) => `${k}: ${x}`).join(" · "))}</td></tr>`).join("") : `<tr class="empty-row"><td colspan="5">No activity yet.</td></tr>`}
      </tbody></table></div>`;
  }

  /* ---------- Boot ---------- */
  async function boot() {
    if (!me) { try { me = (await api("/api/admin/me")).staff; } catch (e) { me = null; } }
    if (!me) return renderLogin();
    shell(); route(); refreshCounts();
  }
  boot();
})();
