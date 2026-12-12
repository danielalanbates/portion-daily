// Portion Daily — app UI (no build step). © All rights reserved, Daniel Alan Bates. https://batesai.org/portion-daily
// Local-first: no account, no server. Open Food Facts and an optional AI provider are opt-in and never bundled.
import { targets, estimateDescribe, mesocycle, mesoTimeline, handPortions, nutrients, sumEntries, isoDate, addDays, adherence, daysBetween, ACTIVITY } from "./core.js";
import { searchFoods } from "./search.js";
import { evaluate, tagFood, rulesActive, describeRules, defaultRules, ALLERGENS, DIETS } from "./rules.js";
import { smooth, adaptTargets } from "./trend.js";
import { insights, answer } from "./coach.js";
import { makeStore, memoryStorage, users } from "./store.js";
import { ring, lineChart, barChart, bar } from "./charts.js";

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const n1 = x => Math.round((Number(x) || 0) * 10) / 10;
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const ico = (id, cls = "") => `<svg class="ico ${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const MEALS = ["breakfast", "lunch", "dinner", "snacks"];
const ACT_LABEL = { sedentary: "Sedentary — desk job, little exercise", light: "Light — 1–3 workouts / week", moderate: "Moderate — 3–5 workouts / week", active: "Active — hard training 6–7 days", athlete: "Athlete — twice a day / physical job" };
const GOAL_LABEL = { cut: "Lose fat", maintain: "Maintain", surplus: "Build (lean gain)" };

let storage;
try { storage = window.localStorage; storage.setItem("pd.__t", "1"); storage.removeItem("pd.__t"); } catch { storage = memoryStorage(); }

const S = { view: "today", date: isoDate(), store: null, profile: null, settings: null, starter: [], usda: [], foods: [], byId: new Map(), sheet: null, chat: [], scan: null };
const dlg = $("#sheet");

// ---------- units ----------
const LB = 2.2046226;
const imperial = () => S.profile?.units === "imperial";
const wUnit = () => (imperial() ? "lb" : "kg");
const wDisp = kg => n1(imperial() ? kg * LB : kg);
const wParse = v => (imperial() ? v / LB : v);
const bodyFields = (units, kg, cm) => {
  if (units === "imperial") {
    const totalIn = cm / 2.54, ft = Math.floor(totalIn / 12), inch = Math.round(totalIn - ft * 12);
    return `<label class="f"><span>Weight (lb)</span><input type="number" name="weight" inputmode="decimal" step="0.1" min="60" max="800" required value="${n1(kg * LB)}"></label>
      <div class="grid2"><label class="f"><span>Height (ft)</span><input type="number" name="ft" min="3" max="8" required value="${ft}"></label><label class="f"><span>(in)</span><input type="number" name="inch" min="0" max="11" required value="${inch}"></label></div>`;
  }
  return `<label class="f"><span>Weight (kg)</span><input type="number" name="weight" inputmode="decimal" step="0.1" min="30" max="350" required value="${n1(kg)}"></label>
    <label class="f"><span>Height (cm)</span><input type="number" name="cm" inputmode="decimal" min="120" max="230" required value="${Math.round(cm)}"></label>`;
};
const readBody = (fd, units) => units === "imperial"
  ? { kg: +fd.get("weight") / LB, cm: ((+fd.get("ft") * 12) + +fd.get("inch")) * 2.54 }
  : { kg: +fd.get("weight"), cm: +fd.get("cm") };

// ---------- state helpers ----------
function rebuildFoods() {
  S.foods = [...S.store.userFoods(), ...S.starter, ...S.usda];
  S.byId = new Map(S.foods.map(f => [f.id, f]));
}
const rules = () => ({ ...defaultRules(), ...(S.profile?.rules || {}) });
const foodById = id => S.byId.get(id) || S.sheet?.pool?.get(id);
const fmtDate = iso => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }); };
const defaultMeal = () => { const h = new Date().getHours(); return h < 11 ? "breakfast" : h < 15 ? "lunch" : h < 21 ? "dinner" : "snacks"; };

function ctx(date = isoDate()) {
  const p = S.profile, tg = targets(p), today = isoDate();
  const entries = S.store.day(date), totals = sumEntries(entries);
  const logged = S.store.range(addDays(today, -6), today).filter(d => d.entries.length);
  const adh = adherence(logged.map(d => d.totals), tg);
  return { profile: p, tg, totals, entries, weekAdherence: adh, loggedDays7: logged.length, streak: S.store.streak(), adapt: adaptTargets(p, S.store.weights(), tg, today),
    hour: new Date().getHours(), foods: S.foods, rules: rules(), meso: mesocycle(p.goal, S.store.start(), logged.length >= 3 ? adh : 1) };
}

function toast(msg, undo) {
  const t = $("#toast");
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? `<button type="button" data-act="undo">Undo</button>` : ""}`;
  t.hidden = false; S.undo = undo || null;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; S.undo = null; }, undo ? 6000 : 2600);
}

function applyTheme() {
  const t = S.settings?.theme || "auto";
  document.documentElement.dataset.theme = t === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : t;
}
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", applyTheme);

// ---------- boot ----------
async function boot() {
  try {
    const [a, b] = await Promise.all([fetch("./foods.json").then(r => r.json()), fetch("./foods-usda.json").then(r => r.json()).catch(() => [])]);
    S.starter = a; S.usda = b;
  } catch { S.starter = []; }
  const u = users.active(storage);
  if (u) loadUser(u); else { S.store = makeStore(storage, "you"); rebuildFoods(); render(); openOnboarding(); return; }
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) navigator.serviceWorker.register("./sw.js").catch(() => {});
}
function loadUser(name) {
  S.store = makeStore(storage, name);
  S.profile = S.store.profile();
  S.settings = S.store.settings();
  S.date = isoDate(); S.chat = [];
  rebuildFoods(); applyTheme();
  if (!S.profile) { render(); openOnboarding(name); return; }
  render();
}

// ---------- shell ----------
function render() {
  document.querySelectorAll(".tab").forEach(t => { if (t.dataset.view === S.view) t.setAttribute("aria-current", "page"); else t.removeAttribute("aria-current"); });
  const v = $("#view");
  if (!S.profile) { v.innerHTML = `<div class="empty">${ico("spark")}<p>Welcome to Portion Daily.</p></div>`; $("#fab").hidden = true; return; }
  const views = { today: viewToday, coach: viewCoach, progress: viewProgress, plan: viewPlan, you: viewYou };
  v.innerHTML = views[S.view]();
  $("#fab").hidden = S.view !== "today";
  if (S.view === "coach") { const c = $(".chat"); if (c) c.scrollTop = c.scrollHeight; }
}

// ---------- TODAY ----------
function viewToday() {
  const c = ctx(S.date), { tg, totals, entries } = c, isToday = S.date === isoDate();
  const left = tg.kcal - totals.kcal;
  const title = isToday ? "Today" : S.date === addDays(isoDate(), -1) ? "Yesterday" : fmtDate(S.date);
  const macro = (label, v, g, color) => `<div class="macro"><div class="row between"><span>${label}</span><span><b>${n1(v)}</b> / ${g} g</span></div>${bar(v, g, color)}</div>`;
  const tips = isToday ? insights(c).filter(i => ["over", "protein", "adapt", "floor", "start", "on", "under", "fiber", "break"].includes(i.id)).slice(0, 2) : [];
  const yest = S.store.day(addDays(S.date, -1));
  return `
  <div class="topbar"><img class="logo" src="assets/logo.svg" alt="Portion Daily"><span class="badge good">${c.streak ? `${c.streak}-day streak` : "Beta"}</span></div>
  <div class="datebar">
    <button class="icon-btn" data-act="prev-day" aria-label="Previous day">${ico("left")}</button>
    <h1>${esc(title)}${isToday ? "" : `<div class="small muted" style="font-weight:500">${esc(fmtDate(S.date))}</div>`}</h1>
    <button class="icon-btn" data-act="next-day" aria-label="Next day" ${isToday ? "disabled" : ""}>${ico("right")}</button>
  </div>
  <section class="card hero" aria-label="Daily totals">
    <div class="ringwrap">${ring({ value: totals.kcal, goal: tg.kcal, color: "var(--brand-2)", label: `${totals.kcal} of ${tg.kcal} kilocalories` })}
      <div class="ringlabel"><b>${Math.abs(Math.round(left))}</b><span>${left >= 0 ? "kcal left" : "kcal over"}</span><span class="faint">${totals.kcal} / ${tg.kcal}</span></div></div>
    <div class="macros">${macro("Protein", totals.protein, tg.protein, "var(--c-protein)")}${macro("Carbs", totals.carbs, tg.carbs, "var(--c-carbs)")}${macro("Fat", totals.fat, tg.fat, "var(--c-fat)")}${macro("Fiber", totals.fiber, tg.fiber, "var(--c-fiber)")}</div>
  </section>
  ${tips.map(i => `<div class="insight ${i.tone}" style="margin-top:.7rem"><span class="dot"></span><div><h3>${esc(i.title)}</h3><p>${esc(i.text)}</p></div></div>`).join("")}
  <section class="card" style="margin-top:1rem" aria-label="Diary">
    ${MEALS.map(m => { const es = entries.filter(e => (e.meal || "snacks") === m), k = sumEntries(es).kcal; return `
      <div class="meal"><div class="meal-h"><h3>${m}</h3><span class="k">${k ? k + " kcal" : ""}</span></div>
      ${es.map(e => `<button class="entry" data-act="edit-entry" data-id="${esc(e.id)}"><div class="grow"><div class="nm">${esc(e.name)}</div><div class="sub">${n1(e.grams)} g · P ${n1(e.protein)} · C ${n1(e.carbs)} · F ${n1(e.fat)}${e.warn ? ` · <span class="badge warn">check</span>` : ""}</div></div><div class="kc">${Math.round(e.kcal)}</div></button>`).join("")}
      <button class="add" data-act="open-add" data-meal="${m}">${ico("plus")} Add food</button></div>`; }).join("")}
  </section>
  <div class="quick">
    ${!entries.length && yest.length ? `<button class="btn" data-act="copy-yesterday">Copy yesterday (${yest.length})</button>` : ""}
    <button class="btn" data-act="open-add" data-tab="describe">${ico("spark")} Describe a meal</button>
    <button class="btn" data-act="open-add" data-tab="online">Scan / search online</button>
  </div>`;
}

