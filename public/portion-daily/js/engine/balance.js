// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the weekly balance: keeps track of calories eaten above the
// target over the last seven days and turns them into steps the user can take
// that are not restriction: more fiber and vegetables, a step goal inside the
// healthy range, and (only if the user switches it on) a small, capped
// spreading of the extra over the next few days.
//
// Limits (SCIENCE.md I1, K7, K7a, M1, M5, D1, S4/S8):
//   - nothing here runs when the app is not showing numbers, when there is no
//     deficit allowed (any S4 state, ED-safe mode, under 18), or in the S8
//     caution group;
//   - steps are never turned into "calories burned", and the step goal never
//     goes above the M1 range (10,000, or 8,000 at 60 and over);
//   - spreading is opt-in, moves at most 10% of a day and 15% of the week, is
//     spread over at least three days, never takes a day below the D1 floor,
//     and lasts only while the extra is inside the seven-day window.
// Pure functions.

import { addDays } from '../core/dates.js';
import { sumDay } from './nutrition.js';
import { isLoggedDay } from './insights.js';
import { fiberTarget } from './targets.js';

export const BALANCE = {
  WINDOW_DAYS: 7,              // I1  the weekly budget
  MIN_SHARE: 0.1,              // ignore a net extra under 10% of one day (logging noise, J5)
  MIN_KCAL: 150,
  SPREAD_DAYS: 3,              // the extra is spread over at least three days
  SPREAD_MAX_DAY_SHARE: 0.1,   // at most 10% off any one day
  SPREAD_MAX_WEEK_SHARE: 0.15, // I1  at most 15% of the week's energy moved
  FIBER_STEP_G: 5,             // fiber aim +5 g, +8 g after half a day or more extra
  FIBER_BIG_STEP_G: 8,
  FIBER_MAX_G: 50,
  STEPS_STEP: 1000,            // M1
  STEPS_RANGE: { low: 7000, high: 10000 },
  STEPS_RANGE_60: { low: 6000, high: 8000 },
};

/** Is the balance allowed for this user at all? Returns null when it is, or a short reason. */
export function balanceOff(safety, trackingMode) {
  if (!safety) return 'safety';
  if (!['calories', 'macros', 'micros'].includes(trackingMode)) return 'mode';
  if (safety.allow.targets === false || safety.allow.manualTargets === false) return 'numbersOff';
  if (safety.mode === 'edSafe' || safety.mode === 'minor') return 'numbersOff';
  if (safety.allow.deficit === false || (safety.limits && safety.limits.noUpperEnergyLimit)) return 'noDeficit';
  if (safety.caution) return 'caution';
  return null;
}

/** Steps logged on the seven days before today: { avg, days } or null. */
export function stepsAverage(days, today) {
  const vals = [];
  for (let i = 1; i <= BALANCE.WINDOW_DAYS; i++) {
    const d = days[addDays(today, -i)];
    if (d && Number.isFinite(d.steps) && d.steps > 0) vals.push(Math.min(d.steps, 12500));
  }
  if (!vals.length) return null;
  return { avg: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length), days: vals.length };
}

/** Active calories logged on the seven days before today: { avg, days } or null. Shown only; never added to food (rule M4). */
export function activeKcalAverage(days, today) {
  const vals = [];
  for (let i = 1; i <= BALANCE.WINDOW_DAYS; i++) {
    const d = days[addDays(today, -i)];
    if (d && Number.isFinite(d.activeKcal) && d.activeKcal > 0) vals.push(d.activeKcal);
  }
  if (!vals.length) return null;
  return { avg: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length), days: vals.length };
}

/**
 * The step goal for today (rule M1): start from the 7-day average and add
 * 1,000, up to the healthy range; `nudge` (after extra calories) adds one more
 * step of 1,000 but never past the top of the range. Null without step data,
 * or when the average is already at the top of the range.
 */
export function stepGoal(avg, age, nudge = false) {
  if (!Number.isFinite(avg)) return null;
  const range = Number.isFinite(age) && age >= 60 ? BALANCE.STEPS_RANGE_60 : BALANCE.STEPS_RANGE;
  if (avg >= range.high) return null;
  const base = Math.ceil(avg / 500) * 500 + BALANCE.STEPS_STEP;
  const goal = Math.min(range.high, base + (nudge ? BALANCE.STEPS_STEP : 0));
  return { goal, range };
}

/**
 * The weekly balance.
 *   days, today, targetKcal, fiberG (today's targets), floorKcal (D1),
 *   safety, trackingMode, spread (the user's opt-in), age, stepsOn (tracker on),
 *   targetOn(dayKey) → that day's own energy target, when the week is shaped (optional)
 * Returns null when off or when there is nothing to balance, else
 *   { overKcal, priorKcal, todayKcal, loggedDays, share, fiberG, steps, spread, tips }.
 */
