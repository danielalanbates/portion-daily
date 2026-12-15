// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — what the log says about consistency. Everything here
// measures PROCESS (did you log, did you weigh in), never worth. Rule ids
// refer to docs/portion-daily/SCIENCE.md sections I, J and K. Pure functions.

import { addDays, lastDays, startOfWeek, weekdayOf } from '../core/dates.js';
import { sumDay } from './nutrition.js';
import { LOGGING } from './constants.js';

/**
 * A "logged day": two or more eating occasions recorded, or 800 kcal or more.
 * @science J1
 */
export function isLoggedDay(day) {
  if (!day || !Array.isArray(day.entries) || !day.entries.length) return false;
  const meals = new Set(day.entries.map((e) => e.meal));
  if (meals.size >= LOGGING.MIN_OCCASIONS) return true;
  return sumDay(day).totals.kcal >= LOGGING.MIN_KCAL;
}

/** One row per day in [from … to]: { date, kcal, protein, logged, entries }. */
export function intakeSeries(days, dayKeys) {
  return dayKeys.map((date) => {
    const day = days[date];
    if (!day) return { date, kcal: 0, protein: 0, logged: false, entries: 0 };
    const { totals, count } = sumDay(day);
    return { date, kcal: totals.kcal, protein: totals.protein, logged: isLoggedDay(day), entries: count };
  });
}

/** Is a day's energy "on target"? Within ±10 % of the target. @science J5 J10 */
export function onTarget(kcal, targetKcal) {
  if (!(targetKcal > 0) || !(kcal > 0)) return false;
  return Math.abs(kcal - targetKcal) <= LOGGING.ON_TARGET_SHARE * targetKcal;
}

/** Is the protein floor cleared? At least 90 % of the target counts. @science J10 */
export function proteinMet(protein, targetG) {
  if (!(targetG > 0)) return false;
  return protein >= LOGGING.PROTEIN_MET_SHARE * targetG;
}

/**
 * Logging in one calendar week.
 * Returns { start, loggedDays, consistent, full } — consistent at four or
 * more logged days, full at six or more.
 * @science J1
 */
export function loggingWeek(days, anyDayInWeek, weekStart = 1) {
  const start = startOfWeek(anyDayInWeek, weekStart);
  let loggedDays = 0;
  for (let i = 0; i < 7; i++) if (isLoggedDay(days[addDays(start, i)])) loggedDays += 1;
  return { start, loggedDays, consistent: loggedDays >= LOGGING.CONSISTENT_DAYS, full: loggedDays >= LOGGING.TARGET_DAYS };
}

/**
 * Consistency without an all-or-nothing streak: the number of weeks in a row
 * (ending with the last complete week, or this week if it already qualifies)
 * with at least four logged days, and the share of logged days over the last
 * 28. A thin week ends the run of weeks; it never erases the monthly figure.
 * Returns { weeks, thisWeek: { loggedDays, consistent }, last28: { logged, of, share } }.
 * @science J1 K6
 */
export function consistency(days, today, weekStart = 1) {
  const thisWeek = loggingWeek(days, today, weekStart);
  let weeks = thisWeek.consistent ? 1 : 0;
  let cursor = addDays(thisWeek.start, -7);
  for (let i = 0; i < 520; i++) {
    const w = loggingWeek(days, cursor, weekStart);
    if (!w.consistent) break;
    weeks += 1;
    cursor = addDays(cursor, -7);
  }
  const window = lastDays(today, 28);
  const logged = window.filter((d) => isLoggedDay(days[d])).length;
  return { weeks, thisWeek: { loggedDays: thisWeek.loggedDays, consistent: thisWeek.consistent }, last28: { logged, of: 28, share: Math.round((logged / 28) * 100) / 100 } };
}

/**
 * Adherence over a window of day keys, for the weekly review.
 * Returns { days, loggedDays, loggedShare, meanKcal, meanProtein, meanVsTargetPct,
 *           onTargetDays, proteinMetDays, withinBand } where withinBand means the
 *           mean logged intake is within ±10 % of the target (rule H3).
 * @science H3 J1 J5
 */
export function adherence(days, dayKeys, targets) {
  const rows = intakeSeries(days, dayKeys);
  const logged = rows.filter((r) => r.logged);
  const n = logged.length;
  const meanKcal = n ? logged.reduce((s, r) => s + r.kcal, 0) / n : null;
  const meanProtein = n ? logged.reduce((s, r) => s + r.protein, 0) / n : null;
  const target = targets && targets.kcal > 0 ? targets.kcal : null;
  const meanVsTargetPct = meanKcal !== null && target ? Math.round(((meanKcal - target) / target) * 1000) / 10 : null;
  return {
    days: rows.length,
    loggedDays: n,
    loggedShare: rows.length ? Math.round((n / rows.length) * 100) / 100 : 0,
    meanKcal: meanKcal === null ? null : Math.round(meanKcal),
    meanProtein: meanProtein === null ? null : Math.round(meanProtein),
    meanVsTargetPct,
    onTargetDays: target ? logged.filter((r) => onTarget(r.kcal, target)).length : 0,
    proteinMetDays: targets && targets.proteinG > 0 ? logged.filter((r) => proteinMet(r.protein, targets.proteinG)).length : 0,
    withinBand: meanVsTargetPct !== null && Math.abs(meanVsTargetPct) <= LOGGING.ON_TARGET_SHARE * 100,
  };
}