// ---------- COACH ----------
function viewCoach() {
  const c = ctx(), ins = insights(c);
  const r = c.adapt;
  const week = S.store.range(addDays(isoDate(), -6), isoDate()).filter(d => d.entries.length);
  const avg = k => week.length ? Math.round(week.reduce((a, d) => a + d.totals[k], 0) / week.length) : 0;
  return `
  <div class="topbar"><h1>Coach</h1><span class="badge">${cap(S.profile.skill || "intermediate")} · ${esc({ social: "social", fiscal: "fiscal", self: "self-actualizing" }[S.profile.motive] || "self")}</span></div>
  ${ins.map(i => `<div class="insight ${i.tone}"><span class="dot"></span><div class="grow"><h3>${esc(i.title)}</h3><p>${esc(i.text)}</p>${i.action ? `<p><button class="btn small primary" data-act="apply-adapt">${esc(i.action.label)}</button></p>` : ""}</div></div>`).join("")}
  <section class="card" style="margin-top:1rem"><h2>Ask your coach</h2><p class="muted small">Answers come from fixed nutrition rules and your own data — nothing leaves your device.</p>
    <div class="chat" id="chat" style="margin-top:.7rem">${S.chat.length ? S.chat.map(m => `<div class="msg ${m.who}">${esc(m.text)}</div>`).join("") : `<div class="msg ai">Hi! I can see today's diary, your targets and your weight trend. What would you like help with?</div>`}</div>
    <div class="row wrap gap-s" style="margin-top:.7rem">${(S.chips || ["What should I eat next?", "How am I doing?", "Why this calorie target?", "I'm stuck — no progress"]).map(t => `<button class="chip" data-act="chip" data-q="${esc(t)}">${esc(t)}</button>`).join("")}</div>
    <form class="askbar" data-form="ask"><input type="text" name="q" placeholder="Ask about food, plateaus, eating out…" autocomplete="off" aria-label="Ask the coach"><button class="btn primary" aria-label="Send">${ico("send")}</button></form>
  </section>
  <section class="card"><h2>Weekly review</h2><div class="stats" style="margin-top:.7rem">
    <div class="stat"><b>${week.length}/7</b><span>days logged</span></div><div class="stat"><b>${avg("kcal")}</b><span>avg kcal (target ${c.tg.kcal})</span></div>
    <div class="stat"><b>${avg("protein")} g</b><span>avg protein (target ${c.tg.protein})</span></div><div class="stat"><b>${Math.round(c.weekAdherence * 100)}%</b><span>adherence</span></div></div>
    <p class="muted small" style="margin-top:.7rem">${esc(r.message)}</p></section>`;
}

// ---------- PROGRESS ----------
function viewProgress() {
  const c = ctx(), today = isoDate(), ws = S.store.weights();
  const sm = smooth(ws), last = sm[sm.length - 1];
  const shown = sm.filter(p => daysBetween(p.date, today) <= 120);
  let chart = "";
  if (shown.length >= 2) {
    const d0 = shown[0].date;
    chart = lineChart({ raw: shown.map(p => ({ i: daysBetween(d0, p.date), y: wDisp(p.kg) })), trend: shown.map(p => ({ i: daysBetween(d0, p.date), y: wDisp(p.trend) })), startLabel: fmtDate(d0), endLabel: fmtDate(shown[shown.length - 1].date), unit: wUnit() });
  }
  const days = S.store.range(addDays(today, -13), today);
  const bars = days.map(d => ({ label: String(+d.date.slice(8)), value: d.totals.kcal, state: !d.totals.kcal ? "none" : d.totals.kcal > c.tg.kcal * 1.1 ? "over" : d.totals.kcal < c.tg.kcal * 0.9 ? "under" : "ok" }));
  const a = c.adapt;
  const logged = days.filter(d => d.entries.length);
  return `
  <div class="topbar"><h1>Progress</h1></div>
  <div class="stats">
    <div class="stat"><b>${c.streak}</b><span>day streak</span></div>
    <div class="stat"><b>${last ? wDisp(last.trend) + " " + wUnit() : "—"}</b><span>weight trend</span></div>
    <div class="stat"><b>${a.rateKgWk == null ? "—" : (a.rateKgWk > 0 ? "+" : "") + wDisp(a.rateKgWk) + " " + wUnit()}</b><span>per week (3-wk trend)</span></div>
    <div class="stat"><b>${Math.round(c.weekAdherence * 100)}%</b><span>adherence (7 days)</span></div>
  </div>
  <section class="card" style="margin-top:1rem"><div class="row between wrap"><h2>Weight</h2><span class="small muted">dots = weigh-ins · line = smoothed trend</span></div>
    ${chart || `<p class="empty">Log your weight 3+ times a week. The trend line needs a couple of weeks before it means anything.</p>`}
    <form data-form="weight" class="row wrap" style="margin-top:.8rem"><label class="f grow"><span>Date</span><input type="date" name="date" value="${today}" max="${today}" required></label><label class="f grow"><span>Weight (${wUnit()})</span><input type="number" name="w" step="0.1" inputmode="decimal" min="${imperial() ? 60 : 30}" max="${imperial() ? 800 : 350}" required placeholder="${last ? wDisp(last.kg) : ""}"></label><button class="btn primary" style="align-self:flex-end">Log</button></form>
    ${ws.length ? `<details style="margin-top:.7rem"><summary class="muted small" style="cursor:pointer">Recent weigh-ins</summary><table class="t"><tbody>${[...ws].reverse().slice(0, 10).map(w => `<tr><td>${esc(fmtDate(w.date))}</td><td class="n">${wDisp(w.kg)} ${wUnit()}</td><td class="n"><button class="btn small" data-act="del-weight" data-date="${w.date}" aria-label="Delete weigh-in">${ico("x")}</button></td></tr>`).join("")}</tbody></table></details>` : ""}
  </section>
  <section class="card"><h2>Trend check</h2><p class="muted">${esc(a.message)}</p>
    ${a.suggestion ? `<p><button class="btn primary" data-act="apply-adapt">Apply ${a.suggestion.kcalDelta > 0 ? "+" : ""}${a.suggestion.kcalDelta} kcal/day → ${a.suggestion.newKcal}</button></p>` : ""}
    ${S.profile.kcalAdjust ? `<p class="small muted">Current accepted adjustment: ${S.profile.kcalAdjust > 0 ? "+" : ""}${S.profile.kcalAdjust} kcal/day. <button class="chip" data-act="reset-adapt">Reset</button></p>` : ""}</section>
  <section class="card"><div class="row between wrap"><h2>Calories, last 14 days</h2><span class="small muted">${logged.length} logged</span></div>${barChart({ bars, target: c.tg.kcal })}
    <div class="row wrap gap-s small muted" style="margin-top:.4rem"><span class="badge good">within ±10%</span><span class="badge warn">over</span><span class="badge">under</span></div></section>`;
}

// ---------- PLAN ----------
function viewPlan() {
  const c = ctx(), { tg, profile: p } = c, hp = handPortions(tg), tl = mesoTimeline(p.goal, S.store.start());
  const adjPct = Math.round(((tg.kcal - (p.kcalAdjust || 0)) / tg.tdee - 1) * 100);
  const wk = tl.slice(0, 16);
  return `
  <div class="topbar"><h1>Plan</h1><span class="badge good">${esc(GOAL_LABEL[p.goal])}</span></div>
  <section class="card"><h2>Daily targets</h2>
    <div class="big" style="margin-top:.7rem"><div class="stat"><b>${tg.kcal}</b><span>kcal</span></div><div class="stat"><b>${tg.protein} g</b><span>protein</span></div><div class="stat"><b>${tg.carbs} g</b><span>carbs</span></div><div class="stat"><b>${tg.fat} g</b><span>fat</span></div><div class="stat"><b>${tg.fiber} g</b><span>fiber</span></div></div>
    <details style="margin-top:.8rem"><summary class="muted small" style="cursor:pointer">How these numbers were made</summary>
      <table class="t"><tbody><tr><td>Resting burn (Mifflin–St Jeor)</td><td class="n">${tg.bmr} kcal</td></tr><tr><td>× activity (${esc(p.activity)} ×${ACTIVITY[p.activity]})</td><td class="n">${tg.tdee} kcal</td></tr>
      <tr><td>Goal “${esc(p.goal)}” (${adjPct > 0 ? "+" : ""}${adjPct}%)${p.kcalAdjust ? ` + trend adjustment ${p.kcalAdjust > 0 ? "+" : ""}${p.kcalAdjust}` : ""}</td><td class="n"><b>${tg.kcal} kcal</b></td></tr>
      <tr><td>Protein ${p.goal === "cut" ? "2.2" : "1.8"} g/kg · fat ≥0.8 g/kg · carbs fill the rest · fiber 14 g/1,000 kcal</td><td class="n"></td></tr></tbody></table>
      ${tg.floored ? `<div class="alert warn">Held at a conventional safety minimum. For a faster change, talk to a clinician or registered dietitian.</div>` : ""}</details></section>
  <section class="card"><h2>Portion guide <span class="badge">per meal · 3 meals</span></h2><p class="muted small">No scale needed — your hand is the measure.</p>
    <div class="big" style="margin-top:.6rem"><div class="stat"><b>${hp.palms}</b><span>palms of protein</span></div><div class="stat"><b>${hp.cupped}</b><span>cupped hands of carbs</span></div><div class="stat"><b>${hp.thumbs}</b><span>thumbs of fat</span></div><div class="stat"><b>${hp.fists}</b><span>fists of vegetables</span></div></div></section>
  <section class="card"><div class="row between wrap"><h2>Mesocycle</h2><span class="badge ${c.meso.phase === "diet-break" ? "warn" : "good"}">Week ${c.meso.week} · ${esc(c.meso.phase)}</span></div>
    <p class="muted small">${esc(c.meso.note)}. ${p.goal === "cut" ? "After 8 weeks of cutting, take 2 weeks at maintenance." : p.goal === "surplus" ? "Every 12th week is a deload." : "Maintenance is a 2–4 week reset between phases."}</p>
    <div class="timeline" style="margin-top:.6rem">${wk.map(w => `<div class="wk ${w.phase} ${w.current ? "current" : ""}" title="${esc(w.phase)}">W${w.week}${w.phase === "diet-break" ? "<br>break" : w.phase === "deload" ? "<br>deload" : ""}</div>`).join("")}</div></section>
  <section class="card"><h2>Goal</h2><div class="seg" style="margin-top:.6rem" role="group" aria-label="Goal">${Object.entries(GOAL_LABEL).map(([k, l]) => `<button data-act="set-goal" data-goal="${k}" aria-pressed="${p.goal === k}">${l}</button>`).join("")}</div>
    <p class="muted small" style="margin-top:.6rem">Changing goal restarts your mesocycle and clears trend adjustments.</p>
    <h3 style="margin-top:1rem">Motivation track</h3><div class="seg" style="margin-top:.4rem" role="group" aria-label="Motivation">${[["social", "Social"], ["fiscal", "Fiscal"], ["self", "Self-actualizing"]].map(([k, l]) => `<button data-act="set-motive" data-m="${k}" aria-pressed="${p.motive === k}">${l}</button>`).join("")}</div>
    <p class="muted small" style="margin-top:.5rem">Tracks change nudges and framing — never the science.</p></section>`;
}

// ---------- YOU ----------
function viewYou() {
  const p = S.profile, r = rules(), st = S.settings, list = users.list(storage);
  return `
  <div class="topbar"><h1>You</h1><span class="badge">${esc(S.store.user)}</span></div>
  <section class="card"><h2>Profile</h2>
    <form data-form="profile" class="stack" style="margin-top:.7rem" data-units="${p.units || "metric"}">
      <div class="grid3"><label class="f"><span>Sex (for BMR)</span><select name="sex"><option value="male" ${p.sex === "male" ? "selected" : ""}>Male</option><option value="female" ${p.sex === "female" ? "selected" : ""}>Female</option></select></label>
      <label class="f"><span>Age</span><input type="number" name="age" min="16" max="100" required value="${p.age}"></label>
      <label class="f"><span>Units</span><select name="units" data-change="units"><option value="metric" ${p.units !== "imperial" ? "selected" : ""}>Metric</option><option value="imperial" ${p.units === "imperial" ? "selected" : ""}>Imperial</option></select></label></div>
      <div class="grid2" id="bodyFields">${bodyFields(p.units, p.kg, p.cm)}</div>
      <div class="grid2"><label class="f"><span>Activity</span><select name="activity">${Object.keys(ACTIVITY).map(a => `<option value="${a}" ${p.activity === a ? "selected" : ""}>${esc(ACT_LABEL[a])}</option>`).join("")}</select></label>
      <label class="f"><span>Experience level</span><select name="skill">${[["beginner", "Beginner — plate method, simple"], ["intermediate", "Intermediate — macros + weekly review"], ["advanced", "Advanced — periodization + scoring"]].map(([k, l]) => `<option value="${k}" ${p.skill === k ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
      <button class="btn primary">Save profile</button></form></section>
  <section class="card"><h2>Food safety rules</h2><p class="muted small">Foods that break a rule cannot be logged or suggested. This is a keyword check on names and ingredients — it lowers risk but is <b>not</b> a medical guarantee. Always read labels.</p>
    <form data-form="rules" class="stack" style="margin-top:.7rem">
      <div class="checks">${ALLERGENS.map(a => `<label class="check"><input type="checkbox" name="allergen" value="${a.id}" ${r.allergens.includes(a.id) ? "checked" : ""}>${a.label}</label>`).join("")}</div>
      <div class="grid2"><label class="f"><span>Diet</span><select name="diet">${DIETS.map(d => `<option value="${d.id}" ${r.diet === d.id ? "selected" : ""}>${d.label}</option>`).join("")}</select></label>
      <div class="stack"><label class="check"><input type="checkbox" name="kosher" ${r.kosher ? "checked" : ""}>Kosher (no pork / shellfish; warn on meat + dairy)</label><label class="check"><input type="checkbox" name="histamine" ${r.histamine ? "checked" : ""}>Low histamine</label></div></div>
      <label class="f"><span>Banned foods (comma separated)</span><input type="text" name="banned" value="${esc(r.banned.join(", "))}" placeholder="e.g. cilantro, mushrooms, soda"></label>
      <button class="btn primary">Save rules</button>${rulesActive(r) ? `<p class="small muted">Active: ${esc(describeRules(r).join(" · "))}</p>` : ""}</form></section>
  <section class="card"><h2>Appearance</h2><div class="seg" style="margin-top:.6rem" role="group" aria-label="Theme">${["auto", "light", "dark"].map(t => `<button data-act="theme" data-v="${t}" aria-pressed="${st.theme === t}">${cap(t)}</button>`).join("")}</div></section>
  <section class="card"><h2>Profiles</h2><p class="muted small">Each profile has its own diary, foods and rules; nothing merges.</p>
    <div class="list" style="margin-top:.5rem">${list.map(u => `<div class="item"><div class="grow nm">${esc(u)} ${u === S.store.user ? `<span class="badge good">active</span>` : ""}</div>${u === S.store.user ? "" : `<button class="btn small" data-act="switch-user" data-u="${esc(u)}">Switch</button>`}</div>`).join("")}</div>
    <div class="row wrap" style="margin-top:.5rem"><button class="btn" data-act="add-user">${ico("plus")} Add profile</button></div></section>
  <section class="card"><h2>Your data</h2><p class="muted small">Stored only in this browser. Export a backup any time; clearing site data deletes it.</p>
    <div class="row wrap" style="margin-top:.6rem"><button class="btn" data-act="export">Export JSON</button><button class="btn" data-act="import">Import JSON</button><input type="file" id="importFile" accept="application/json" hidden><button class="btn danger" data-act="delete-all">Delete this profile</button></div></section>
  <section class="card"><h2>Optional: AI provider</h2><p class="muted small">Leave empty to stay 100% offline. If you set a URL, <b>describe-your-food</b> text is POSTed to it when you tap “Refine”. Expects <code>{items:[{name,grams,kcal,protein,carbs,fat}]}</code>. Never enter an API key here — keys stay on your server.</p>
    <form data-form="provider" class="row wrap" style="margin-top:.5rem"><label class="f grow"><span>Provider URL (https)</span><input type="url" name="url" placeholder="https://…" value="${esc(st.providerUrl)}"></label><button class="btn" style="align-self:flex-end">Save</button></form></section>
  <section class="card"><h2>About &amp; licenses</h2><p class="small muted">Portion Daily v0.2 beta — © All rights reserved, Daniel Alan Bates. See <a href="https://batesai.org/portion-daily">batesai.org/portion-daily</a> · <a href="mailto:help@batesai.org">help@batesai.org</a>. Commercial use requires a license.</p>
    <p class="small muted">Food data: USDA FoodData Central (CC0). Open Food Facts (opt-in) © contributors, <a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</a>; no OFF data is bundled.</p>
    <p class="small muted"><b>Not medical advice.</b> Portion Daily is an educational tool, not a substitute for a clinician or registered dietitian — especially with a medical condition, pregnancy, or a history of disordered eating.</p></section>`;
}

// ---------- SHEETS ----------
function shell(title, body, { back } = {}) {
  return `<div class="sheet"><div class="sheet-h">${back ? `<button class="icon-btn" data-act="${back}" aria-label="Back">${ico("left")}</button>` : ""}<h2 id="sheet-title" class="grow">${esc(title)}</h2><button class="icon-btn" data-act="close" aria-label="Close">${ico("x")}</button></div><div class="sheet-b">${body}</div></div>`;
}
function openSheet(sheet) { S.sheet = sheet; renderSheet(); if (!dlg.open) dlg.showModal(); }
function closeSheet() { stopScan(); if (dlg.open) dlg.close(); }
dlg.addEventListener("close", () => { stopScan(); const k = S.sheet?.kind; S.sheet = null; if (!(k === "onboard" && !S.profile)) render(); });
dlg.addEventListener("cancel", e => { if (S.sheet?.kind === "onboard" && !S.profile) e.preventDefault(); });
dlg.addEventListener("click", e => { if (e.target === dlg && S.sheet?.kind !== "onboard") closeSheet(); });

function renderSheet() {
  const sh = S.sheet; if (!sh) return;
  if (sh.kind === "onboard") dlg.innerHTML = sheetOnboard();
  else if (sh.kind === "entry") dlg.innerHTML = sheetEntry();
  else dlg.innerHTML = sh.food ? sheetPortion() : sheetAdd();
  if (sh.kind === "add" && !sh.food && sh.tab === "search") fillResults();
  if (sh.kind === "add" && sh.food) updatePortion();
  if (sh.kind === "entry") updateEntryMacros();
}

const rowFood = f => {
  const ev = evaluate(f, rules()), why = ev.reasons[0];
  const fav = S.store.favorites().has(f.id);
  return `<button class="item" data-act="pick" data-id="${esc(f.id)}" ${ev.blocked ? "disabled" : ""}><div class="grow"><div class="nm">${esc(f.name)}${f.brand ? ` <span class="faint">· ${esc(f.brand)}</span>` : ""}</div><div class="sub">${Math.round(f.kcal)} kcal/100 g · P ${n1(f.p)} · C ${n1(f.c)} · F ${n1(f.f)}${f.serving ? ` · ${esc(f.serving.label)}` : ""}</div>${why ? `<div class="why ${why.severity}">${ev.blocked ? "Blocked: " : "Heads up: "}${esc(why.text)}</div>` : ""}</div>${fav ? `<span style="color:var(--warn)">${ico("star")}</span>` : ""}</button>`;
};

function sheetAdd() {
  const sh = S.sheet, tabs = [["search", "Search"], ["describe", "Describe"], ["custom", "Custom"], ["online", "Online"]];
  let body = "";
  if (sh.tab === "search") body = `<input id="q" type="search" data-input="q" placeholder="Search foods…" autocomplete="off" value="${esc(sh.q || "")}" aria-label="Search foods"><div id="results" class="list" style="margin-top:.5rem"></div>`;
  else if (sh.tab === "describe") body = tabDescribe();
  else if (sh.tab === "custom") body = tabCustom();
  else body = tabOnline();
  return shell("Add food", `
    ${sh.flash ? `<div class="alert good" role="status">${esc(sh.flash)}</div>` : ""}
    <div class="row between wrap" style="margin-bottom:.7rem"><div class="seg" role="tablist">${tabs.map(([k, l]) => `<button role="tab" data-act="tab" data-tab="${k}" aria-selected="${sh.tab === k}">${l}</button>`).join("")}</div>
    <label class="f row" style="gap:.4rem"><span style="margin:0">To</span><select id="mealSel" data-change="meal" style="width:auto">${MEALS.map(m => `<option value="${m}" ${sh.meal === m ? "selected" : ""}>${cap(m)}</option>`).join("")}</select></label></div>${body}`);
}

function fillResults() {
  const sh = S.sheet, el = $("#results"); if (!el) return;
  const q = (sh.q || "").trim();
  if (!q) {
    const fav = [...S.store.favorites()], rec = [...S.store.recent()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
    const ids = [...new Set([...fav, ...rec])].slice(0, 12), foods = ids.map(id => S.byId.get(id)).filter(Boolean);
    el.innerHTML = foods.length ? `<div class="section-title" style="margin:.4rem 0">Favorites &amp; recent</div>${foods.map(rowFood).join("")}` : `<p class="empty">Start typing — “chicken”, “oats”, “greek yogurt”… ${S.usda.length ? S.usda.length.toLocaleString() + " USDA foods" : "starter foods"} work offline.</p>`;
    return;
  }
  const hits = searchFoods(S.foods, q, { limit: 40, favorites: S.store.favorites(), recent: S.store.recent() }).map(h => h.food);
  const R = rules();
  hits.sort((a, b) => evaluate(a, R).blocked - evaluate(b, R).blocked);
  el.innerHTML = hits.length ? hits.map(rowFood).join("") : `<p class="empty">No match for “${esc(q)}”. Try <button class="chip" data-act="tab" data-tab="describe">Describe</button> or <button class="chip" data-act="tab" data-tab="custom">Custom</button>.</p>`;
}

function unitOptions(f) {
  const o = [{ id: "g", label: "g", g: 1 }, { id: "oz", label: "oz", g: 28.35 }];
  if (f.serving) o.unshift({ id: "serving", label: `serving (${f.serving.label})`, g: f.serving.g });
  if (f.cupG) o.push({ id: "cup", label: "cup", g: f.cupG });
  return o;
}
function sheetPortion() {
  const sh = S.sheet, f = sh.food, opts = unitOptions(f);
  sh.unit = sh.unit && opts.some(o => o.id === sh.unit) ? sh.unit : (f.serving ? "serving" : "g");
  if (sh.amount == null) sh.amount = f.serving ? 1 : 100;
  const fav = S.store.favorites().has(f.id);
  return shell(f.name, `
    ${f.brand ? `<p class="muted">${esc(f.brand)}</p>` : ""}
    <div class="row wrap"><label class="f grow"><span>Amount</span><input id="amt" type="number" min="0.1" step="any" inputmode="decimal" data-input="portion" value="${sh.amount}"></label>
    <label class="f grow"><span>Unit</span><select id="unit" data-change="portion">${opts.map(o => `<option value="${o.id}" ${sh.unit === o.id ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select></label>
    <label class="f"><span>Meal</span><select id="mealSel" data-change="meal">${MEALS.map(m => `<option value="${m}" ${sh.meal === m ? "selected" : ""}>${cap(m)}</option>`).join("")}</select></label></div>
    <div id="pMacros" class="big" style="margin:.9rem 0"></div><div id="pSafety"></div>
    <p class="small muted">Per 100 g: ${Math.round(f.kcal)} kcal · P ${n1(f.p)} · C ${n1(f.c)} · F ${n1(f.f)}${f.fiber != null ? ` · fiber ${n1(f.fiber)}` : ""}${f.source === "usda-fdc" ? " · USDA FoodData Central" : f.source === "off" ? " · Open Food Facts (ODbL)" : ""}</p>
    <div class="row" style="margin-top:.9rem"><button class="btn" data-act="fav" aria-pressed="${fav}">${ico("star")} ${fav ? "Favorited" : "Favorite"}</button><button class="btn primary grow" id="addBtn" data-act="add-portion">Add to diary</button></div>`, { back: "back" });
}
function portionGrams() {
  const sh = S.sheet, f = sh.food, opts = unitOptions(f);
  const amt = parseFloat($("#amt")?.value) || 0, u = opts.find(o => o.id === $("#unit")?.value) || opts[0];
  sh.amount = $("#amt")?.value ?? sh.amount; sh.unit = u.id;
  return { grams: amt * u.g, amt, u };
}
function mealTagSets(date, meal) { return S.store.day(date).filter(e => (e.meal || "snacks") === meal).map(e => new Set(e.tags || [])); }
function updatePortion() {
  const sh = S.sheet, f = sh.food, { grams } = portionGrams(), n = nutrients(f, grams);
  const ev = evaluate(f, rules(), mealTagSets(S.date, sh.meal));
  $("#pMacros").innerHTML = [["kcal", n.kcal], ["protein g", n.protein], ["carbs g", n.carbs], ["fat g", n.fat]].map(([l, v]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join("");
  $("#pSafety").innerHTML = ev.reasons.map(r => `<div class="alert ${r.severity === "block" ? "bad" : "warn"}">${r.severity === "block" ? "Blocked by your rules: " : "Heads up: "}${esc(r.text)}</div>`).join("");
  const b = $("#addBtn"); b.disabled = ev.blocked || !(grams > 0); b.textContent = ev.reasons.some(r => r.severity === "warn") && !ev.blocked ? "Add anyway" : "Add to diary";
}
function makeEntry(food, grams, meal, extra = {}) {
  const n = nutrients(food, grams), ev = evaluate(food, rules(), mealTagSets(S.date, meal));
  return { meal, foodId: food.id, name: food.name + (food.brand ? ` (${food.brand})` : ""), grams: Math.round(grams * 10) / 10, ...n,
    per100: { kcal: food.kcal, p: food.p, c: food.c, f: food.f, fiber: food.fiber || 0 }, tags: [...tagFood(food)], warn: ev.reasons.some(r => r.severity === "warn"), ...extra };
}

function tabDescribe() {
  const sh = S.sheet, est = sh.est;
  return `<p class="muted small">Type what you ate, in plain words. Quantities like “2 cups”, “3 slices”, “200 g”, “half an avocado” are understood. Estimates are editable.</p>
  <textarea id="desc" placeholder="e.g. 2 scrambled eggs, 2 slices of toast with butter and a banana" aria-label="Describe your food">${esc(sh.descText || "")}</textarea>
  <div class="row" style="margin-top:.5rem"><button class="btn primary" data-act="estimate">${ico("spark")} Estimate</button></div>
  <div id="descOut">${est ? descOut(est) : ""}</div>`;
}
function descOut(est) {
  const R = rules(), safety = evaluate(est.text, R);
  const itemEv = est.items.map(i => { const f = foodById(i.foodId); return evaluate(f || i.name, R); });
  const blocked = safety.blocked || itemEv.some(e => e.blocked);
  const tot = sumEntries(est.items);
  return `<div class="card" style="margin-top:.9rem;box-shadow:none">
    <div class="row between wrap"><h3>Estimate</h3><span class="badge ${est.confidence === "high" ? "good" : est.confidence === "medium" ? "warn" : "bad"}">${est.confidence} confidence${est.source ? ` · ${esc(est.source)}` : ""}</span></div>
    ${est.items.length ? `<table class="t"><thead><tr><th>Food</th><th class="n">g</th><th class="n">kcal</th></tr></thead><tbody>${est.items.map((i, k) => `<tr><td>${esc(i.name)}${itemEv[k].reasons[0] ? `<div class="why ${itemEv[k].reasons[0].severity}" style="font-size:.78rem;color:var(--bad)">${esc(itemEv[k].reasons[0].text)}</div>` : ""}</td><td class="n"><input type="number" min="1" step="any" value="${i.grams}" data-input="desc-grams" data-k="${k}" aria-label="Grams of ${esc(i.name)}"></td><td class="n" id="dk${k}">${i.kcal}</td></tr>`).join("")}</tbody></table>
    <p class="row between" style="margin-top:.5rem"><b>Total</b><span id="dTot"><b>${tot.kcal} kcal</b> · P ${tot.protein} · C ${tot.carbs} · F ${tot.fat}</span></p>` : `<p class="empty">I couldn't match that to a food. Try simpler words, or add it with Custom.</p>`}
    ${est.unmatched.length ? `<div class="alert warn">Couldn't match: ${esc(est.unmatched.join(", "))}. Search for ${est.unmatched.length > 1 ? "them" : "it"} separately.</div>` : ""}
    ${blocked ? `<div class="alert bad">Blocked by your rules: ${esc([...safety.reasons, ...itemEv.flatMap(e => e.reasons)].filter(r => r.severity === "block")[0]?.text || "")}</div>` : ""}
    <div class="row wrap" style="margin-top:.7rem"><button class="btn primary" data-act="add-desc" ${blocked || !est.items.length ? "disabled" : ""}>Add to diary</button><button class="btn" data-act="save-desc" ${blocked || !est.items.length ? "disabled" : ""}>Save as my food</button>${S.settings.providerUrl ? `<button class="btn" data-act="refine">Refine with my AI provider</button>` : ""}</div></div>`;
}
function recomputeItem(i, grams) {
  const f = foodById(i.foodId);
  const n = f ? nutrients(f, grams) : (() => { const k = i.grams ? grams / i.grams : 1; return { kcal: Math.round(i.kcal * k), protein: n1(i.protein * k), carbs: n1(i.carbs * k), fat: n1(i.fat * k), fiber: n1((i.fiber || 0) * k) }; })();
  Object.assign(i, { grams, ...n });
}

function tabCustom() {
  return `<p class="muted small">Add a food that isn't in the database — saved only to this profile.</p>
  <form data-form="custom" class="stack"><label class="f"><span>Name</span><input type="text" name="name" required maxlength="80" placeholder="e.g. Mum's lentil soup"></label>
    <div class="grid2"><label class="f"><span>Values are per</span><select name="basis"><option value="100">100 g</option><option value="serving">1 serving</option></select></label><label class="f"><span>Serving size (g, if per serving)</span><input type="number" name="sg" min="1" step="any" placeholder="e.g. 250"></label></div>
    <div class="grid3"><label class="f"><span>Calories</span><input type="number" name="kcal" min="0" step="any" required></label><label class="f"><span>Protein g</span><input type="number" name="p" min="0" step="any" value="0"></label><label class="f"><span>Carbs g</span><input type="number" name="c" min="0" step="any" value="0"></label><label class="f"><span>Fat g</span><input type="number" name="f" min="0" step="any" value="0"></label><label class="f"><span>Fiber g</span><input type="number" name="fiber" min="0" step="any" value="0"></label></div>
    <details><summary class="small muted" style="cursor:pointer">Contains (for your safety rules)</summary><div class="checks" style="margin-top:.5rem">${ALLERGENS.map(a => `<label class="check"><input type="checkbox" name="tag" value="${a.id}">${a.label}</label>`).join("")}<label class="check"><input type="checkbox" name="tag" value="meat">Meat</label><label class="check"><input type="checkbox" name="tag" value="pork">Pork</label><label class="check"><input type="checkbox" name="tag" value="histamine">High histamine</label></div></details>
    <label class="f"><span>Ingredients (optional — scanned by your rules)</span><input type="text" name="ing" maxlength="300"></label>
    <button class="btn primary">Save &amp; add</button></form>`;
}

function tabOnline() {
  const sh = S.sheet, on = S.settings.offOptIn;
  const attr = `<p class="small muted" style="margin-top:.8rem">Contains information from <a href="https://world.openfoodfacts.org">Open Food Facts</a>, made available under the <a href="https://opendatacommons.org/licenses/odbl/1-0/">Open Database License (ODbL) 1.0</a>. © Open Food Facts contributors. Searching sends your search terms to Open Food Facts. No OFF data is bundled.</p>`;
  if (!on) return `<div class="alert info">Online search and barcode lookup use <b>Open Food Facts</b>, a free community database of packaged foods. It is off by default: enabling it sends what you search for (and barcodes you scan) to openfoodfacts.org.</div><button class="btn primary" data-act="off-enable">Enable Open Food Facts</button>${attr}`;
  return `<form data-form="off-search" class="row"><input type="search" name="q" placeholder="Search packaged foods…" value="${esc(sh.offQ || "")}" aria-label="Search Open Food Facts"><button class="btn primary">Search</button></form>
  <form data-form="off-barcode" class="row" style="margin-top:.5rem"><input type="text" name="code" inputmode="numeric" pattern="[0-9]{6,14}" placeholder="Barcode number" aria-label="Barcode"><button class="btn">Look up</button>${"BarcodeDetector" in window ? `<button type="button" class="btn" data-act="scan">Scan</button>` : ""}</form>
  <div id="scanBox"></div><div id="offOut" class="list" style="margin-top:.6rem">${sh.offHtml || ""}</div>${attr}
  <p style="margin-top:.5rem"><button class="chip" data-act="off-disable">Turn off online search</button></p>`;
}

function sheetEntry() {
  const sh = S.sheet, e = S.store.day(S.date).find(x => x.id === sh.id);
  if (!e) return shell("Entry", `<p class="empty">This entry is gone.</p>`);
  const per = e.per100 || { kcal: e.kcal / (e.grams || 100) * 100, p: (e.protein || 0) / (e.grams || 100) * 100, c: (e.carbs || 0) / (e.grams || 100) * 100, f: (e.fat || 0) / (e.grams || 100) * 100, fiber: (e.fiber || 0) / (e.grams || 100) * 100 };
  sh.per = per;
  return shell(e.name, `<form data-form="entry" class="stack"><div class="grid2"><label class="f"><span>Grams</span><input id="eg" type="number" name="grams" min="1" step="any" value="${n1(e.grams)}" data-input="entry-grams" required></label><label class="f"><span>Meal</span><select name="meal">${MEALS.map(m => `<option value="${m}" ${e.meal === m ? "selected" : ""}>${cap(m)}</option>`).join("")}</select></label></div>
    <div id="eMacros" class="big"></div><div class="row"><button type="button" class="btn danger" data-act="del-entry">Delete</button><button class="btn primary grow">Save</button></div></form>`);
}
function updateEntryMacros() {
  const sh = S.sheet, g = parseFloat($("#eg")?.value) || 0, n = nutrients({ kcal: sh.per.kcal, p: sh.per.p, c: sh.per.c, f: sh.per.f, fiber: sh.per.fiber }, g);
  const el = $("#eMacros"); if (el) el.innerHTML = [["kcal", n.kcal], ["protein g", n.protein], ["carbs g", n.carbs], ["fat g", n.fat]].map(([l, v]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join("");
}

// ---------- onboarding ----------
function openOnboarding(name) {
  openSheet({ kind: "onboard", step: 1, name: name || (users.list(storage).length ? "" : "you"), adding: users.list(storage).length > 0 });
}
function sheetOnboard() {
  const sh = S.sheet, d = sh.draft || { sex: "male", age: 30, kg: 75, cm: 175, units: "metric", activity: "moderate", goal: "cut", skill: "intermediate", motive: "self" };
  return `<div class="sheet"><div class="sheet-h"><img src="assets/logo.svg" alt="Portion Daily" style="height:36px">${sh.adding && S.profile ? `<button class="icon-btn" data-act="close" aria-label="Close">${ico("x")}</button>` : ""}</div>
  <div class="sheet-b"><div class="steps" aria-hidden="true"><i class="on"></i><i class="${sh.step >= 2 ? "on" : ""}"></i><i class="${sh.step >= 3 ? "on" : ""}"></i></div>
  <form data-form="onboard" class="stack" style="margin-top:1rem" id="onb" data-units="${d.units}">
    <fieldset class="stack" data-step="1" style="border:0;padding:0;margin:0" ${sh.step !== 1 ? "hidden" : ""}><h2 id="sheet-title">Welcome — let's set your targets</h2><p class="muted">Private by design: no account, nothing leaves your device.</p>
      <label class="f"><span>Profile name</span><input type="text" name="name" required maxlength="24" pattern="[A-Za-z0-9 _\\-]+" value="${esc(sh.name)}" placeholder="you"></label>
      <div class="grid3"><label class="f"><span>Sex (for BMR)</span><select name="sex"><option value="male" ${d.sex === "male" ? "selected" : ""}>Male</option><option value="female" ${d.sex === "female" ? "selected" : ""}>Female</option></select></label><label class="f"><span>Age</span><input type="number" name="age" min="16" max="100" required value="${d.age}"></label>
      <label class="f"><span>Units</span><select name="units" data-change="units"><option value="metric" ${d.units === "metric" ? "selected" : ""}>Metric</option><option value="imperial" ${d.units === "imperial" ? "selected" : ""}>Imperial</option></select></label></div>
      <div class="grid2" id="bodyFields">${bodyFields(d.units, d.kg, d.cm)}</div></fieldset>
    <fieldset class="stack" data-step="2" style="border:0;padding:0;margin:0" ${sh.step !== 2 ? "hidden" : ""}><h2>Your goal</h2>
      <div class="seg" role="group" aria-label="Goal" id="goalSeg">${Object.entries(GOAL_LABEL).map(([k, l]) => `<button type="button" data-act="onb-goal" data-goal="${k}" aria-pressed="${d.goal === k}">${l}</button>`).join("")}</div><input type="hidden" name="goal" value="${d.goal}">
      <label class="f"><span>Activity</span><select name="activity">${Object.keys(ACTIVITY).map(a => `<option value="${a}" ${d.activity === a ? "selected" : ""}>${esc(ACT_LABEL[a])}</option>`).join("")}</select></label>
      <label class="f"><span>Experience with nutrition</span><select name="skill">${[["beginner", "Beginner — plate method, simple guidance"], ["intermediate", "Intermediate — macro targets + weekly review"], ["advanced", "Advanced — periodization + adherence scoring"]].map(([k, l]) => `<option value="${k}" ${d.skill === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="f"><span>What keeps you going?</span><select name="motive">${[["self", "Self-actualizing — how I feel and perform"], ["social", "Social — accountability with others"], ["fiscal", "Fiscal — saving money"]].map(([k, l]) => `<option value="${k}" ${d.motive === k ? "selected" : ""}>${l}</option>`).join("")}</select></label></fieldset>
    <fieldset class="stack" data-step="3" style="border:0;padding:0;margin:0" ${sh.step !== 3 ? "hidden" : ""}><h2>Food safety (optional)</h2><p class="muted small">Foods that break these rules can't be logged or suggested. Keyword-based — read labels; not medical advice.</p>
      <div class="checks">${ALLERGENS.map(a => `<label class="check"><input type="checkbox" name="allergen" value="${a.id}">${a.label}</label>`).join("")}</div>
      <div class="grid2"><label class="f"><span>Diet</span><select name="diet">${DIETS.map(x => `<option value="${x.id}">${x.label}</option>`).join("")}</select></label><div class="stack"><label class="check"><input type="checkbox" name="kosher">Kosher</label><label class="check"><input type="checkbox" name="histamine">Low histamine</label></div></div>
      <label class="f"><span>Banned foods (comma separated)</span><input type="text" name="banned" placeholder="e.g. cilantro, soda"></label></fieldset>
    <div class="row"><button type="button" class="btn" data-act="onb-back" ${sh.step === 1 ? "hidden" : ""}>Back</button><button type="button" class="btn primary grow" data-act="onb-next" ${sh.step === 3 ? "hidden" : ""}>Continue</button><button class="btn primary grow" ${sh.step !== 3 ? "hidden" : ""}>Start Portion Daily</button></div></form></div></div>`;
}

// ---------- Open Food Facts (opt-in) ----------
const OFF_FIELDS = "code,product_name,brands,nutriments,ingredients_text,categories,serving_quantity,serving_size";
function offFood(p) {
  const n = p.nutriments || {}, num = v => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? x : null; };
  const kcal = num(n["energy-kcal_100g"]) ?? (num(n.energy_100g) != null ? num(n.energy_100g) / 4.184 : null);
  if (kcal == null || !p.code) return null;
  const sq = num(p.serving_quantity);
  return { id: "off-" + String(p.code).replace(/\D/g, ""), name: (p.product_name || "Unnamed product").slice(0, 90), brand: String(p.brands || "").split(",")[0].trim().slice(0, 40), kcal: Math.round(kcal), p: n1(num(n.proteins_100g) ?? 0), c: n1(num(n.carbohydrates_100g) ?? 0), f: n1(num(n.fat_100g) ?? 0), fiber: n1(num(n.fiber_100g) ?? 0),
    source: "off", ingredients: String(p.ingredients_text || "").slice(0, 600), categories: String(p.categories || "").slice(0, 200), serving: sq ? { label: String(p.serving_size || sq + " g").slice(0, 30), g: sq } : undefined };
}
function showOff(foods, msg) {
  const sh = S.sheet; sh.pool = sh.pool || new Map(); foods.forEach(f => sh.pool.set(f.id, f));
  sh.offHtml = foods.length ? foods.map(rowFood).join("") : `<p class="empty">${esc(msg || "No results.")}</p>`;
  const el = $("#offOut"); if (el) el.innerHTML = sh.offHtml;
}
async function offSearch(q) {
  showOff([], "Searching…");
  try {
    const r = await fetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=15&fields=${OFF_FIELDS}`);
    const data = await r.json(); showOff((data.products || []).map(offFood).filter(Boolean), "No results.");
  } catch { showOff([], "Search failed — check your connection."); }
}
async function offBarcode(code) {
  if (!/^\d{6,14}$/.test(code)) { showOff([], "Enter 6–14 digits."); return; }
  showOff([], "Looking up…");
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${OFF_FIELDS}`);
    const data = await r.json(); const f = data.status === 1 ? offFood(data.product) : null;
    showOff(f ? [f] : [], "Product not found.");
  } catch { showOff([], "Lookup failed — check your connection."); }
}
async function startScan() {
  const box = $("#scanBox"); if (!box) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    box.innerHTML = `<video class="scan" id="vid" playsinline muted></video><p><button type="button" class="chip" data-act="stop-scan">Stop camera</button></p>`;
    const vid = $("#vid"); vid.srcObject = stream; await vid.play();
    const det = new BarcodeDetector({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] });
    S.scan = { stream, stop: false }; const t0 = Date.now();
    const tick = async () => {
      if (!S.scan || S.scan.stop || Date.now() - t0 > 45000) return stopScan();
      try { const codes = await det.detect(vid); if (codes[0]) { const v = codes[0].rawValue; stopScan(); offBarcode(v); return; } } catch { /* keep trying */ }
      S.scan.timer = setTimeout(tick, 300);
    };
    tick();
  } catch { box.innerHTML = `<div class="alert warn">Camera unavailable — type the barcode instead.</div>`; }
}
function stopScan() { if (S.scan) { S.scan.stop = true; clearTimeout(S.scan.timer); S.scan.stream?.getTracks().forEach(t => t.stop()); S.scan = null; } const b = $("#scanBox"); if (b) b.innerHTML = ""; }

async function refineWithProvider() {
  const sh = S.sheet, url = S.settings.providerUrl; if (!url || !sh.est) return;
  toast("Asking your provider…");
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: sh.est.text }) });
    const data = await r.json(), ok = x => Number.isFinite(x) && x >= 0;
    const items = (data.items || []).slice(0, 12).filter(i => typeof i.name === "string" && ok(+i.grams) && +i.grams <= 3000 && ok(+i.kcal) && +i.kcal <= 5000)
      .map(i => ({ foodId: null, name: i.name.slice(0, 80), grams: +i.grams, kcal: Math.round(+i.kcal), protein: n1(+i.protein || 0), carbs: n1(+i.carbs || 0), fat: n1(+i.fat || 0), fiber: n1(+i.fiber || 0) }));
    if (!items.length) throw new Error("empty");
    sh.est = { ...sh.est, items, unmatched: [], confidence: "medium", source: "your provider" };
    $("#descOut").innerHTML = descOut(sh.est); toast("Refined");
  } catch { toast("Provider failed — kept the offline estimate"); }
}