export function weekBalance({ days, today, targetKcal, fiberG = null, floorKcal = 0, safety, trackingMode, spread = false, age = null, stepsOn = false, targetOn = null }) {
  if (balanceOff(safety, trackingMode)) return null;
  if (!(targetKcal > 0)) return null;
  let prior = 0;
  let loggedDays = 0;
  for (let i = 1; i <= BALANCE.WINDOW_DAYS; i++) {
    const key = addDays(today, -i);
    const day = days[key];
    if (!isLoggedDay(day)) continue;          // an unlogged day says nothing about intake
    loggedDays++;
    // With a shaped week (engine/week.js) each day is judged against its own target: a planned higher day is not "extra".
    const was = targetOn ? targetOn(key) : targetKcal;
    prior += sumDay(day).totals.kcal - (was > 0 ? was : targetKcal);
  }
  const todayKcal = Math.max(0, sumDay(days[today]).totals.kcal - targetKcal);
  const over = Math.max(0, prior) + todayKcal;  // under-target days earlier in the week count against the extra
  const threshold = Math.max(BALANCE.MIN_KCAL, BALANCE.MIN_SHARE * targetKcal);
  if (over < threshold) return null;
  const share = over / targetKcal;

  // Fiber: a little more, from vegetables, beans, fruit and whole grains. Fills you up for few calories.
  const baseFiber = Number.isFinite(fiberG) ? fiberG : fiberTarget(targetKcal);
  const fiber = Math.min(Math.max(baseFiber, BALANCE.FIBER_MAX_G), baseFiber + (share >= 0.5 ? BALANCE.FIBER_BIG_STEP_G : BALANCE.FIBER_STEP_G));

  // Steps: only with step data, only toward the M1 range, never priced in calories (M5, K7a).
  const avg = stepsOn ? stepsAverage(days, today) : null;
  const goal = avg ? stepGoal(avg.avg, age, true) : null;

  // Spreading (opt-in, I1): only the extra from earlier days, so today's own meals never lower today's target.
  let spreadOut = { on: false, allowed: safety.allow.flexWeek !== false };
  const priorOver = Math.max(0, prior);
  if (spread && spreadOut.allowed && priorOver >= threshold) {
    const perDayWanted = priorOver / BALANCE.SPREAD_DAYS;
    const perDayCap = Math.min(BALANCE.SPREAD_MAX_DAY_SHARE * targetKcal, (BALANCE.SPREAD_MAX_WEEK_SHARE * BALANCE.WINDOW_DAYS * targetKcal) / BALANCE.SPREAD_DAYS);
    const room = Math.max(0, targetKcal - (floorKcal || 0));
    const perDay = Math.floor(Math.min(perDayWanted, perDayCap, room) / 10) * 10;
    if (perDay >= 10) spreadOut = { on: true, allowed: true, perDayKcal: perDay, targetKcal: targetKcal - perDay };
  }

  const tips = [
    { id: 'fiber', rule: 'F7', text: `Aim for about ${fiber} g of fiber for now. Vegetables, beans, berries and whole grains fill you up for few calories.` },
    { id: 'vegFirst', rule: 'K7a', text: 'Coach picks lean on vegetables and protein this week. Starting a meal with them helps you feel full sooner.' },
    goal
      ? { id: 'steps', rule: 'M1', text: `A step goal of ${goal.goal.toLocaleString('en-US')} today (your recent average is ${avg.avg.toLocaleString('en-US')}). Walking helps appetite and health; it is not for "burning off" food.` }
      : { id: 'walk', rule: 'M1', text: 'A 10-minute walk after your next meal is a good habit for appetite and blood sugar.' },
    { id: 'normal', rule: 'K7', text: 'No skipping meals and no extra workouts to make up for it. The next planned meal is all it takes.' },
  ];
  return { overKcal: Math.round(over), priorKcal: Math.round(priorOver), todayKcal: Math.round(todayKcal), loggedDays, share, fiberG: fiber, steps: goal ? { ...goal, avg: avg.avg } : null, spread: spreadOut, tips };
}

/** Today's working targets: the targets in force with the balance applied (fiber aim, and a spread only when opted in). */
export function dayTargets(targets, balance) {
  if (!balance) return targets;
  const out = { ...targets, fiberG: balance.fiberG };
  if (balance.spread.on) {
    const cut = targets.kcal - balance.spread.targetKcal;
    out.kcal = balance.spread.targetKcal;
    // Take the calories from fat and carbohydrate in proportion; protein (a floor) is untouched.
    const f = Number.isFinite(targets.fatG) ? targets.fatG * 9 : 0;
    const c = Number.isFinite(targets.carbsG) ? targets.carbsG * 4 : 0;
    if (f + c > 0) {
      if (Number.isFinite(targets.fatG)) out.fatG = Math.max(0, Math.round(targets.fatG - (cut * (f / (f + c))) / 9));
      if (Number.isFinite(targets.carbsG)) out.carbsG = Math.max(0, Math.round(targets.carbsG - (cut * (c / (f + c))) / 4));
    }
  }
  return out;
}
