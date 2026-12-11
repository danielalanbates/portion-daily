// Portion Daily — weight trend + adaptive targets (PATHWAYS step 2). No DOM.
// © All rights reserved, Daniel Alan Bates. https://batesai.org/portion-daily
// Stall rule (docs/COACHING_SCIENCE.md): no trend change in 2–3 weeks → adjust intake ±10%, never an overhaul.
import { daysBetween } from "./core.js";

/** points: [{date:"YYYY-MM-DD", kg}] (any order, duplicates → last wins). Returns EMA-smoothed [{date,kg,trend}]. */
export function smooth(points, alpha = 0.2) {
  const byDay = new Map();
  for (const p of points) if (Number.isFinite(p.kg)) byDay.set(p.date, p.kg);
  const sorted = [...byDay].sort((a, b) => a[0].localeCompare(b[0])).map(([date, kg]) => ({ date, kg }));
  let prev = null, prevDate = null;
  return sorted.map(p => {
    if (prev == null) prev = p.kg;
    else {
      const gap = Math.max(1, daysBetween(prevDate, p.date));
      const a = 1 - Math.pow(1 - alpha, gap); // fewer weigh-ins ≠ more noise-chasing
      prev = prev + a * (p.kg - prev);
    }
    prevDate = p.date;
    return { ...p, trend: Math.round(prev * 100) / 100 };
  });
}

/** Least-squares slope of the smoothed trend over the last `days`, in kg/week. null when there isn't enough data. */
export function weeklyRate(points, days = 21, today) {
  const s = smooth(points);
  if (!s.length) return null;
  const end = today || s[s.length - 1].date;
  const win = s.filter(p => daysBetween(p.date, end) <= days && daysBetween(p.date, end) >= 0);
  if (win.length < 4) return null;
  const x0 = win[0].date;
  const xs = win.map(p => daysBetween(x0, p.date)), ys = win.map(p => p.trend);
  const span = xs[xs.length - 1] - xs[0];
  if (span < 10) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, den = 0;
  xs.forEach((x, i) => { num += (x - mx) * (ys[i] - my); den += (x - mx) ** 2; });
  return den ? Math.round((num / den) * 7 * 100) / 100 : null;
}

const GOAL_BAND = { cut: [-1.0, -0.25], maintain: [-0.25, 0.25], surplus: [0.1, 0.5] }; // % bodyweight / week

/**
 * -> { status: "need-data"|"on-track"|"stalled"|"too-fast"|"too-slow"|"drifting", rateKgWk, ratePct, message, suggestion }
 * suggestion = { kcalDelta, newKcal } or null. Never more than ±10% of current target.
 */
export function adaptTargets(profile, points, tg, today) {
  const rate = weeklyRate(points, 21, today);
  if (rate == null) return { status: "need-data", rateKgWk: null, ratePct: null, suggestion: null, message: "Log your weight a few times a week for ~2 weeks and I'll read the trend (a single weigh-in is noise)." };
  const ratePct = Math.round((rate / profile.kg) * 10000) / 100;
  const [lo, hi] = GOAL_BAND[profile.goal] || GOAL_BAND.maintain;
  const cap = Math.round(tg.kcal * 0.1);
  const step = d => { const k = Math.max(-cap, Math.min(cap, Math.round(d / 10) * 10)); return k ? { kcalDelta: k, newKcal: tg.kcal + k } : null; };
  const fmt = x => (x > 0 ? "+" : "") + x.toFixed(2);
  const base = { rateKgWk: rate, ratePct };
  if (ratePct >= lo && ratePct <= hi) return { ...base, status: "on-track", suggestion: null, message: `Trend ${fmt(rate)} kg/wk (${fmt(ratePct)}%) is right in the ${profile.goal} window. Change nothing.` };
  if (profile.goal === "cut") {
    if (ratePct > hi) return { ...base, status: "stalled", suggestion: step(-cap), message: `Trend ${fmt(rate)} kg/wk — the cut has stalled. Stall rule: trim ~${cap} kcal/day (10%), recheck in 2 weeks. If adherence is the issue, fix that first.` };
    return { ...base, status: "too-fast", suggestion: step(Math.round(cap / 2)), message: `Trend ${fmt(rate)} kg/wk is faster than ~1% of bodyweight per week. Add back ~${Math.round(cap / 2)} kcal/day to protect muscle and adherence.` };
  }
  if (profile.goal === "surplus") {
    if (ratePct < lo) return { ...base, status: "too-slow", suggestion: step(cap), message: `Trend ${fmt(rate)} kg/wk — gain is stalled. Add ~${cap} kcal/day (10%) and recheck in 2 weeks.` };
    return { ...base, status: "too-fast", suggestion: step(-Math.round(cap / 2)), message: `Trend ${fmt(rate)} kg/wk is faster than lean-gain pace. Trim ~${Math.round(cap / 2)} kcal/day to limit fat gain.` };
  }
  // maintain: correct toward neutral using ~7700 kcal/kg
  const needed = -Math.round((rate * 7700) / 7);
  return { ...base, status: "drifting", suggestion: step(needed), message: `Trend ${fmt(rate)} kg/wk — weight is drifting while maintaining. A ~${Math.abs(step(needed)?.kcalDelta ?? 0)} kcal/day nudge brings it back.` };
}
