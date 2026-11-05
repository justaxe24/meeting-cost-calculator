// Meeting Cost Calculator 1.1: page script.
// Google Meet: when a call starts, recurring meetings start counting on their own with the attendees from last
// time; new meetings get a small corner card to start with Meet's head count at an average salary (or add roles).
// When the call ends, two taps give the verdict: worth the meeting, could have been a Slack, or should have been an email.
// On any other page it runs only when started from the toolbar popup.
/* global chrome, MCC */
(function () {
  if (window.__mccLoaded) return;
  window.__mccLoaded = true;

  const ON_MEET = location.hostname === "meet.google.com";
  const settings = { loaded: false, autoPrompt: true, avgSalary: MCC.DEFAULT_AVG };
  let lastRoster = null, savedRosters = {}, byCode = {};

  // Current meeting: { key, code, name, roster, quick, startedAt, pausedAt, pausedMs, acc, lastAt }
  // acc = cost so far; the rate in effect is added from lastAt, so changing attendees only affects the time after the change.
  let live = null, tick = null;

  const store = {
    get: keys => new Promise(r => { try { chrome.storage.local.get(keys, r); } catch (e) { r({}); } }),
    set: obj => { try { chrome.storage.local.set(obj); } catch (e) { /* extension reloaded */ } },
    remove: k => { try { chrome.storage.local.remove(k); } catch (e) { /* ignore */ } }
  };

  // ---------- UI root (shadow DOM keeps Meet's styles out) ----------
  const host = document.createElement("div");
  host.id = "mcc-root";
  host.style.cssText = "all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483646;";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>
    :host { all: initial; }
    * { box-sizing: border-box; font-family: "Google Sans", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    .scrim { position: fixed; inset: 0; background: rgba(8, 12, 20, .55); display: flex; align-items: center; justify-content: center; pointer-events: auto; }
    .card { width: min(620px, 94vw); max-height: 92vh; overflow: auto; background: #10161f; color: #e8edf5; border: 1px solid #263244;
      border-radius: 16px; box-shadow: 0 20px 60px rgba(0,0,0,.5); padding: 20px 22px 16px; }
    h2 { margin: 0 0 4px; font-size: 20px; } .sub { color: #93a1b5; font-size: 13px; margin: 0 0 12px; }
    label.small { display:block; font-size: 11px; color: #93a1b5; text-transform: uppercase; letter-spacing: .06em; margin: 0 0 4px; }
    input, select { background: #18212e; color: #fff; border: 1px solid #2c3a50; border-radius: 9px; padding: 8px 9px; font-size: 13px; width: 100%; }
    input:focus, select:focus { outline: 2px solid #22c55e; outline-offset: -1px; }
    .rows { display: flex; flex-direction: column; gap: 8px; margin: 8px 0 10px; }
    .row, .head { display: grid; grid-template-columns: 1.6fr 1fr 1.1fr .8fr .55fr 28px; gap: 6px; align-items: end; }
    .row .x { background: none; border: 0; color: #93a1b5; font-size: 18px; cursor: pointer; padding: 6px 0; }
    .row .x:hover { color: #f87171; }
    .btn { border: 0; border-radius: 10px; padding: 10px 14px; font-size: 13px; font-weight: 700; cursor: pointer; background: #1f2a3a; color: #e8edf5; }
    .btn:hover { filter: brightness(1.15); }
    .btn.go { background: #16a34a; color: #fff; } .btn.ghost { background: transparent; border: 1px solid #2c3a50; }
    .btn.sm { padding: 7px 10px; font-size: 12px; }
    .bar { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; } .grow { flex: 1; }
    .total { display:flex; justify-content: space-between; align-items: center; background: #0b1119; border: 1px solid #1f2a3a; border-radius: 12px; padding: 10px 14px; margin: 6px 0 14px; font-size: 13px; color: #b7c3d4; }
    .total b { color: #fff; font-size: 16px; }
    .hint { font-size: 12px; color: #93a1b5; } .hint b { color: #e8edf5; }
    .chk { display:flex; align-items:center; gap: 6px; font-size: 12px; color: #b7c3d4; } .chk input { width: auto; }
    .err { color: #f87171; font-size: 12px; min-height: 16px; }

    /* corner cards: start prompt and notices */
    .corner { position: fixed; top: 76px; right: 20px; width: 290px; pointer-events: auto; background: #0f1620f2; color: #e8edf5;
      border: 1px solid #2c3a50; border-radius: 16px; padding: 14px; box-shadow: 0 10px 30px rgba(0,0,0,.45); }
    .corner h3 { margin: 0 0 6px; font-size: 15px; } .corner p { margin: 0 0 10px; font-size: 12px; color: #b7c3d4; }
    .corner .cnt { display:flex; align-items:center; gap: 8px; margin: 0 0 10px; font-size: 12px; color: #b7c3d4; }
    .corner .cnt input { width: 64px; text-align: center; }
    .corner .btn { width: 100%; margin-top: 6px; }
    .corner .two { display: flex; gap: 6px; } .corner .two .btn { flex: 1; }
    .notice { top: auto; bottom: 96px; width: 300px; padding: 10px 12px; }
    .notice p { margin: 0 0 8px; }

    /* live counter */
    .counter { position: fixed; top: 76px; right: 20px; pointer-events: auto; background: #0f1620ee; color: #fff; border: 2px solid #16a34a;
      border-radius: 16px; padding: 10px 14px; min-width: 210px; box-shadow: 0 10px 30px rgba(0,0,0,.45); cursor: grab; user-select: none; }
    .counter.amber { border-color: #f59e0b; } .counter.red { border-color: #ef4444; box-shadow: 0 0 0 4px rgba(239,68,68,.18), 0 10px 30px rgba(0,0,0,.45); }
    .counter .amt { font-size: 30px; font-weight: 800; letter-spacing: -.02em; line-height: 1.1; font-variant-numeric: tabular-nums; color: #4ade80; }
    .counter.amber .amt { color: #fbbf24; } .counter.red .amt { color: #f87171; }
    .counter .meta { font-size: 12px; color: #b7c3d4; margin-top: 2px; font-variant-numeric: tabular-nums; }
    .counter .tools { display: flex; gap: 6px; margin-top: 8px; }
    .counter .tools button { flex: 1; border: 0; border-radius: 8px; padding: 6px 0; font-size: 12px; font-weight: 700; cursor: pointer; background: #1f2a3a; color: #e8edf5; }
    .counter .tools button.end { background: #7f1d1d; }
    .counter.paused .amt { opacity: .55; }
    .counter .lbl { font-size: 10px; text-transform: uppercase; letter-spacing: .1em; color: #93a1b5; }

    /* end card */
    .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 4px 0 14px; }
    .stat { background: #0b1119; border: 1px solid #1f2a3a; border-radius: 12px; padding: 10px; }
    .stat b { display:block; font-size: 18px; color: #fff; } .stat span { font-size: 11px; color: #93a1b5; text-transform: uppercase; letter-spacing: .05em; }
    .q { margin: 0 0 12px; } .q p { margin: 0 0 6px; font-size: 14px; font-weight: 600; }
    .opts { display: flex; flex-wrap: wrap; gap: 6px; }
    .opt { border: 1px solid #2c3a50; background: #18212e; color: #d6deea; border-radius: 999px; padding: 7px 14px; font-size: 13px; cursor: pointer; }
    .opt.on { background: #16a34a; border-color: #16a34a; color: #fff; font-weight: 700; }
    .detail { border-top: 1px solid #1f2a3a; margin-top: 4px; padding-top: 10px; }
    .detail .q p { font-size: 13px; } .detail .opt { padding: 5px 11px; font-size: 12px; }
    .link { background: none; border: 0; color: #60a5fa; font-size: 12px; cursor: pointer; padding: 0; }
    .verdict { border-radius: 14px; padding: 14px 16px; margin: 4px 0 10px; color: #fff; }
    .verdict .v { font-size: 22px; font-weight: 800; } .verdict p { margin: 4px 0 0; font-size: 13px; opacity: .92; }
    .meter { height: 10px; border-radius: 999px; background: #1f2a3a; overflow: hidden; margin: 6px 0 4px; }
    .meter i { display: block; height: 100%; border-radius: 999px; }
    .scale { display:flex; justify-content: space-between; font-size: 10px; color: #93a1b5; }
    .compare { display:grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin: 10px 0 10px; }
    .tips { margin: 0 0 10px; padding: 0; list-style: none; }
    .tips li { font-size: 12.5px; color: #d6deea; background: #0b1119; border-left: 3px solid #60a5fa; border-radius: 6px; padding: 7px 10px; margin: 0 0 6px; }
    .waiting { font-size: 12px; color: #93a1b5; margin: 2px 0 10px; }
  </style><div id="layer"></div>`;
  const layer = root.getElementById("layer");
  // attach to <html>, not <body>, and re-attach if the page ever drops it
  const attach = () => { if (!host.isConnected) document.documentElement.appendChild(host); };
  attach();

  const h = html => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let modal = null, corner = null, notice = null;
  function closeModal() { if (modal) { modal.remove(); modal = null; } }
  function openModal(el) { closeModal(); attach(); modal = el; layer.appendChild(el); }
  function closeCorner() { if (corner) { corner.remove(); corner = null; } }
  function closeNotice() { if (notice) { notice.remove(); notice = null; } }

  // ---------- Meet detection ----------
  const meetingCode = () => (location.pathname.match(/^\/([a-z]{3,4}-[a-z]{3,4}-[a-z]{3,4})(?:$|[/?#])/i) || [])[1] || null;
  const inCall = () => !!document.querySelector('[aria-label*="Leave call" i], [data-tooltip*="Leave call" i]');
  // The number Meet shows on its People button (you included). Only the number is read, never names.
  function meetPeopleCount() {
    const cands = document.querySelectorAll('[aria-label*="participant" i], [aria-label*="Show everyone" i], [aria-label*="People" i]');
    for (const el of cands) {
      const m = ((el.textContent || "") + " " + (el.getAttribute("aria-label") || "")).match(/\b(\d{1,3})\b/);
      if (m && +m[1] > 0 && +m[1] < 500) return +m[1];
    }
    return 0;
  }
  const quickRoster = n => [{ title: "Attendee (average pay)", level: "custom", pay: Number(settings.avgSalary) || MCC.DEFAULT_AVG, payType: "year", count: Math.max(1, n || 1) }];

  // ---------- cost bookkeeping ----------
  const rate = () => live ? MCC.costPerHour(live.roster, settings) : 0;          // $ per hour right now
  const elapsedMs = () => !live ? 0 : (live.pausedAt || Date.now()) - live.startedAt - live.pausedMs;
  const costNow = () => !live ? 0 : live.acc + (live.pausedAt ? 0 : rate() * (Date.now() - live.lastAt) / 3600000);
  function settle() { if (live && !live.pausedAt) { const now = Date.now(); live.acc += rate() * (now - live.lastAt) / 3600000; live.lastAt = now; } }
  function save() { if (live) store.set({ ["mccLive:" + live.key]: live }); }
  function remember() {
    if (!live || !live.code) return;
    byCode[live.code] = { roster: live.roster, name: live.name, quick: live.quick || false, at: Date.now() };
    store.set({ mccByCode: byCode });
  }
  function setRoster(roster, quick) {
    settle(); live.roster = roster; live.quick = quick || false; save(); remember(); render();
  }

  function startMeeting(roster, name, quick) {
    const now = Date.now(), code = ON_MEET ? meetingCode() : null;
    live = { key: code || "manual:" + location.host, code, name: name || "", roster, quick: quick || false,
      startedAt: now, pausedAt: 0, pausedMs: 0, acc: 0, lastAt: now };
    lastRoster = roster; store.set({ mccLastRoster: roster });
    save(); remember(); closeCorner(); showCounter();
  }

  // ---------- new meeting: corner card ----------
  function showStartCard() {
    closeCorner();
    const n = (ON_MEET && meetPeopleCount()) || 2;
    const card = h(`<div class="corner">
      <h3>💸 Track what this meeting costs?</h3>
      <p>${ON_MEET && meetPeopleCount() ? `Meet shows <b>${n}</b> people.` : "How many people are in it?"} Start now at an average salary of ${MCC.money(settings.avgSalary).replace(/\.00$/, "")}, or add their roles for a sharper number.</p>
      <div class="cnt">People <input type="number" class="n" min="1" max="500" value="${n}"> <span class="est"></span></div>
      <button class="btn go quick">Start counting</button>
      <div class="two"><button class="btn ghost sm roles">Add roles</button><button class="btn ghost sm later">Not now</button></div>
    </div>`);
    const nIn = card.querySelector(".n");
    const est = () => { card.querySelector(".est").textContent = `≈ ${MCC.money(MCC.costPerHour(quickRoster(+nIn.value), settings) / 60)}/min`; };
    nIn.addEventListener("input", est); est();
    card.querySelector(".quick").addEventListener("click", () => {
      const typed = Math.max(1, +nIn.value || 1);
      // follow Meet's head count from here on, unless the person typed a different number
      const meetN = ON_MEET ? meetPeopleCount() : 0;
      startMeeting(quickRoster(typed), "", meetN && typed === meetN ? true : "fixed");
    });
    card.querySelector(".roles").addEventListener("click", () => { closeCorner(); showRoster({ count: +nIn.value }); });
    card.querySelector(".later").addEventListener("click", () => { closeCorner(); dismissed = meetingCode() || "manual"; });
    corner = card; attach(); layer.appendChild(card);
  }

  // recurring meeting: started automatically, small notice with an undo
  function showRecurringNotice(prev) {
    closeNotice();
    const card = h(`<div class="corner notice">
      <p>Same people as last time${prev.name ? ` (<b>${esc(prev.name)}</b>)` : ""}: ${prev.quick === true ? "following Meet's head count" : `${MCC.people(prev.roster)} people`} at ${MCC.money(rate() / 60)}/min.</p>
      <div class="two"><button class="btn ghost sm edit">Edit people</button><button class="btn ghost sm stop">Don't track this one</button></div>
    </div>`);
    card.querySelector(".edit").addEventListener("click", () => { closeNotice(); showRoster(); });
    card.querySelector(".stop").addEventListener("click", () => { closeNotice(); discardMeeting(); dismissed = meetingCode(); });
    notice = card; attach(); layer.appendChild(card);
    setTimeout(() => { if (notice === card) closeNotice(); }, 15000);
  }

  // ---------- full roster (Add roles / Edit people) ----------
  function rowEl(r) {
    const el = h(`<div class="row">
      <div><input class="title" placeholder="Job title, e.g. Senior Engineer" value="${esc(r.title)}"></div>
      <div><select class="level">${MCC.LEVELS.map(l => `<option value="${l.id}" ${l.id === r.level ? "selected" : ""}>${l.label}</option>`).join("")}</select></div>
      <div><input class="pay" type="number" min="0" step="1" value="${esc(r.pay)}"></div>
      <div><select class="ptype"><option value="year" ${r.payType !== "hour" ? "selected" : ""}>/ year</option><option value="hour" ${r.payType === "hour" ? "selected" : ""}>/ hour</option></select></div>
      <div><input class="count" type="number" min="1" max="500" value="${esc(r.count || 1)}" title="How many people with this title"></div>
      <button class="x" title="Remove">×</button></div>`);
    const title = el.querySelector(".title"), level = el.querySelector(".level"), pay = el.querySelector(".pay"), ptype = el.querySelector(".ptype");
    let payTouched = !!r.payTouched;
    const applyLevel = () => { const L = MCC.levelById(level.value); if (L.salary && !payTouched) { ptype.value = "year"; pay.value = L.salary; } };
    title.addEventListener("input", () => { if (!el.dataset.levelPicked) { level.value = MCC.guessLevel(title.value); applyLevel(); } });
    level.addEventListener("change", () => { el.dataset.levelPicked = "1"; payTouched = false; applyLevel(); });
    pay.addEventListener("input", () => { payTouched = true; if (level.value !== "custom") level.value = "custom"; el.dataset.levelPicked = "1"; });
    el.querySelector(".x").addEventListener("click", () => { const p = el.parentNode; el.remove(); p && p.dispatchEvent(new Event("rowchange", { bubbles: true })); });
    ["input", "change"].forEach(ev => el.addEventListener(ev, () => el.dispatchEvent(new Event("rowchange", { bubbles: true }))));
    if (r.levelPicked || r.level === "custom") el.dataset.levelPicked = "1";
    return el;
  }
  const blankRow = () => ({ title: "", level: "mid", pay: MCC.levelById("mid").salary, payType: "year", count: 1 });
  function readRows(card) {
    return Array.from(card.querySelectorAll(".row")).map(el => ({
      title: el.querySelector(".title").value.trim(), level: el.querySelector(".level").value,
      pay: Number(el.querySelector(".pay").value) || 0, payType: el.querySelector(".ptype").value,
      count: Math.max(1, Math.round(Number(el.querySelector(".count").value) || 1)), levelPicked: !!el.dataset.levelPicked
    }));
  }

  function showRoster(opts) {
    const editing = !!live;
    const start = editing ? live.roster : null;
    const names = Object.keys(savedRosters);
    const card = h(`<div class="scrim"><div class="card">
      <h2>${editing ? "Edit people" : "💸 Who's in this meeting?"}</h2>
      <p class="sub">Add job titles and salaries (or hourly rates). Group people with the same role using the count. ${editing ? "The new rate applies from now on." : ""} Salaries stay on this computer.</p>
      <div class="bar" style="margin-bottom:8px">
        <div class="grow"><label class="small">Meeting name (optional)</label><input class="mname" placeholder="Weekly sync" value="${esc((live && live.name) || "")}"></div>
        ${names.length || lastRoster ? `<div><label class="small">Load people</label><select class="load"><option value="">Choose…</option>${lastRoster ? '<option value="__last">Last meeting</option>' : ""}${names.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join("")}</select></div>` : ""}
      </div>
      <div class="head"><label class="small">Job title</label><label class="small">Level</label><label class="small">Salary</label><label class="small">Per</label><label class="small">Count</label><span></span></div>
      <div class="rows"></div>
      <div class="bar"><button class="btn ghost sm add">+ Add a role</button>${ON_MEET && meetPeopleCount() ? `<span class="hint">Meet shows <b>${meetPeopleCount()}</b> people.</span>` : ""}</div>
      <div class="total"><span><span class="ppl">0</span> people · <span class="rate">$0</span>/hour</span><span>Costs <b class="permin">$0.00</b> per minute</span></div>
      <div class="bar">
        <label class="chk"><input type="checkbox" class="loaded" ${settings.loaded ? "checked" : ""}> Include benefits and overhead (x${MCC.LOADED_MULTIPLIER})</label>
        <span class="grow"></span>
        <button class="btn ghost save">Save list</button>
        <button class="btn ghost skip">Cancel</button>
        <button class="btn go startb">${editing ? "Update" : "Start counting"}</button>
      </div>
      <div class="err"></div>
    </div></div>`);
    const rows = card.querySelector(".rows");
    const recalc = () => {
      const roster = readRows(card), s = Object.assign({}, settings, { loaded: card.querySelector(".loaded").checked });
      card.querySelector(".ppl").textContent = MCC.people(roster);
      card.querySelector(".rate").textContent = MCC.money(MCC.costPerHour(roster, s));
      card.querySelector(".permin").textContent = MCC.money(MCC.costPerHour(roster, s) / 60);
    };
    const fill = list => { rows.innerHTML = ""; (list && list.length ? list : [Object.assign(blankRow(), { count: (opts && opts.count) || 1 })]).forEach(r => rows.appendChild(rowEl(r))); recalc(); };
    rows.addEventListener("rowchange", recalc);
    card.querySelector(".loaded").addEventListener("change", recalc);
    card.querySelector(".add").addEventListener("click", () => { rows.appendChild(rowEl(blankRow())); recalc(); rows.lastElementChild.querySelector(".title").focus(); });
    const load = card.querySelector(".load");
    if (load) load.addEventListener("change", () => {
      if (load.value === "__last") fill(lastRoster);
      else if (savedRosters[load.value]) { fill(savedRosters[load.value]); if (!card.querySelector(".mname").value) card.querySelector(".mname").value = load.value; }
    });
    const err = card.querySelector(".err");
    function valid(roster) {
      err.style.color = "";
      if (!roster.length) { err.textContent = "Add at least one person."; return null; }
      if (roster.some(r => !(r.pay > 0))) { err.textContent = "Every row needs a salary or hourly rate."; return null; }
      err.textContent = "";
      return roster.map(r => Object.assign({}, r, { title: r.title || MCC.levelById(r.level).label }));
    }
    card.querySelector(".save").addEventListener("click", () => {
      const roster = valid(readRows(card)); if (!roster) return;
      const name = card.querySelector(".mname").value.trim();
      if (!name) { err.textContent = "Type a meeting name above, then Save list."; return; }
      savedRosters[name] = roster; store.set({ mccRosters: savedRosters });
      err.style.color = "#4ade80"; err.textContent = `Saved as "${name}".`;
    });
    card.querySelector(".skip").addEventListener("click", () => { closeModal(); if (!editing && ON_MEET && inCall()) showStartCard(); });
    card.querySelector(".startb").addEventListener("click", () => {
      const roster = valid(readRows(card)); if (!roster) return;
      if (card.querySelector(".loaded").checked !== settings.loaded) { settle(); settings.loaded = card.querySelector(".loaded").checked; store.set({ mccSettings: settings }); }
      lastRoster = roster; store.set({ mccLastRoster: roster });
      const name = card.querySelector(".mname").value.trim();
      closeModal();
      if (editing) { live.name = name; setRoster(roster, false); return; }
      startMeeting(roster, name, false);
    });
    fill(start);
    openModal(card);
    setTimeout(() => { const t = card.querySelector(".title"); if (t && !t.value) t.focus(); }, 50);
  }

  // ---------- live counter ----------
  let counter = null;
  function showCounter() {
    if (!counter) {
      counter = h(`<div class="counter" title="Drag to move">
        <div class="lbl">This meeting has cost</div>
        <div class="amt">$0.00</div>
        <div class="meta"></div>
        <div class="tools"><button class="pause">Pause</button><button class="edit">People</button><button class="end">End</button></div>
      </div>`);
      attach(); layer.appendChild(counter);
      counter.querySelector(".pause").addEventListener("click", togglePause);
      counter.querySelector(".edit").addEventListener("click", () => { closeNotice(); showRoster(); });
      counter.querySelector(".end").addEventListener("click", () => endMeeting());
      drag(counter);
      store.get("mccCounterPos").then(r => { const p = r.mccCounterPos; if (p && counter) place(p.x, p.y); });
    }
    clearInterval(tick);
    tick = setInterval(render, 250);
    render();
  }
  function render() {
    if (!counter || !live) return;
    const cost = costNow();
    counter.querySelector(".amt").textContent = MCC.money(cost);
    counter.querySelector(".meta").textContent = `${MCC.duration(elapsedMs())} · ${MCC.money(rate() / 60)}/min · ${MCC.people(live.roster)} people`;
    counter.classList.toggle("amber", cost >= MCC.AMBER_AT && cost < MCC.RED_AT);
    counter.classList.toggle("red", cost >= MCC.RED_AT);
    counter.classList.toggle("paused", !!live.pausedAt);
    counter.querySelector(".pause").textContent = live.pausedAt ? "Resume" : "Pause";
  }
  function togglePause() {
    if (!live) return;
    if (live.pausedAt) { const now = Date.now(); live.pausedMs += now - live.pausedAt; live.pausedAt = 0; live.lastAt = now; }
    else { settle(); live.pausedAt = Date.now(); }
    save(); render();
  }
  function hideCounter() { clearInterval(tick); tick = null; if (counter) { counter.remove(); counter = null; } }
  function discardMeeting() { if (!live) return; store.remove("mccLive:" + live.key); live = null; hideCounter(); }

  function place(x, y) {
    const w = counter.offsetWidth || 220, hgt = counter.offsetHeight || 110;
    x = Math.max(4, Math.min(window.innerWidth - w - 4, x)); y = Math.max(4, Math.min(window.innerHeight - hgt - 4, y));
    counter.style.left = x + "px"; counter.style.top = y + "px"; counter.style.right = "auto";
  }
  function drag(el) {
    let sx, sy, ox, oy, moving = false;
    el.addEventListener("pointerdown", e => {
      if (e.target.closest("button")) return;
      moving = true; el.setPointerCapture(e.pointerId); el.style.cursor = "grabbing";
      const r = el.getBoundingClientRect(); sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
    });
    el.addEventListener("pointermove", e => { if (moving) place(ox + e.clientX - sx, oy + e.clientY - sy); });
    el.addEventListener("pointerup", () => {
      if (!moving) return; moving = false; el.style.cursor = "";
      const r = el.getBoundingClientRect(); store.set({ mccCounterPos: { x: r.left, y: r.top } });
    });
  }

  // ---------- end of meeting: one card, two taps ----------
  function endMeeting() {
    if (!live) return;
    if (live.pausedAt) { live.pausedMs += Date.now() - live.pausedAt; live.pausedAt = 0; live.lastAt = Date.now(); }
    settle();
    const m = {
      id: Date.now(), name: live.name, roster: live.roster, ms: elapsedMs(), cost: live.acc,
      perHour: rate(), people: MCC.people(live.roster), email: MCC.emailCost(live.roster, settings),
      endedAt: Date.now(), platform: ON_MEET ? "Google Meet" : location.host,
      answers: {}, type: MCC.guessType(live.name)
    };
    store.remove("mccLive:" + live.key);
    live = null; hideCounter(); closeNotice();
    record(m);                       // saved right away, so closing the tab still keeps the meeting
    showEndCard(m);
  }

  function record(m) {
    store.get("mccHistory").then(r => {
      const list = Array.isArray(r.mccHistory) ? r.mccHistory : [];
      const item = { id: m.id, at: m.endedAt, name: m.name, minutes: Math.round(m.ms / 60000), cost: Math.round(m.cost * 100) / 100,
        people: m.people, score: m.verdict ? m.score : null, verdict: m.verdict ? m.verdict.id : null, type: m.type || null, platform: m.platform };
      const i = list.findIndex(x => x.id === m.id);
      if (i >= 0) list[i] = item; else list.unshift(item);
      store.set({ mccHistory: list.slice(0, 300) });
    });
  }

  function chips(id, answers, list) {
    return `<div class="opts" data-q="${id}">${list.map(a => `<button class="opt ${answers[id] === a[0] ? "on" : ""}" data-a="${a[0]}">${a[1]}</button>`).join("")}</div>`;
  }

  function showEndCard(m) {
    const A = m.answers;
    const typeLabel = (MCC.TYPES.find(t => t.id === m.type) || {}).label;
    const card = h(`<div class="scrim"><div class="card">
      <h2>Meeting over${m.name ? `: ${esc(m.name)}` : ""}</h2>
      <div class="stats">
        <div class="stat"><b>${MCC.money(m.cost)}</b><span>Total cost</span></div>
        <div class="stat"><b>${MCC.duration(m.ms)}</b><span>Duration</span></div>
        <div class="stat"><b>${MCC.money(m.perHour / 60)}</b><span>Per minute</span></div>
        <div class="stat"><b>${m.people}</b><span>People</span></div></div>
      ${MCC.MAIN.map(q => `<div class="q"><p>${q.q}</p>${chips(q.id, A, q.a)}</div>`).join("")}
      <div class="result"><p class="waiting">Tap both answers to see the verdict.</p></div>
      <button class="link more">+ Add detail (optional)${typeLabel ? `: looks like a ${typeLabel.toLowerCase()}` : ""}</button>
      <div class="detail" hidden>
        <div class="q"><p>What kind of meeting was it?</p>${chips("type", { type: m.type }, MCC.TYPES.map(t => [t.id, t.label]))}</div>
        ${MCC.DETAIL.map(q => `<div class="q"><p>${q.q}</p>${chips(q.id, A, q.a)}</div>`).join("")}
      </div>
      <div class="bar" style="margin-top:12px"><span class="grow"></span><button class="btn go done">Done</button></div>
    </div></div>`);
    const more = card.querySelector(".more"), detail = card.querySelector(".detail");
    more.addEventListener("click", () => { detail.hidden = !detail.hidden; more.textContent = detail.hidden ? "+ Add detail (optional)" : "− Hide detail"; });
    card.querySelectorAll(".opts").forEach(group => group.addEventListener("click", e => {
      const b = e.target.closest(".opt"); if (!b) return;
      const q = group.dataset.q, on = !b.classList.contains("on") || MCC.MAIN.some(x => x.id === q);
      group.querySelectorAll(".opt").forEach(x => x.classList.toggle("on", on && x === b));
      if (q === "type") m.type = on ? b.dataset.a : null;
      else if (on) A[q] = b.dataset.a; else delete A[q];
      update();
    }));
    function update() {
      const res = MCC.verdictOf(A);
      if (!res) return;
      m.score = res.score; m.verdict = res.verdict;
      const v = m.verdict, saved = Math.max(0, m.cost - m.email), tips = MCC.tips(m);
      card.querySelector(".result").innerHTML = `
        <div class="verdict" style="background:${v.color}"><div class="v">${v.emoji} ${v.label}</div><p>${v.line}</p></div>
        <label class="small">Meeting value score: ${m.score} / 100</label>
        <div class="meter"><i style="width:${Math.max(3, m.score)}%;background:${v.color}"></i></div>
        <div class="scale"><span>Email (0 to 34)</span><span>Slack (35 to 59)</span><span>Meeting (60+)</span></div>
        <div class="compare">
          <div class="stat"><b>${MCC.money(m.cost)}</b><span>This meeting cost</span></div>
          <div class="stat"><b>${MCC.money(m.email)}</b><span>As an email</span></div>
          <div class="stat"><b style="color:${v.id === "meeting" ? "#fff" : "#4ade80"}">${MCC.money(saved)}</b><span>${v.id === "meeting" ? "Premium for meeting live" : "Could have saved"}</span></div>
        </div>
        ${tips.length ? `<ul class="tips">${tips.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
        <div class="bar"><button class="btn ghost sm png">Download share card</button><button class="btn ghost sm copy">Copy card</button><button class="btn ghost sm mail">Email scorecard</button></div>
        <div class="err"></div>`;
      wireShare(card, m, tips);
      record(m);
    }
    card.querySelector(".done").addEventListener("click", () => { record(m); closeModal(); });
    openModal(card);
  }

  function wireShare(card, m, tips) {
    const v = m.verdict, msg = card.querySelector(".result .err");
    card.querySelector(".png").addEventListener("click", () => {
      const a = document.createElement("a");
      a.href = shareCard(m).toDataURL("image/png");
      a.download = `meeting-cost-${new Date(m.endedAt).toISOString().slice(0, 10)}.png`;
      a.click();
    });
    card.querySelector(".copy").addEventListener("click", () => {
      shareCard(m).toBlob(async blob => {
        try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); msg.style.color = "#4ade80"; msg.textContent = "Card copied. Paste it into Slack, LinkedIn or an email."; }
        catch (e) { msg.style.color = ""; msg.textContent = "This page blocked copying. Use Download instead."; }
      });
    });
    card.querySelector(".mail").addEventListener("click", () => {
      const subj = `Meeting scorecard: ${MCC.money(m.cost)}, ${v.label.toLowerCase()}`;
      const body = [
        `${m.name || "Meeting"} (${new Date(m.endedAt).toLocaleDateString()})`, "",
        `Verdict: ${v.label} (score ${m.score}/100)`,
        `Cost: ${MCC.money(m.cost)} over ${MCC.duration(m.ms)} with ${m.people} people (${MCC.money(m.perHour / 60)} per minute)`,
        `As an email it would have cost about ${MCC.money(m.email)}.`,
        ...(tips.length ? ["", "Next time:", ...tips.map(t => "  " + t)] : []), "",
        "Attendees:", ...m.roster.map(r => `  ${r.count} x ${r.title}`), "",
        "Calculated with Meeting Cost Calculator."
      ].join("\n");
      window.open(`mailto:?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(body)}`, "_blank");
    });
  }

  // 1200 x 630 PNG, the size LinkedIn and Slack previews use
  function shareCard(m) {
    const v = m.verdict, c = document.createElement("canvas"); c.width = 1200; c.height = 630;
    const g = c.getContext("2d");
    const font = (w, s) => `${w} ${s}px Inter, "Segoe UI", Helvetica, Arial, sans-serif`;
    g.fillStyle = "#0b1119"; g.fillRect(0, 0, 1200, 630);
    g.fillStyle = v.color; g.fillRect(0, 0, 1200, 14);
    g.fillStyle = "#93a1b5"; g.font = font(600, 30); g.fillText("THIS MEETING COST", 70, 110);
    g.fillStyle = "#ffffff"; g.font = font(800, 150); g.fillText(MCC.money(m.cost), 62, 250);
    g.fillStyle = "#b7c3d4"; g.font = font(500, 34);
    g.fillText(`${MCC.duration(m.ms)}  ·  ${m.people} people  ·  ${MCC.money(m.perHour / 60)} per minute`, 70, 315);
    g.font = font(800, 52);
    const w = g.measureText(v.label).width + 80;
    g.fillStyle = v.color; roundRect(g, 70, 370, w, 92, 46); g.fill();
    g.fillStyle = "#fff"; g.fillText(v.label, 110, 433);
    g.fillStyle = "#1f2a3a"; roundRect(g, 70, 505, 700, 22, 11); g.fill();
    g.fillStyle = v.color; roundRect(g, 70, 505, Math.max(22, 7 * m.score), 22, 11); g.fill();
    g.fillStyle = "#93a1b5"; g.font = font(600, 26); g.fillText(`Value score ${m.score}/100`, 790, 525);
    g.fillStyle = "#4ade80"; g.font = font(700, 30);
    if (v.id !== "meeting") g.fillText(`An email would have cost ${MCC.money(m.email)}`, 70, 585);
    g.fillStyle = "#5b6a80"; g.font = font(500, 22); g.fillText("Meeting Cost Calculator", 900, 595);
    return c;
  }
  function roundRect(g, x, y, w, hh, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + hh, r); g.arcTo(x + w, y + hh, x, y + hh, r); g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

  // ---------- watching Meet ----------
  let wasInCall = false, leftSince = 0, dismissed = null;
  function onCallStart(code) {
    store.get("mccLive:" + code).then(r => {
      const saved = r["mccLive:" + code];
      if (saved && Date.now() - saved.startedAt < 8 * 3600000) { live = Object.assign({ acc: 0, lastAt: Date.now() }, saved); showCounter(); return; }   // page reloaded mid call
      if (dismissed === code) return;
      const prev = byCode[code];
      if (prev && prev.roster && prev.roster.length) {
        // recurring meeting: same link as before, start right away with the same people
        // quick = true: follow Meet's head count; "fixed": the number typed last time; false: the full roles list
        const roster = prev.quick === true ? quickRoster(meetPeopleCount() || MCC.people(prev.roster)) : prev.roster;
        startMeeting(roster, prev.name, prev.quick);
        showRecurringNotice(prev);
      } else if (settings.autoPrompt && !modal) showStartCard();
    });
  }
  function watch() {
    attach();
    if (!ON_MEET) return;
    const code = meetingCode(), now = inCall();
    if (now && code) {
      leftSince = 0;
      if (!wasInCall) { wasInCall = true; if (!live) onCallStart(code); }
      // quick mode follows Meet's head count as people join and leave
      if (live && live.quick === true) {
        const n = meetPeopleCount();
        if (n > 0 && n !== MCC.people(live.roster)) setRoster(quickRoster(n), true);
      }
    } else if (wasInCall) {
      // the Leave button is gone: wait 3 seconds so a brief UI change doesn't end the meeting
      if (!leftSince) leftSince = Date.now();
      else if (Date.now() - leftSince > 3000) {
        wasInCall = false; leftSince = 0;
        closeCorner(); closeNotice();
        if (live) endMeeting();
      }
    }
  }

  // ---------- messages from the toolbar popup ----------
  try {
    chrome.runtime.onMessage.addListener((msg, sender, reply) => {
      if (msg && msg.type === "mcc-status") reply({ live: !!live, cost: costNow(), onMeet: ON_MEET, inCall: ON_MEET && inCall() });
      else if (msg && msg.type === "mcc-start") { if (live) showCounter(); else { dismissed = null; showStartCard(); } reply({ ok: true }); }
      else if (msg && msg.type === "mcc-end") { endMeeting(); reply({ ok: true }); }
      return false;
    });
  } catch (e) { /* not in an extension context */ }

  store.get(["mccSettings", "mccLastRoster", "mccRosters", "mccByCode"]).then(r => {
    Object.assign(settings, r.mccSettings || {});
    lastRoster = r.mccLastRoster || null;
    savedRosters = r.mccRosters || {};
    byCode = r.mccByCode || {};
    if (ON_MEET) { setInterval(watch, 1000); watch(); }
  });
  try {
    chrome.storage.onChanged.addListener(ch => {
      if (ch.mccSettings) { settle(); Object.assign(settings, ch.mccSettings.newValue || {}); render(); }
      if (ch.mccRosters) savedRosters = ch.mccRosters.newValue || {};
      if (ch.mccByCode) byCode = ch.mccByCode.newValue || {};
    });
  } catch (e) { /* ignore */ }
})();
