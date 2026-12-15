// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the nutrition report: what the diary says over a stretch of
// days. It describes; it never judges. Averages are over LOGGED days only
// (J1), because an unlogged day is a gap in the record, not a day of eating
// nothing. Logged intake is never treated as true intake (J7): the report says
// "logged", and nothing here feeds the plan. Rule ids refer to
// docs/portion-daily/SCIENCE.md. Pure functions.

import { sumDay, byMeal, entryTotals, macroSplit } from './nutrition.js';
import { isLoggedDay, onTarget, proteinMet } from './insights.js';

export const REPORT = {
  SPANS: [7, 30],
  TOP_FOODS: 5,
  /** A food has to appear on this many days to count as a habit rather than a one-off. */
  MIN_DAYS_FOR_REGULAR: 2,
};

const r0 = (n) => Math.round(n);
const mean = (list) => (list.length ? list.reduce((s, v) => s + v, 0) / list.length : 0);

function foodKey(e) {
  return String(e.name || '').trim().toLowerCase();
}

/**
 * The report for a list of day keys.
 * Returns {
 *   days, loggedDays,
 *   mean: { kcal, protein, carbs, fat, fiber } | null     (per logged day)
 *   split: { protein, carbs, fat, alcohol } | null        (share of energy, %)
 *   onTargetDays, proteinMetDays, fiberPer1000,
 *   meals: [{ meal, kcal, share }]                        (share of logged energy, %)
 *   topFoods: [{ name, days, times, kcal, share }]        (by energy)
 *   proteinFoods: [{ name, days, times, protein, share }] (by protein)
 *   regulars: [{ name, days, times }]                     (by how often, no numbers)
 * }
 * @science J1 J5 J7 J10 F7
 */
export function nutritionReport(days, dayKeys, { mealNames = [], targets = null } = {}) {
  const logged = dayKeys.filter((k) => isLoggedDay(days[k]));
  const out = {
    days: dayKeys.length, loggedDays: logged.length, mean: null, split: null,
    onTargetDays: 0, proteinMetDays: 0, fiberPer1000: null, meals: [], topFoods: [], proteinFoods: [], regulars: [],
  };
  // How often each food shows up counts every day with entries: one snack is still a food you ate.
  const foods = new Map();
  for (const k of dayKeys) {
    const day = days[k];
    if (!day || !Array.isArray(day.entries)) continue;
    const countForEnergy = logged.includes(k);
    for (const e of day.entries) {
      const key = foodKey(e);
      if (!key) continue;
      const t = entryTotals(e);
      const row = foods.get(key) || { name: String(e.name).trim(), dayKeys: new Set(), times: 0, kcal: 0, protein: 0 };
      row.dayKeys.add(k);
      row.times += 1;
      if (countForEnergy) { row.kcal += t.kcal || 0; row.protein += t.protein || 0; }
      foods.set(key, row);
    }
  }
  const foodRows = [...foods.values()].map((f) => ({ name: f.name, days: f.dayKeys.size, times: f.times, kcal: f.kcal, protein: f.protein }));
  out.regulars = foodRows.filter((f) => f.days >= REPORT.MIN_DAYS_FOR_REGULAR)
    .sort((a, b) => b.days - a.days || b.times - a.times || a.name.localeCompare(b.name))
    .slice(0, REPORT.TOP_FOODS).map(({ name, days: d, times }) => ({ name, days: d, times }));
  if (!logged.length) return out;

  const totals = logged.map((k) => sumDay(days[k]).totals);
  out.mean = {
    kcal: r0(mean(totals.map((t) => t.kcal))),
    protein: r0(mean(totals.map((t) => t.protein))),
    carbs: r0(mean(totals.map((t) => t.carbs))),
    fat: r0(mean(totals.map((t) => t.fat))),
    fiber: r0(mean(totals.map((t) => t.fiber || 0))),
  };
  const sum = { protein: 0, carbs: 0, fat: 0, alcohol: 0, kcal: 0 };
  for (const t of totals) { sum.protein += t.protein; sum.carbs += t.carbs; sum.fat += t.fat; sum.alcohol += t.alcohol || 0; sum.kcal += t.kcal; }
  out.split = macroSplit(sum);
  out.fiberPer1000 = out.mean.kcal > 0 ? Math.round((out.mean.fiber / out.mean.kcal) * 10000) / 10 : null;
  if (targets && targets.kcal > 0) out.onTargetDays = totals.filter((t) => onTarget(t.kcal, targets.kcal)).length;
  if (targets && targets.proteinG > 0) out.proteinMetDays = totals.filter((t) => proteinMet(t.protein, targets.proteinG)).length;

  const mealKcal = new Map();
  for (const k of logged) for (const m of byMeal(days[k], mealNames)) mealKcal.set(m.meal, (mealKcal.get(m.meal) || 0) + m.totals.kcal);
  const order = [...mealNames, ...[...mealKcal.keys()].filter((m) => !mealNames.includes(m))];
  out.meals = order.filter((m) => (mealKcal.get(m) || 0) > 0)
    .map((m) => ({ meal: m, kcal: r0(mealKcal.get(m) / logged.length), share: sum.kcal > 0 ? r0((mealKcal.get(m) / sum.kcal) * 100) : 0 }));

  const proteinSum = sum.protein;
  out.topFoods = foodRows.filter((f) => f.kcal > 0).sort((a, b) => b.kcal - a.kcal).slice(0, REPORT.TOP_FOODS)
    .map((f) => ({ name: f.name, days: f.days, times: f.times, kcal: r0(f.kcal / logged.length), share: sum.kcal > 0 ? r0((f.kcal / sum.kcal) * 100) : 0 }));
  out.proteinFoods = foodRows.filter((f) => f.protein > 0).sort((a, b) => b.protein - a.protein).slice(0, 3)
    .map((f) => ({ name: f.name, days: f.days, times: f.times, protein: r0(f.protein / logged.length), share: proteinSum > 0 ? r0((f.protein / proteinSum) * 100) : 0 }));
  return out;
}

/** The days that carry a note, newest first: [{ date, note }]. */
export function notedDays(days, { limit = 60 } = {}) {
  return Object.keys(days || {}).filter((k) => days[k] && typeof days[k].note === 'string' && days[k].note.trim())
    .sort().reverse().slice(0, limit).map((date) => ({ date, note: days[date].note.trim() }));
}
