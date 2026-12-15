// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — one call that turns the stored state into everything a
// screen or the coach needs for "now": trend weight, the safety verdict, the
// energy estimate, the phase in force and today's targets. Pure; the result
// is cached per (state.meta.updatedAt, day) by the caller-facing `derive`.

import { addDays, lastDays, minutesOf, weekdayOf } from '../core/dates.js';
import { ENERGY, PHASE, TREND } from './constants.js';
import { trendSeries, latest, weeklyRate, weighInsInWindow } from './trend.js';
import { formulaTdee, observedTdee, blendTdee, energyDensity, fatMassKg } from './energy.js';
import { evaluate as evaluateSafety, failClosed, floorFor, ageOf } from './safety.js';
import { weekBalance, dayTargets } from './balance.js';
import { weekShape, shapedTargets, kcalOn, isHighDay } from './week.js';

// Set when the daily upkeep failed (main.js): until a reload, nothing is shown (rule S1).
let fault = false;
export function setSafetyFault(value) { fault = !!value; cache = { stamp: null, today: null, value: null }; }
export const safetyFault = () => fault;

function safeVerdict(state, today, kg) {
  if (fault) return failClosed();
  try {
    return evaluateSafety(state, today, kg);
  } catch (e) {
    return failClosed();
  }
}
import { computeTargets, deficitCap } from './targets.js';
import { sumDay, remaining } from './nutrition.js';
import { intakeSeries, isLoggedDay } from './insights.js';

/**
 * The phase kind in force today. A stored phase wins. Without one, a new
 * user gets a 14-day baseline at maintenance, then the phase their goal asks for.
 * (engine/phases.js owns starting, ending and scheduling phases.)
 * @science G10
 */
export function phaseKindFor(state, today) {
  const phase = state.plan && state.plan.phase;
  if (phase && phase.kind) return phase.kind;
  const goal = state.goal || {};
  const start = goal.startDate || (state.meta.onboardedAt ? state.meta.onboardedAt.slice(0, 10) : null);
  if (start && today < addDays(start, PHASE.BASELINE_DAYS)) return 'maintenance';
  return { lose: 'loss', gain: 'gain', recomp: 'recomp', maintain: 'maintenance', habits: 'habits' }[goal.type] || 'maintenance';
}

/**
 * The day the current energy regime began (a deficit, a surplus or a diet
 * break started), or null while the user is still in the opening baseline.
 * The 14 days after it are mostly water shifting, so trend-based estimates
 * skip them. The baseline itself is not a change of diet and needs no wait:
 * it is the data the first estimate is made from.
 * @science A6 B6 G10
 */
export function transitionDay(state, today) {
  const phase = state.plan && state.plan.phase;
  if (phase && phase.startDate) return phase.reason === 'baseline' ? null : phase.startDate;
  const goal = state.goal || {};
  const start = goal.startDate || (state.meta.onboardedAt ? state.meta.onboardedAt.slice(0, 10) : null);
  if (!start || !['lose', 'gain', 'recomp'].includes(goal.type)) return null;
  const changed = addDays(start, PHASE.BASELINE_DAYS);
  return today >= changed ? changed : null;
}

/** The day from which trend-based estimates are trusted again: 14 days after the last transition. */
export function settleUntil(state, today) {
  const day = transitionDay(state, today);
  return day ? addDays(day, ENERGY.SETTLE_DAYS) : null;
}

/**
 * The observed energy estimate, from the best window available: the trailing
 * 21 days when they are clear of a transition; otherwise the last 14 days
 * before the transition (for a new user, the baseline fortnight).
 * @science A6
 */
function observedNow(state, today, series, rho) {
  const yesterday = addDays(today, -1);
  const intake = intakeSeries(state.days, lastDays(yesterday, ENERGY.BLEND_LOOKBACK_DAYS));
  const trailing = observedTdee({
    intake, series, endDay: yesterday, rho,
    settleUntil: settleUntil(state, today),
    weighIns: weighInsInWindow(state.weights, yesterday, ENERGY.OBS_WINDOW_DAYS),
  });
  const validDays = intake.filter((d) => d.logged).length;
  if (trailing.ok || !trailing.reasons.includes('settling')) return { observed: trailing, validDays };
  const change = transitionDay(state, today);
  const end = addDays(change, -1);
  const before = observedTdee({
    intake, series, endDay: end, rho: ENERGY.RHO_LOSS, windowDays: ENERGY.OBS_WINDOW_MIN, settleUntil: null,
    weighIns: weighInsInWindow(state.weights, end, ENERGY.OBS_WINDOW_MIN),
  });
  return { observed: before.ok ? { ...before, fromBaseline: true } : trailing, validDays };
}

/**
 * Everything the user (or the safety gate) can change that should take
 * effect on the targets at once: goal, pace, eating pattern, custom values,
 * body details, health answers. The energy estimate and the weight are left
 * out on purpose: they drift daily, and are dealt with at the weekly review.
 */
export function signatureOf(state, safety) {
  const p = state.profile;
  const g = state.goal || {};
  const plan = state.plan || {};
  return JSON.stringify([
    plan.mode, g.type, g.ratePctPerWeek ?? null, (state.prefs && state.prefs.diet) || null, plan.custom || null,
    p.sex, p.birthDate || p.birthYear || null, p.heightCm ? Math.round(p.heightCm) : null, p.activity, !!p.resistanceTraining, p.trainingYears || 0, p.trainingHoursPerWeek || 0, p.bodyFatPct ?? null,
    safety ? [safety.level, safety.mode, safety.allow.deficit, safety.allow.surplus, safety.allow.targets, safety.allow.lowCarb, safety.limits] : null,
  ]);
}