// ---------- actions ----------
const ACTIONS = {
  nav: t => { S.view = t.dataset.view; render(); scrollTo(0, 0); $("#view").focus({ preventScroll: true }); },
  "prev-day": () => { S.date = addDays(S.date, -1); render(); },
  "next-day": () => { if (S.date < isoDate()) { S.date = addDays(S.date, 1); render(); } },
  "copy-yesterday": () => { const n = S.store.copyDay(addDays(S.date, -1), S.date); toast(`Copied ${n} item${n === 1 ? "" : "s"}`); render(); },
  "open-add": t => { openSheet({ kind: "add", tab: t.dataset.tab || "search", meal: t.dataset.meal || defaultMeal(), q: "" }); $("#q")?.focus(); },
  close: () => closeSheet(),
  tab: t => { S.sheet.tab = t.dataset.tab; S.sheet.flash = null; stopScan(); renderSheet(); },
  back: () => { S.sheet.food = null; S.sheet.amount = null; S.sheet.unit = null; renderSheet(); },
  pick: t => { const f = foodById(t.dataset.id); if (!f) return; S.sheet.food = f; S.sheet.amount = null; S.sheet.unit = null; S.sheet.flash = null; renderSheet(); },
  fav: () => { S.store.toggleFavorite(S.sheet.food.id); renderSheet(); },
  "add-portion": () => {
    const sh = S.sheet, f = sh.food, { grams } = portionGrams(), ev = evaluate(f, rules(), mealTagSets(S.date, sh.meal));
    if (ev.blocked || !(grams > 0)) return;
    S.store.addEntry(S.date, makeEntry(f, grams, sh.meal));
    sh.flash = `Added ${f.name} to ${cap(sh.meal)}`; sh.food = null; sh.q = ""; sh.amount = null; sh.unit = null; renderSheet(); $("#q")?.focus();
  },
  estimate: () => {
    const sh = S.sheet, text = $("#desc").value.trim(); sh.descText = text; if (!text) return;
    const est = estimateDescribe(text, S.foods); est.text = text; sh.est = est; $("#descOut").innerHTML = descOut(est);
  },
  "add-desc": () => {
    const sh = S.sheet; let n = 0;
    for (const i of sh.est.items) {
      const f = foodById(i.foodId) || { id: "est-" + Date.now() + n, name: i.name, kcal: i.grams ? i.kcal / i.grams * 100 : 0, p: i.grams ? i.protein / i.grams * 100 : 0, c: i.grams ? i.carbs / i.grams * 100 : 0, f: i.grams ? i.fat / i.grams * 100 : 0, fiber: i.grams ? (i.fiber || 0) / i.grams * 100 : 0 };
      S.store.addEntry(S.date, makeEntry(f, i.grams, sh.meal)); n++;
    }
    sh.flash = `Added ${n} item${n === 1 ? "" : "s"} to ${cap(sh.meal)}`; sh.est = null; sh.descText = ""; renderSheet();
  },
  "save-desc": () => {
    const sh = S.sheet, est = sh.est, tot = sumEntries(est.items), g = est.items.reduce((a, i) => a + i.grams, 0) || 100;
    const food = S.store.addUserFood({ name: est.text.slice(0, 60), kcal: Math.round(tot.kcal / g * 100), p: n1(tot.protein / g * 100), c: n1(tot.carbs / g * 100), f: n1(tot.fat / g * 100), fiber: n1(tot.fiber / g * 100), ingredients: est.text, serving: { label: "1 portion", g: Math.round(g) }, estimated: true });
    rebuildFoods(); sh.flash = `Saved “${food.name}” to your foods`; renderSheet();
  },
  refine: () => refineWithProvider(),
  "off-enable": () => { S.store.saveSettings({ offOptIn: true }); S.settings = S.store.settings(); renderSheet(); },
  "off-disable": () => { S.store.saveSettings({ offOptIn: false }); S.settings = S.store.settings(); S.sheet.offHtml = ""; stopScan(); renderSheet(); },
  scan: () => startScan(), "stop-scan": () => stopScan(),
  "edit-entry": t => openSheet({ kind: "entry", id: t.dataset.id }),
  "del-entry": () => { const date = S.date, snap = S.store.day(date); S.store.removeEntry(date, S.sheet.id); closeSheet(); toast("Entry deleted", () => { S.store.set("day." + date, snap); render(); }); },
  undo: () => { const u = S.undo; if (u) { u(); S.undo = null; $("#toast").hidden = true; } },
  chip: t => ask(t.dataset.q),
  "apply-adapt": () => {
    const a = ctx().adapt; if (!a.suggestion) return;
    S.profile.kcalAdjust = Math.max(-500, Math.min(500, (S.profile.kcalAdjust || 0) + a.suggestion.kcalDelta));
    S.store.saveProfile(S.profile); toast(`Target now ${targets(S.profile).kcal} kcal`); render();
  },
  "reset-adapt": () => { S.profile.kcalAdjust = 0; S.store.saveProfile(S.profile); render(); },
  "set-goal": t => { if (t.dataset.goal === S.profile.goal) return; if (!confirm("Change goal? This restarts your mesocycle and clears trend adjustments.")) return; S.profile.goal = t.dataset.goal; S.profile.kcalAdjust = 0; S.store.saveProfile(S.profile); S.store.resetStart(); render(); },
  "set-motive": t => { S.profile.motive = t.dataset.m; S.store.saveProfile(S.profile); render(); },
  "del-weight": t => { S.store.removeWeight(t.dataset.date); render(); },
  theme: t => { S.store.saveSettings({ theme: t.dataset.v }); S.settings = S.store.settings(); applyTheme(); render(); },
  export: () => {
    const blob = new Blob([JSON.stringify(S.store.exportAll(), null, 2)], { type: "application/json" }), a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `portion-daily-${S.store.user}-${isoDate()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
  import: () => $("#importFile").click(),
  "delete-all": () => { if (!confirm(`Delete profile “${S.store.user}” and all its data from this browser? Export first if unsure.`)) return; users.remove(storage, S.store.user); location.reload(); },
  "switch-user": t => { users.setActive(storage, t.dataset.u); loadUser(t.dataset.u); },
  "add-user": () => openOnboarding(""),
  "onb-goal": t => { document.querySelectorAll("#goalSeg button").forEach(b => b.setAttribute("aria-pressed", String(b === t))); $("#onb input[name=goal]").value = t.dataset.goal; },
  "onb-next": () => {
    const f = $("#onb"), step = S.sheet.step, cur = f.querySelector(`[data-step="${step}"]`);
    for (const el of cur.querySelectorAll("input,select")) if (!el.reportValidity()) return;
    if (step === 1) { const nm = new FormData(f).get("name").trim(); if (users.list(storage).includes(nm)) { toast("That profile name is taken"); return; } }
    captureOnb(); S.sheet.step = step + 1; renderSheet();
  },
  "onb-back": () => { captureOnb(); S.sheet.step = Math.max(1, S.sheet.step - 1); renderSheet(); },
};
function captureOnb() {
  const f = $("#onb"), fd = new FormData(f), sh = S.sheet, units = fd.get("units") || sh.draft?.units || "metric";
  const d = { ...(sh.draft || {}) };
  if (fd.has("name")) sh.name = fd.get("name");
  for (const k of ["sex", "age", "units", "activity", "goal", "skill", "motive"]) if (fd.has(k)) d[k] = k === "age" ? +fd.get(k) : fd.get(k);
  if (fd.has("weight")) Object.assign(d, readBody(fd, units));
  sh.draft = d;
}

function ask(q) {
  q = String(q || "").trim(); if (!q) return;
  const r = answer(q, ctx()); S.chat.push({ who: "me", text: q }, { who: "ai", text: r.text }); S.chips = r.chips; render(); document.querySelector('form[data-form="ask"] input')?.focus();
}

// ---------- forms ----------
const FORMS = {
  onboard: f => {
    captureOnb(); const fd = new FormData(f), sh = S.sheet, d = sh.draft, name = sh.name.trim();
    if (!name || users.list(storage).includes(name)) { toast("Pick a unique profile name"); return; }
    const banned = String(fd.get("banned") || "").split(",").map(s => s.trim()).filter(Boolean).slice(0, 40);
    const profile = { name, sex: d.sex, age: d.age, kg: d.kg, cm: d.cm, units: d.units, activity: d.activity, goal: d.goal, skill: d.skill, motive: d.motive, kcalAdjust: 0,
      rules: { allergens: fd.getAll("allergen"), diet: fd.get("diet") || "none", kosher: fd.has("kosher"), histamine: fd.has("histamine"), banned } };
    users.setActive(storage, name); S.store = makeStore(storage, name); S.store.saveProfile(profile); S.store.resetStart();
    S.profile = profile; S.settings = S.store.settings(); S.date = isoDate(); S.view = "today"; S.chat = [];
    S.store.logWeight(isoDate(), profile.kg); rebuildFoods(); applyTheme(); S.sheet = { kind: "closing" }; closeSheet(); render();
    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) navigator.serviceWorker.register("./sw.js").catch(() => {});
    toast(`Targets set: ${targets(profile).kcal} kcal/day`);
  },
  profile: f => {
    const fd = new FormData(f), units = fd.get("units"), b = readBody(fd, units);
    Object.assign(S.profile, { sex: fd.get("sex"), age: +fd.get("age"), units, activity: fd.get("activity"), skill: fd.get("skill"), kg: b.kg, cm: b.cm });
    S.store.saveProfile(S.profile); S.store.logWeight(isoDate(), b.kg); toast("Profile saved"); render();
  },
  rules: f => {
    const fd = new FormData(f), banned = String(fd.get("banned") || "").split(",").map(s => s.trim()).filter(Boolean).slice(0, 40);
    S.profile.rules = { allergens: fd.getAll("allergen"), diet: fd.get("diet"), kosher: fd.has("kosher"), histamine: fd.has("histamine"), banned };
    S.store.saveProfile(S.profile); toast("Rules saved"); render();
  },
  provider: f => {
    const url = String(new FormData(f).get("url") || "").trim();
    if (url && !/^https:\/\//i.test(url)) { toast("URL must start with https://"); return; }
    S.store.saveSettings({ providerUrl: url }); S.settings = S.store.settings(); toast(url ? "Provider saved" : "Provider removed"); render();
  },
  weight: f => {
    const fd = new FormData(f), date = fd.get("date"), kg = wParse(+fd.get("w"));
    if (!(kg > 20 && kg < 400) || !date) return;
    S.store.logWeight(date, kg); const ws = S.store.weights(); if (ws[ws.length - 1].date === date) { S.profile.kg = kg; S.store.saveProfile(S.profile); }
    toast("Weight logged"); render();
  },
  ask: f => { const q = new FormData(f).get("q"); ask(q); },
  entry: f => {
    const fd = new FormData(f), g = +fd.get("grams"), sh = S.sheet; if (!(g > 0)) return;
    const n = nutrients({ kcal: sh.per.kcal, p: sh.per.p, c: sh.per.c, f: sh.per.f, fiber: sh.per.fiber }, g);
    S.store.updateEntry(S.date, sh.id, { grams: g, meal: fd.get("meal"), ...n, per100: sh.per }); closeSheet();
  },
  custom: f => {
    const fd = new FormData(f), num = k => Math.max(0, +fd.get(k) || 0), per100 = fd.get("basis") === "100", sg = +fd.get("sg");
    if (!per100 && !(sg > 0)) { toast("Enter the serving size in grams"); return; }
    const k = per100 ? 1 : 100 / sg;
    const food = S.store.addUserFood({ name: String(fd.get("name")).trim(), kcal: Math.round(num("kcal") * k), p: n1(num("p") * k), c: n1(num("c") * k), f: n1(num("f") * k), fiber: n1(num("fiber") * k), tags: fd.getAll("tag"), ingredients: String(fd.get("ing") || ""), serving: per100 ? undefined : { label: "1 serving", g: sg } });
    rebuildFoods(); S.sheet.food = food; S.sheet.amount = null; S.sheet.unit = null; renderSheet();
  },
  "off-search": f => { const q = String(new FormData(f).get("q") || "").trim(); if (q) { S.sheet.offQ = q; offSearch(q); } },
  "off-barcode": f => offBarcode(String(new FormData(f).get("code") || "").trim()),
};

// ---------- event wiring ----------
document.addEventListener("click", e => { const t = e.target.closest("[data-act]"); if (t && !t.disabled) ACTIONS[t.dataset.act]?.(t, e); });
document.addEventListener("submit", e => { const f = e.target.closest("form[data-form]"); if (f) { e.preventDefault(); FORMS[f.dataset.form]?.(f); } });
document.addEventListener("input", e => {
  const k = e.target.dataset?.input; if (!k) return;
  if (k === "q") { S.sheet.q = e.target.value; fillResults(); }
  else if (k === "portion") updatePortion();
  else if (k === "entry-grams") updateEntryMacros();
  else if (k === "desc-grams") {
    const est = S.sheet.est, i = est.items[+e.target.dataset.k], g = parseFloat(e.target.value); if (!i || !(g > 0)) return;
    recomputeItem(i, g); $("#dk" + e.target.dataset.k).textContent = i.kcal;
    const t = sumEntries(est.items); $("#dTot").innerHTML = `<b>${t.kcal} kcal</b> · P ${t.protein} · C ${t.carbs} · F ${t.fat}`;
  }
});
document.addEventListener("change", e => {
  const k = e.target.dataset?.change;
  if (e.target.id === "importFile") {
    const file = e.target.files[0]; if (!file) return;
    file.text().then(txt => { try { S.store.importAll(JSON.parse(txt)); loadUser(S.store.user); toast("Imported"); } catch { toast("That file isn't a Portion Daily export"); } });
    return;
  }
  if (!k) return;
  if (k === "meal") { S.sheet.meal = e.target.value; if (S.sheet.food) updatePortion(); }
  else if (k === "portion") updatePortion();
  else if (k === "units") {
    const form = e.target.closest("form"), fd = new FormData(form), old = form.dataset.units || "metric", nu = e.target.value;
    let body; try { body = readBody(fd, old); } catch { body = null; }
    if (!body || !(body.kg > 0)) body = { kg: S.sheet?.draft?.kg ?? S.profile?.kg ?? 75, cm: S.sheet?.draft?.cm ?? S.profile?.cm ?? 175 };
    if (S.sheet?.kind === "onboard") { S.sheet.draft = { ...(S.sheet.draft || {}), units: nu, ...body }; }
    $("#bodyFields").innerHTML = bodyFields(nu, body.kg, body.cm);
    form.dataset.units = nu;
  }
});

boot();
