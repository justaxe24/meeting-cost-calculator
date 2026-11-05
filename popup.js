/* global chrome, MCC */
const $ = id => document.getElementById(id);
let tab = null;

function send(msg) {
  return new Promise(res => {
    if (!tab) return res(null);
    chrome.tabs.sendMessage(tab.id, msg, r => res(chrome.runtime.lastError ? null : r));
  });
}

async function ensureScript() {
  if (await send({ type: "mcc-status" })) return true;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["roles.js", "content.js"] });
    return true;
  } catch (e) { return false; }
}

async function refreshStatus() {
  const s = await send({ type: "mcc-status" });
  if (s && s.live) {
    $("status").innerHTML = `Live meeting: <b>${MCC.money(s.cost)}</b>`;
    $("start").textContent = "End this meeting and get the verdict";
    $("start").dataset.mode = "end";
  } else if (s && s.onMeet) {
    $("status").textContent = s.inCall ? "In a Google Meet call. Click below to start tracking it." : "Google Meet: tracking starts when you join a call.";
    $("start").dataset.mode = "start";
  } else {
    $("status").textContent = "Any other meeting (Zoom, Teams, in person): start a timer on this tab.";
    $("start").dataset.mode = "start";
  }
}

$("start").addEventListener("click", async () => {
  if (!tab || /^(chrome|edge|about|chrome-extension):/.test(tab.url || "")) {
    $("status").textContent = "Open a normal web page tab first (Chrome's own pages can't show the counter).";
    return;
  }
  if ($("start").dataset.mode === "end") { await send({ type: "mcc-end" }); window.close(); return; }
  if (!(await ensureScript())) { $("status").textContent = "This page doesn't allow the counter. Try another tab."; return; }
  await send({ type: "mcc-start" });
  window.close();
});

function renderHistory(list) {
  const weekAgo = Date.now() - 7 * 864e5;
  const wk = list.filter(m => m.at >= weekAgo);
  { const t = wk.reduce((s, m) => s + (m.cost || 0), 0); $("wkCost").textContent = t >= 100 ? "$" + Math.round(t).toLocaleString("en-US") : MCC.money(t); }
  $("wkCount").textContent = wk.length;
  $("wkEmail").textContent = wk.filter(m => m.verdict === "email").length;
  const label = { meeting: "Meeting", slack: "Slack", email: "Email" };
  $("list").innerHTML = list.length ? list.slice(0, 6).map(m => `<div class="item">
      <span class="n">${(m.name || "Meeting").replace(/</g, "&lt;")} · ${new Date(m.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · ${m.minutes}m</span>
      <b>${MCC.money(m.cost)}</b><span class="pill p-${m.verdict || "none"}">${label[m.verdict] || "No verdict"}</span></div>`).join("")
    : '<p class="empty">No meetings yet.</p>';
}

$("export").addEventListener("click", async () => {
  const r = await chrome.storage.local.get("mccHistory");
  const list = r.mccHistory || [];
  const rows = [["date", "name", "minutes", "people", "cost_usd", "type", "score", "verdict", "platform"]]
    .concat(list.map(m => [new Date(m.at).toISOString(), m.name || "", m.minutes, m.people, m.cost, m.type || "", m.score ?? "", m.verdict || "", m.platform || ""]));
  const csv = rows.map(r => r.map(v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "meeting-costs.csv"; a.click();
});

(async () => {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const r = await chrome.storage.local.get(["mccSettings", "mccHistory"]);
  const s = Object.assign({ loaded: false, autoPrompt: true, avgSalary: MCC.DEFAULT_AVG }, r.mccSettings || {});
  $("autoPrompt").checked = s.autoPrompt; $("loaded").checked = s.loaded; $("avgSalary").value = s.avgSalary;
  $("avgSalary").addEventListener("change", () => {
    const v = Math.round(Number($("avgSalary").value));
    if (v >= 10000) { s.avgSalary = v; chrome.storage.local.set({ mccSettings: s }); } else $("avgSalary").value = s.avgSalary;
  });
  $("forget").addEventListener("click", async () => {
    await chrome.storage.local.remove("mccByCode");
    $("note").textContent = "Done. Every Meet link will ask again next time.";
  });
  ["autoPrompt", "loaded"].forEach(id => $(id).addEventListener("change", () => {
    s[id] = $(id).checked; chrome.storage.local.set({ mccSettings: s });
  }));
  renderHistory(r.mccHistory || []);
  refreshStatus();
})();