export function deriveNow(state, today) {
  const profile = state.profile;
  const series = trendSeries(state.weights);
  const last = latest(series);
  const kg = last ? last.trend : (state.goal && state.goal.startWeightKg) || null;
  const safety = safeVerdict(state, today, kg);
  const phaseKind = phaseKindFor(state, today);
  const gaining = phaseKind === 'gain';
  const rho = energyDensity(gaining ? 'gain' : 'loss', fatMassKg(kg, profile.bodyFatPct));

  // Energy: formula prior, then the user's own data as it becomes valid.
  const formula = kg ? formulaTdee(profile, kg, today) : null;
  const { observed, validDays } = observedNow(state, today, series, rho);
  const blend = blendTdee({ formulaKcal: formula ? formula.kcal : null, observedKcal: observed.ok ? observed.kcal : null, validDays: observed.ok ? validDays : 0 });
  const tdee = { kcal: blend.kcal, source: blend.source, weight: blend.weight, suspect: blend.suspect, formula, observed };

  const rateWindow = profile.cycle ? TREND.RATE_WINDOW_CYCLE_DAYS : TREND.RATE_WINDOW_DAYS;
  const rate = weeklyRate(series, today, { windowDays: rateWindow });

  // `candidate` is what the rules would set from today's estimate; the targets in force keep the
  // calorie figure committed at the start of the phase or at the last weekly review (engine/keeper.js).
  const candidate = computeTargets({ state, today, kg, tdeeKcal: tdee.kcal, phaseKind, safety, rho });
  const committed = state.plan && state.plan.committed;
  const phaseNow = state.plan && state.plan.phase;
  const held = candidate.mode === 'auto' && committed && Number.isFinite(committed.kcal)
    && committed.phaseId === (phaseNow ? phaseNow.id : null) && committed.signature === signatureOf(state, safety);
  const result = held ? computeTargets({ state, today, kg, tdeeKcal: tdee.kcal, phaseKind, safety, rho, kcalOverride: committed.kcal }) : candidate;
  const day = state.days[today] || null;
  const totals = sumDay(day);
  const prefs = state.prefs || {};
  const hasNumbers = result.mode !== 'none' && Number.isFinite(result.targets.kcal);
  // The calorie floor for any single day: D1/D11, and the higher minimum extra care sets (S9a).
  let floorKcal = floorFor(profile, kg || 0).kcal;
  if (safety && safety.limits && Number.isFinite(safety.limits.floorKcal) && safety.limits.floorKcal > floorKcal) floorKcal = safety.limits.floorKcal;
  // The shape of the week (engine/week.js): even by default; higher days or refeed days only when the
  // user chose them and the rules allow. `targets` stays the weekly average, which is what the weekly
  // review and the energy estimate work from; `dayTargets` is what today asks for.
  const holiday = !!phaseNow && phaseNow.reason === 'holiday';
  const shape = hasNumbers ? weekShape({
    cycling: state.plan && state.plan.cycling, targets: result.targets, tdeeKcal: tdee.kcal, floorKcal,
    maxDeficitKcal: tdee.kcal > 0 && kg > 0 ? deficitCap({ tdeeKcal: tdee.kcal, kg, profile, limits: (safety && safety.limits) || {} }) : null,
    phaseKind: result.effectiveKind || phaseKind, safety, profile, mode: result.mode, holiday,
  }) : null;
  const todayBase = shape ? shapedTargets(result.targets, shape, weekdayOf(today)) : result.targets;
  // The weekly balance (engine/balance.js): extra calories this week turn into a higher fiber aim,
  // a step goal inside the healthy range and, only if the user opted in, a small capped spread.
  // A shaped week already moves energy between days, so the spread stays off while one is on.
  const balance = !hasNumbers ? null : weekBalance({
    days: state.days, today, targetKcal: todayBase.kcal, fiberG: result.targets.fiberG,
    floorKcal, safety, trackingMode: prefs.trackingMode,
    spread: !shape && !!(prefs.balance && prefs.balance.spread), age: ageOf(profile, today), stepsOn: !!(prefs.trackers && prefs.trackers.steps),
    targetOn: shape ? (key) => kcalOn(result.targets, shape, weekdayOf(key)) : null,
  });
  const forToday = dayTargets(todayBase, balance);
  return {
    today, series, kg, latestWeight: last, rate, safety, phaseKind, tdee, rho,
    plan: result, targets: result.targets, candidate, held: !!held,
    shape, highDay: isHighDay(shape, weekdayOf(today)), holiday,
    balance, dayTargets: forToday,
    day, totals: totals.totals, coverage: totals.coverage, entryCount: totals.count,
    left: remaining(totals.totals, forToday),
    loggedToday: isLoggedDay(day),
  };
}

let cache = { stamp: null, today: null, value: null };

/**
 * Cached deriveNow. Screens call ctx.derived() on every paint; the work is
 * redone only when the state or the day changes.
 */
export function derive(state, today) {
  const stamp = state.meta.updatedAt;
  if (cache.value && cache.stamp === stamp && cache.today === today) return cache.value;
  cache = { stamp, today, value: deriveNow(state, today) };
  return cache.value;
}

/** Minutes after midnight, for meal suggestions. */
export function minutesNow(date) {
  return minutesOf(`${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`);
}
