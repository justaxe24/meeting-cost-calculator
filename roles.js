// Meeting Cost Calculator: shared rules (roles, cost math, scoring). Used by the page script and the popup.
/* exported MCC */
var MCC = (function () {
  const HOURS_PER_YEAR = 2080;          // 40 h x 52 weeks: annual salary to hourly
  const LOADED_MULTIPLIER = 1.3;        // optional: benefits, taxes and overhead on top of salary
  const AMBER_AT = 150, RED_AT = 500;   // counter color thresholds ($)
  const DEFAULT_AVG = 110000;           // average salary for quick start (changeable in the popup)

  // Five presets, plus Custom (whatever salary is typed)
  const LEVELS = [
    { id: "junior",   label: "Junior",   salary: 65000 },
    { id: "mid",      label: "Mid",      salary: 95000 },
    { id: "senior",   label: "Senior",   salary: 135000 },
    { id: "manager",  label: "Manager",  salary: 150000 },
    { id: "director", label: "Director", salary: 190000 },
    { id: "custom",   label: "Custom",   salary: null }
  ];
  const levelById = id => LEVELS.find(l => l.id === id) || LEVELS[1];

  // Best guess at a level from a job title; the user can always change it
  function guessLevel(title) {
    const t = String(title || "").toLowerCase();
    if (/\b(chief|ceo|cfo|coo|cto|cmo|vp|vice president|head of|director|svp|evp|founder|partner)\b/.test(t)) return "director";
    if (/\b(manager|mgr|lead|supervisor)\b/.test(t)) return "manager";
    if (/\b(senior|sr\.?|staff|principal|architect)\b/.test(t)) return "senior";
    if (/\b(junior|jr\.?|associate|intern|assistant|coordinator|entry)\b/.test(t)) return "junior";
    return "mid";
  }

  // One roster row: { title, level, pay, payType: "year" | "hour", count }
  function hourlyOf(row) {
    const pay = Number(row.pay) || 0;
    return row.payType === "hour" ? pay : pay / HOURS_PER_YEAR;
  }
  function people(roster) { return roster.reduce((n, r) => n + Math.max(0, Number(r.count) || 0), 0); }
  function costPerHour(roster, settings) {
    const m = settings && settings.loaded ? LOADED_MULTIPLIER : 1;
    return roster.reduce((sum, r) => sum + hourlyOf(r) * Math.max(0, Number(r.count) || 0), 0) * m;
  }

  // What the same update would have cost as an email:
  // the organizer spends 15 minutes writing it, everyone else spends 3 minutes reading it.
  function emailCost(roster, settings) {
    const n = people(roster);
    if (!n) return 0;
    const perHour = costPerHour(roster, settings);
    const avg = perHour / n;
    return avg * (15 / 60) + avg * Math.max(0, n - 1) * (3 / 60);
  }

  // ---------- was it worth it? ----------
  // Two questions decide the verdict. Everything else is optional detail that only fine tunes the score and adds tips.
  const MAIN = [
    { id: "decision", q: "Was a decision made or a problem solved?", a: [["yes", "Yes"], ["partly", "Partly"], ["no", "No"]] },
    { id: "written", q: "Could it have been shared in writing?", a: [["no", "No"], ["partly", "Partly"], ["yes", "Yes"]] }
  ];
  // Score for each answer pair. 60+ = meeting, 35 to 59 = Slack, under 35 = email.
  const MATRIX = {
    yes:    { no: 90, partly: 75, yes: 50 },
    partly: { no: 70, partly: 45, yes: 25 },
    no:     { no: 40, partly: 25, yes: 10 }
  };
  const TYPES = [
    { id: "decision", label: "Decision or problem solving", re: /decision|decide|review|approval|escalat|incident|triage/i },
    { id: "brainstorm", label: "Brainstorm or planning", re: /brainstorm|planning|plan\b|roadmap|strategy|design|workshop|retro/i },
    { id: "oneonone", label: "1:1 or feedback", re: /1:1|1on1|one on one|1-on-1|check.?in|feedback|coaching/i },
    { id: "kickoff", label: "Kickoff or alignment", re: /kick.?off|alignment|intro|onboarding/i },
    { id: "status", label: "Status update or standup", re: /stand.?up|status|sync|update|weekly|daily|huddle|scrum/i },
    { id: "info", label: "Announcement or FYI", re: /all.?hands|town.?hall|announcement|fyi|briefing|demo day/i }
  ];
  const guessType = name => (TYPES.find(t => t.re.test(String(name || ""))) || {}).id || null;
  // Optional detail: nudges the score inside its verdict band and powers the tips
  const DETAIL = [
    { id: "talk", q: "How many people contributed?", a: [["most", "Most of them", 5], ["some", "About half", 0], ["few", "One or two", -5]] },
    { id: "next", q: "Clear next steps and owners?", a: [["yes", "Yes", 5], ["no", "No", -5]] },
    { id: "live", q: "Needed real time back and forth?", a: [["yes", "Yes", 5], ["some", "A little", 0], ["no", "No", -5]] }
  ];
  const BANDS = [[60, 100], [35, 59], [0, 34]];

  function verdictOf(answers) {
    const row = MATRIX[answers.decision];
    if (!row || row[answers.written] == null) return null;
    let s = row[answers.written];
    const band = BANDS.find(b => s >= b[0] && s <= b[1]);
    DETAIL.forEach(d => { const a = d.a.find(x => x[0] === answers[d.id]); if (a) s += a[2]; });
    s = Math.max(band[0], Math.min(band[1], s));       // detail never flips the verdict
    return { score: s, verdict: VERDICTS.find(v => s >= v.min) };
  }

  // Tips: what to change next time. m = { cost, ms, people, roster, perHour, answers, type }
  function tips(m) {
    const out = [], v = m.verdict, mins = m.ms / 60000, perPersonMin = m.people ? m.perHour / 60 / m.people : 0;
    if (m.answers.talk === "few" && m.people >= 4) {
      const keep = 3, save = perPersonMin * (m.people - keep) * mins;
      out.push(`Only one or two people contributed. With ${keep} people it would have cost ${money(m.cost - save)} instead of ${money(m.cost)}.`);
    }
    if (v.id !== "meeting" && mins > 40) out.push(`It ran ${Math.round(mins)} minutes. A 25 minute version would have cost ${money(m.perHour * 25 / 60)}.`);
    if (m.type === "status" && v.id !== "meeting") out.push("For a recurring status meeting, try a written async update and keep a live slot only when something is blocked.");
    if (m.answers.next === "no") out.push("No clear next steps. End with owners and due dates so the time turns into action.");
    if (v.id === "meeting" && !out.length) out.push("Good use of time. Keep the same people and length.");
    return out.slice(0, 2);
  }

  const VERDICTS = [
    { id: "meeting", min: 60, label: "Worth the meeting", emoji: "✅", color: "#16a34a",
      line: "Real discussion, real outcome. This one earned its spot on the calendar." },
    { id: "slack", min: 35, label: "Could have been a Slack", emoji: "💬", color: "#d97706",
      line: "Some value, but a quick thread would have gotten most of it for a fraction of the cost." },
    { id: "email", min: 0, label: "Should have been an email", emoji: "✉️", color: "#dc2626",
      line: "Mostly one way information. A short email would have done the job." }
  ];

  function money(n) {
    const v = Number(n) || 0;
    return "$" + v.toLocaleString("en-US", { minimumFractionDigits: v < 1000 ? 2 : 0, maximumFractionDigits: v < 1000 ? 2 : 0 });
  }
  function duration(ms) {
    const t = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    const p = n => String(n).padStart(2, "0");
    return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  }

  return { HOURS_PER_YEAR, LOADED_MULTIPLIER, AMBER_AT, RED_AT, DEFAULT_AVG, LEVELS, levelById, guessLevel, hourlyOf, people,
    costPerHour, emailCost, MAIN, MATRIX, TYPES, guessType, DETAIL, verdictOf, tips, VERDICTS, money, duration };
})();
