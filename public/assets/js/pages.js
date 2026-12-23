/* Pleasure Empire — page controllers (journeys, jets, flights, hotels) */
document.addEventListener("DOMContentLoaded", function () {
  "use strict";
  const { $, $$, money, esc, fmtDate, isoDate, addDays, nightsBetween, openModal, closeModal, startCheckout, initSteppers, stepperHTML, distanceNm, airport, fmtDuration, seeded, toast, initReveal } = PE;
  const D = PE_DATA;
  const params = new URLSearchParams(location.search);
  const page = document.body.dataset.page;
  const today = new Date();

  function airportOptions(filter, selected) {
    return D.airports.filter(filter).map((a) => `<option value="${a.code}" ${a.code === selected ? "selected" : ""}>${esc(a.city)} (${a.code})</option>`).join("");
  }

  /* Matches the server: the discount comes off the whole party price, rounded to the dollar,
     and only for the offer's departure date (when no date is given, the offer price is shown). */
  const promoApplies = (t, date) => Boolean(t.promo && (!t.promo.departureOn || !date || date === t.promo.departureOn));
  const promoPrice = (t, amount, date) => (promoApplies(t, date) ? amount - Math.round(amount * t.promo.pct / 100) : amount);

  /* =================== JOURNEYS =================== */
  if (page === "vacations") {
    const grid = $("#tour-grid"), count = $("#tour-count");
    const state = { region: params.get("region") || "", type: params.get("type") || "" };
    const defaultGuests = +params.get("guests") || 2;
    const defaultDate = params.get("date") || isoDate(addDays(today, 45));

    function chips(el, key, values) {
      el.innerHTML = ["", ...values].map((v) => `<button type="button" class="chip" data-v="${esc(v)}" aria-pressed="${state[key] === v}">${v || "All"}</button>`).join("");
      el.addEventListener("click", (e) => {
        const b = e.target.closest(".chip"); if (!b) return;
        state[key] = b.dataset.v; $$(".chip", el).forEach((c) => c.setAttribute("aria-pressed", c === b)); render();
      });
    }
    chips($("#f-region"), "region", [...new Set(D.tours.map((t) => t.region))]);
    chips($("#f-type"), "type", [...new Set(D.tours.map((t) => t.type))]);

    function render() {
      const list = D.tours.filter((t) => (!state.region || t.region === state.region) && (!state.type || t.type === state.type));
      count.textContent = list.length + (list.length === 1 ? " journey" : " journeys");
      grid.innerHTML = list.length ? list.map((t) => `
        <article class="card reveal">
          <a class="card-media" href="#${t.id}" data-open="${t.id}" aria-label="View ${esc(t.title)}">
            <img src="${t.image}" alt="${esc(t.place)}" loading="lazy">${t.promo ? `<span class="tag gold">${t.promo.pct}% off · ${esc(t.promo.headline)}</span>` : t.tag ? `<span class="tag ${t.tag === "Most booked" ? "gold" : ""}">${esc(t.tag)}</span>` : ""}
          </a>
          <div class="card-body">
            <div class="card-meta"><span>${esc(t.place)}</span><span>${t.nights} nights</span></div>
            <h3>${esc(t.title)}</h3>
            <p class="muted">${esc(t.summary)}</p>
            <div class="card-foot">
              <div class="price"><small>${t.promo && t.promo.departureOn ? `${fmtDate(t.promo.departureOn)} departure` : "From"}, per person</small>${t.promo ? `<s class="was">${money(t.price)}</s> ` : ""}<span class="amt">${money(promoPrice(t, t.price))}</span></div>
              <button class="btn btn-ghost btn-sm" data-open="${t.id}">Details</button>
            </div>
          </div>
        </article>`).join("") : `<div class="empty" style="grid-column:1/-1">No journeys match those filters. <button class="link" type="button" id="clear-f" style="background:none;border:0;border-bottom:1px solid">Clear filters</button></div>`;
      const c = $("#clear-f"); if (c) c.onclick = () => { state.region = state.type = ""; $$(".chip").forEach((x) => x.setAttribute("aria-pressed", x.dataset.v === "")); render(); };
      initReveal();
    }
    grid.addEventListener("click", (e) => { const o = e.target.closest("[data-open]"); if (o) { e.preventDefault(); openTour(o.dataset.open); } });

    function openTour(id) {
      const t = D.tours.find((x) => x.id === id); if (!t) return;
      const m = openModal(`
        <div class="m-media"><img src="${t.image}" alt="${esc(t.place)}"></div>
        <div class="m-body">
          <p class="eyebrow">${esc(t.place)}</p>
          <h3 style="font-size:36px">${esc(t.title)}</h3>
          <p class="muted">${esc(t.summary)}</p>
          ${t.promo ? `<div class="notice promo-note"><strong>${t.promo.pct}% off${t.promo.departureOn ? ` the ${fmtDate(t.promo.departureOn)} departure` : ""} · ${esc(t.promo.headline)}.</strong> Book by ${fmtDate(t.promo.endsOn)}.${t.promo.departureOn ? " Other dates are at the usual price." : ""}</div>` : ""}
          <div class="includes">${t.includes.map((i) => `<span>${esc(i)}</span>`).join("")}</div>
          <details style="margin-bottom:24px"><summary class="label" style="cursor:pointer">Day-by-day itinerary (${t.itinerary.length} days)</summary>
            <ol class="itinerary" style="margin-top:14px">${t.itinerary.map((d) => `<li>${esc(d)}</li>`).join("")}</ol></details>
          <form id="tour-form" novalidate>
            <div class="form-row">
              <div class="field"><label for="t-date">Departure date</label><input id="t-date" type="date" min="${isoDate(addDays(today, 7))}" value="${params.get("date") || (t.promo && t.promo.departureOn) || defaultDate}" required></div>
              <div class="field"><span class="label">Guests</span>${stepperHTML("guests", defaultGuests, 1, 8, "guests")}</div>
            </div>
            <div class="field"><label for="t-room">Accommodation</label>
              <select id="t-room">${D.upgrades.map((u, i) => `<option value="${i}">${esc(u.label)} ${u.pct ? `(+${Math.round(u.pct * 100)}%)` : "(included)"}</option>`).join("")}</select></div>
            <div class="estimate"><div><span class="label">Total for your party</span><p class="small muted" style="margin:4px 0 0" id="t-break"></p></div><div class="price"><span class="amt" id="t-total"></span></div></div>
            <button class="btn btn-gold btn-block" type="submit">Reserve this Journey <span class="arrow">→</span></button>
            <p class="small muted center" style="margin:12px 0 0">Secure your dates with a 20% deposit · free changes up to 60 days before departure</p>
          </form>
        </div>`, { label: t.title });
      initSteppers(m);
      const calc = () => {
        const g = +$(".stepper output", m).value, up = D.upgrades[+$("#t-room", m).value].pct;
        const date = $("#t-date", m).value, pp = Math.round(t.price * (1 + up)), gross = pp * g, total = promoPrice(t, gross, date);
        $("#t-total", m).textContent = money(total);
        $("#t-break", m).textContent = `${money(pp)} × ${g} guest${g > 1 ? "s" : ""} · ${t.nights} nights` +
          (total < gross ? ` · ${t.promo.pct}% off (save ${money(gross - total)})` : t.promo ? ` · the ${t.promo.pct}% offer is for the ${fmtDate(t.promo.departureOn)} departure` : "");
        return { g, pp, total, room: $("#t-room option:checked", m).textContent };
      };
      calc(); m.addEventListener("change", calc);
      $("#tour-form", m).addEventListener("submit", (e) => {
        e.preventDefault();
        const date = $("#t-date", m).value;
        if (!date || date < isoDate(addDays(today, 7))) { toast("Please choose a departure date at least 7 days from today."); $("#t-date", m).focus(); return; }
        const c = calc();
        startCheckout({ kind: "Journey", tourId: t.id, date, guests: c.g, upgrade: +$("#t-room", m).value });
      });
    }

    render();
    if (params.get("open")) openTour(params.get("open"));
  }

  /* =================== PRIVATE JETS =================== */
  if (page === "jets") {
    const f = $("#jet-form");
    $("#jf-from").innerHTML = airportOptions(() => true, params.get("from") || "TEB");
    $("#jf-to").innerHTML = airportOptions(() => true, params.get("to") || "NCE");
    if (params.get("date")) $("#jf-date").value = params.get("date");
    if (params.get("pax")) { const o = $("#jf-pax output"); o.value = o.textContent = Math.min(17, +params.get("pax")); }
    let category = "heavy", tripType = "oneway";

    // Fleet list
    $("#fleet").innerHTML = D.jets.map((j, i) => `
      <article class="jet-card reveal">
        <div class="card-media" ${i % 2 ? 'style="order:2"' : ""}><img src="${j.image}" alt="${esc(j.name)} private jet" loading="lazy"></div>
        <div class="card-body" style="padding:clamp(28px,4vw,52px)">
          <p class="eyebrow">${esc(j.model)}</p>
          <h3 style="font-size:38px">${esc(j.name)}</h3>
          <p class="muted">${esc(j.summary)}</p>
          <dl class="spec-list">
            <div><dt>Passengers</dt><dd>Up to ${j.seats}</dd></div>
            <div><dt>Range</dt><dd>${j.range.toLocaleString()} nm</dd></div>
            <div><dt>Cruise speed</dt><dd>${j.speed} kts</dd></div>
            <div><dt>Hourly rate</dt><dd class="price" style="font-size:22px"><span class="amt">${money(j.rate)}</span></dd></div>
          </dl>
          <button class="btn btn-ghost" data-cat="${j.id}">Select ${esc(j.name)}</button>
        </div>
      </article>`).join("");
    $("#fleet").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cat]"); if (!b) return;
      setCat(b.dataset.cat); $("#quote").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    const catSeg = $("#jf-cat");
    catSeg.innerHTML = D.jets.map((j) => `<button type="button" data-cat="${j.id}">${esc(j.name)}</button>`).join("");
    function setCat(id) { category = id; $$("button", catSeg).forEach((b) => b.setAttribute("aria-pressed", b.dataset.cat === id)); calc(); }
    catSeg.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setCat(b.dataset.cat); });
    $("#jf-trip").addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return; tripType = b.dataset.trip;
      $$("#jf-trip button").forEach((x) => x.setAttribute("aria-pressed", x === b));
      $("#jf-return-wrap").hidden = tripType !== "return"; calc();
    });

    function calc() {
      const a = airport($("#jf-from").value), b = airport($("#jf-to").value);
      const jet = D.jets.find((j) => j.id === category);
      const pax = +$("#jf-pax output").value;
      const out = $("#jf-estimate"), note = $("#jf-note"), btn = $("#jf-book");
      if (a.code === b.code) { out.textContent = "—"; note.textContent = "Choose two different airports."; btn.disabled = true; return null; }
      const nm = distanceNm(a, b);
      const legs = tripType === "return" ? 2 : 1;
      let stops = Math.max(0, Math.ceil(nm / jet.range) - 1);
      const hours = nm / jet.speed + 0.35 + stops * 0.75;
      let warn = "";
      if (pax > jet.seats) { warn = `${jet.name} seats up to ${jet.seats}. Choose a larger aircraft.`; }
      const flying = hours * jet.rate * legs;
      const fees = Math.round(flying * 0.075) + 1850 * legs; // FET, landing, handling
      const total = Math.round(flying + fees);
      out.textContent = money(total);
      note.textContent = warn || `${Math.round(nm).toLocaleString()} nm · approx. ${fmtDuration(hours)} each way${stops ? ` · ${stops} technical stop${stops > 1 ? "s" : ""}` : " · non-stop"}`;
      note.style.color = warn ? "#9b3b2e" : "";
      btn.disabled = !!warn;
      return { a, b, jet, pax, nm, hours, legs, flying: Math.round(flying), fees, total, stops };
    }
    f.addEventListener("change", calc); f.addEventListener("input", calc);
    setCat(params.get("cat") || "heavy");

    f.addEventListener("submit", (e) => {
      e.preventDefault();
      const q = calc(); if (!q) return;
      const date = $("#jf-date").value, ret = $("#jf-return").value;
      if (!date) { toast("Please choose a departure date."); return; }
      if (tripType === "return" && (!ret || ret < date)) { toast("Please choose a return date after departure."); $("#jf-return").focus(); return; }
      startCheckout({ kind: "Private Jet", from: q.a.code, to: q.b.code, date, returnDate: tripType === "return" ? ret : null, pax: q.pax, aircraftId: q.jet.id });
    });
  }

  /* =================== FLIGHTS =================== */
  if (page === "flights") {
    const commercial = (a) => !a.private;
    $("#ff-from").innerHTML = airportOptions(commercial, params.get("from") || "JFK");
    $("#ff-to").innerHTML = airportOptions(commercial, params.get("to") || "LHR");
    if (params.get("date")) $("#ff-date").value = params.get("date");
    if (params.get("cabin")) $("#ff-cabin").value = params.get("cabin");
    const results = $("#flight-results"), summary = $("#flight-summary");

    $("#ff-swap").addEventListener("click", () => { const a = $("#ff-from"), b = $("#ff-to"); const t = a.value; a.value = b.value; b.value = t; });

    async function search() {
      const a = airport($("#ff-from").value), b = airport($("#ff-to").value);
      const date = $("#ff-date").value, cabin = $("#ff-cabin").value, pax = +$("#ff-pax").value;
      if (a.code === b.code) { results.innerHTML = `<div class="empty">Origin and destination must be different.</div>`; summary.textContent = ""; return; }
      if (!date) { results.innerHTML = `<div class="empty">Choose a departure date to see fares.</div>`; return; }
      results.setAttribute("aria-busy", "true"); summary.textContent = "Searching fares…";
      let res;
      try { res = await PE.api(`/api/flights/search?${new URLSearchParams({ from: a.code, to: b.code, date, cabin })}`); }
      catch (err) { results.innerHTML = `<div class="empty">${esc(err.message)}</div>`; summary.textContent = ""; return; }
      finally { results.removeAttribute("aria-busy"); }
      const flights = res.offers.map((o) => ({ id: o.id, car: o.carrier, stops: o.stops, dur: o.duration, depMin: o.depMin, arrMin: o.arrMin, fare: o.fare, no: o.flightNo }));
      const t = (m) => String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
      const cheapest = Math.min(...flights.map((x) => x.fare));
      summary.textContent = `${flights.length} flights · ${a.city} to ${b.city} · ${fmtDate(date)} · ${D.cabins[cabin].label}`;
      results.innerHTML = flights.map((fl, i) => `
        <article class="row-card reveal">
          <div class="airline"><span class="logo" aria-hidden="true">${fl.car.code}</span><div><strong style="font-weight:500">${esc(fl.car.name)}</strong><div class="small muted">${fl.no} · ${D.cabins[cabin].label}</div></div></div>
          <div class="route">
            <div><div class="t">${t(fl.depMin)}</div><div class="c">${a.code}</div></div>
            <div class="line"><span>${fmtDuration(fl.dur)} · ${fl.stops ? "1 stop" : "Non-stop"}</span></div>
            <div style="text-align:right"><div class="t">${t(fl.arrMin)}${fl.arrMin >= 1440 ? `<sup class="small" style="font-family:var(--sans)">+${Math.floor(fl.arrMin / 1440)}</sup>` : ""}</div><div class="c">${b.code}</div></div>
          </div>
          <div class="price-col">
            <div class="price">${fl.fare === cheapest ? '<small>Best fare</small>' : "<small>Per traveller</small>"}<span class="amt">${money(fl.fare)}</span></div>
            <button class="btn btn-sm" data-i="${i}">Select</button>
          </div>
        </article>`).join("");
      initReveal();
      results.onclick = (e) => {
        const btn = e.target.closest("[data-i]"); if (!btn) return;
        const fl = flights[+btn.dataset.i];
        startCheckout({ kind: "Flight", from: a.code, to: b.code, date, cabin, pax, offer: fl.id });
      };
    }
    $("#flight-form").addEventListener("submit", (e) => { e.preventDefault(); search(); results.scrollIntoView({ behavior: "smooth", block: "start" }); });
    search();
  }

  /* =================== HOTELS =================== */
  if (page === "hotels") {
    const grid = $("#hotel-grid");
    let tag = params.get("tag") || "";
    const ci = params.get("in") || isoDate(addDays(today, 30));
    const co = params.get("out") || isoDate(addDays(today, 35));
    const guests = +params.get("guests") || 2;
    const tags = ["", ...new Set(D.hotels.map((h) => h.tag))];
    const chipEl = $("#h-tags");
    chipEl.innerHTML = tags.map((t) => `<button type="button" class="chip" data-v="${t}" aria-pressed="${t === tag}">${t || "All"}</button>`).join("");
    chipEl.addEventListener("click", (e) => { const b = e.target.closest(".chip"); if (!b) return; tag = b.dataset.v; $$(".chip", chipEl).forEach((c) => c.setAttribute("aria-pressed", c === b)); render(); });

    function render() {
      const list = D.hotels.filter((h) => !tag || h.tag === tag);
      $("#hotel-count").textContent = list.length + (list.length === 1 ? " property" : " properties");
      grid.innerHTML = list.map((h) => `
        <article class="card reveal">
          <a class="card-media" href="#${h.id}" data-open="${h.id}" aria-label="View ${esc(h.name)}"><img src="${h.image}" alt="${esc(h.name)}, ${esc(h.place)}" loading="lazy"><span class="tag">${esc(h.tag)}</span></a>
          <div class="card-body">
            <div class="card-meta"><span>${esc(h.place)}</span><span style="color:var(--gold-600)" aria-label="${h.rating} stars">${"★".repeat(h.rating)}</span></div>
            <h3>${esc(h.name)}</h3>
            <p class="muted">${esc(h.summary)}</p>
            <div class="card-foot">
              <div class="price"><small>From, per night</small><span class="amt">${money(h.rooms[0].price)}</span></div>
              <button class="btn btn-ghost btn-sm" data-open="${h.id}">View rooms</button>
            </div>
          </div>
        </article>`).join("");
      initReveal();
    }
    grid.addEventListener("click", (e) => { const o = e.target.closest("[data-open]"); if (o) { e.preventDefault(); openHotel(o.dataset.open); } });

    function openHotel(id) {
      const h = D.hotels.find((x) => x.id === id); if (!h) return;
      const m = openModal(`
        <div class="m-media"><img src="${h.image}" alt="${esc(h.name)}"></div>
        <div class="m-body">
          <p class="eyebrow">${esc(h.place)}</p>
          <h3 style="font-size:36px">${esc(h.name)}</h3>
          <p class="muted">${esc(h.summary)}</p>
          <div class="includes">${h.amenities.map((i) => `<span>${esc(i)}</span>`).join("")}<span>Daily breakfast for two</span><span>$100 resort credit</span></div>
          <form id="hotel-form" novalidate>
            <div class="form-row">
              <div class="field"><label for="hm-in">Check in</label><input id="hm-in" type="date" min="${isoDate(today)}" value="${ci}"></div>
              <div class="field"><label for="hm-out">Check out</label><input id="hm-out" type="date" min="${isoDate(addDays(today, 1))}" value="${co}"></div>
            </div>
            <fieldset class="field" style="border:0;padding:0;margin:0 0 20px"><legend class="label" style="margin-bottom:8px">Room</legend>
              ${h.rooms.map((r, i) => `<label class="check" style="justify-content:space-between;border:1px solid var(--line);padding:12px 14px;margin-bottom:8px;background:#fff"><span style="display:flex;gap:12px"><input type="radio" name="room" value="${r.id}" ${i === 0 ? "checked" : ""}> ${esc(r.name)}</span><span class="price" style="font-size:20px"><span class="amt">${money(r.price)}</span></span></label>`).join("")}
            </fieldset>
            <div class="field"><span class="label">Guests</span>${stepperHTML("guests", guests, 1, 6, "guests")}</div>
            <div class="estimate"><div><span class="label">Stay total</span><p class="small muted" style="margin:4px 0 0" id="hm-break"></p></div><div class="price"><span class="amt" id="hm-total"></span></div></div>
            <button class="btn btn-gold btn-block" type="submit">Reserve Room <span class="arrow">→</span></button>
            <p class="small muted center" style="margin:12px 0 0">Free cancellation up to 7 days before arrival</p>
          </form>
        </div>`, { label: h.name });
      initSteppers(m);
      const calc = () => {
        const a = $("#hm-in", m).value, b = $("#hm-out", m).value;
        const r = h.rooms.find((x) => x.id === +$("input[name=room]:checked", m).value);
        const n = nightsBetween(a, b);
        $("#hm-total", m).textContent = n ? money(r.price * n) : "—";
        $("#hm-break", m).textContent = n ? `${money(r.price)} × ${n} night${n > 1 ? "s" : ""}` : "Check-out must be after check-in";
        return { a, b, r, n, g: +$(".stepper output", m).value };
      };
      calc(); m.addEventListener("change", calc); m.addEventListener("input", calc);
      $("#hotel-form", m).addEventListener("submit", (e) => {
        e.preventDefault(); const c = calc();
        if (!c.n || c.a < isoDate(today)) { toast("Please choose valid check-in and check-out dates."); $("#hm-in", m).focus(); return; }
        startCheckout({ kind: "Hotel", hotelId: h.id, roomId: c.r.id, checkIn: c.a, checkOut: c.b, guests: c.g });
      });
    }
    render();
    if (params.get("open")) openHotel(params.get("open"));
  }
});