/**
 * Weekend drift: in at least two of the last three complete weeks, mean
 * logged intake Friday–Sunday was more than 20 % above Monday–Thursday.
 * Information only; the caller shows it when the rate is also below target.
 * Returns { drift, weeks: [{ start, weekday, weekend, pct }] }.
 * @science I7
 */
export function weekendDrift(days, today) {
  const thisWeekStart = startOfWeek(today, 1);
  const weeks = [];
  for (let w = 1; w <= 3; w++) {
    const start = addDays(thisWeekStart, -7 * w);
    const kcalOn = (offsets) => {
      const vals = offsets.map((o) => days[addDays(start, o)]).filter(isLoggedDay).map((d) => sumDay(d).totals.kcal);
      return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    };
    const weekday = kcalOn([0, 1, 2, 3]);
    const weekend = kcalOn([4, 5, 6]);
    const pct = weekday && weekend ? Math.round(((weekend - weekday) / weekday) * 100) : null;
    weeks.push({ start, weekday: weekday === null ? null : Math.round(weekday), weekend: weekend === null ? null : Math.round(weekend), pct });
  }
  const high = weeks.filter((w) => w.pct !== null && w.pct > LOGGING.WEEKEND_DRIFT_PCT).length;
  return { drift: high >= 2, weeks };
}

/** Foods logged in the last `daysBack` days, most recent first, one row per food: [{ key, name, brand, per100, foodId, grams, portionLabel, qty, meal, lastDate, times }]. */
export function recentFoods(days, today, daysBack = 30, limit = 60) {
  const seen = new Map();
  for (const date of lastDays(today, daysBack).reverse()) {
    const day = days[date];
    if (!day) continue;
    for (const e of [...day.entries].reverse()) {
      if (e.quick) continue;
      const key = e.foodId || `name:${e.name.toLowerCase()}|${(e.brand || '').toLowerCase()}`;
      const minutes = clockMinutes(e.at);
      const hit = seen.get(key);
      if (hit) {
        hit.times += 1;
        hit.meals[e.meal] = (hit.meals[e.meal] || 0) + 1;
        if (minutes !== null) hit.minutes.push(minutes);
        continue;
      }
      seen.set(key, { key, name: e.name, brand: e.brand || '', per100: e.per100, foodId: e.foodId || null, source: e.source, grams: e.grams, portionLabel: e.portionLabel || null, qty: e.qty || null, meal: e.meal, lastDate: date, times: 1,
        meals: { [e.meal]: 1 }, minutes: minutes === null ? [] : [minutes] });
    }
  }
  return [...seen.values()].slice(0, limit);
}

/** 'HH:MM' to minutes after midnight, or null. */
function clockMinutes(at) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(at || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Shortest distance between two clock times in minutes (23:30 and 00:30 are 60 apart). */
function clockGap(a, b) {
  const d = Math.abs(a - b) % 1440;
  return Math.min(d, 1440 - d);
}

/**
 * Orders recentFoods() output by how likely each food is the one wanted now (rule J11 in SCIENCE.md).
 * Four signals, each 0..1, weighted: how often it was logged (diminishing), how recently (one-week
 * half-life), how often it was logged in this meal, and how close its usual logging time is to now.
 * A food eaten every breakfast rises to the top at breakfast and sinks at dinner. Ties keep the
 * most recent first. Pure function: same input, same order.
 */
export function rankRecents(recents, { meal = null, minutes = null, today } = {}) {
  const maxTimes = recents.reduce((m, r) => Math.max(m, r.times || 1), 1);
  const scored = recents.map((r, index) => {
    const times = r.times || 1;
    const often = Math.log1p(times) / Math.log1p(maxTimes);
    const daysAgo = today && r.lastDate ? Math.max(0, daysBetween(r.lastDate, today)) : 0;
    const recent = Math.pow(0.5, daysAgo / 7);
    const meals = r.meals || (r.meal ? { [r.meal]: 1 } : {});
    const inMeal = meal ? (meals[meal] || 0) / times : 0;
    let near = 0;
    const list = r.minutes || [];
    if (Number.isFinite(minutes) && list.length) {
      const gaps = list.map((t) => clockGap(t, minutes)).sort((a, b) => a - b);
      near = Math.max(0, 1 - gaps[Math.floor(gaps.length / 2)] / 180);
    }
    const score = 1.0 * often + 1.2 * recent + 2.0 * inMeal + 1.0 * near;
    return { r, score, index };
  });
  scored.sort((a, b) => (b.score - a.score) || (a.index - b.index));
  return scored.map((x) => x.r);
}

function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
}

/** Which meal a new entry most likely belongs to: the first meal whose time has not passed by more than 90 minutes, else the last. */
export function mealForTime(mealNames, mealTimes, minutesNow) {
  for (let i = 0; i < mealNames.length; i++) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(mealTimes[i] || '');
    if (!m) continue;
    const t = Number(m[1]) * 60 + Number(m[2]);
    if (minutesNow <= t + 90) return mealNames[i];
  }
  return mealNames[mealNames.length - 1];
}

/** Average over the days of a week that have a value: used for the weekday pattern chart. Returns seven numbers (Mon…Sun) or nulls. */
export function weekdayPattern(days, today, weeks = 8) {
  const sums = Array(7).fill(0);
  const counts = Array(7).fill(0);
  for (const date of lastDays(today, weeks * 7)) {
    const day = days[date];
    if (!isLoggedDay(day)) continue;
    const i = (weekdayOf(date) + 6) % 7;
    sums[i] += sumDay(day).totals.kcal;
    counts[i] += 1;
  }
  return sums.map((s, i) => (counts[i] ? Math.round(s / counts[i]) : null));
}
