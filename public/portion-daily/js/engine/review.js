// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the weekly review. Once a week the app looks at the trend
// against the plan and decides whether the calorie target should change.
// Mostly it should not: the rules below exist to stop the app (and the user)
// reacting to noise. Rule ids refer to docs/portion-daily/SCIENCE.md section H.
// Pure functions.
//
// The order of checks, in a deficit phase:
//   1. losing too fast            → raise calories (safety; no waiting period after day 14)   H6 C3
//   2. still settling in          → no change in the first 28 days of a phase                H1
//   3. on target                  → no change                                                 H2
//   4. adherence gate             → if logging or weigh-ins are thin, coach that; never cut   H3
//   5. plateau                    → audit logging, check steps, offer a break, then reduce    H5
//   6. slower than planned        → reduce by one bounded step                                H4

import { diffDays } from '../core/dates.js';
import { REVIEW, PHASE, RATE } from './constants.js';

/** Round a calorie change to the nearest 25 and keep it inside the allowed step. @science H4 */
export function boundedStep(wantedDelta, currentKcal) {
  const sign = wantedDelta < 0 ? -1 : 1;
  const cap = Math.min(REVIEW.STEP_MAX_KCAL, REVIEW.STEP_MAX_SHARE * currentKcal);
  let size = Math.min(Math.abs(wantedDelta), cap);
  size = Math.round(size / REVIEW.STEP_ROUND_KCAL) * REVIEW.STEP_ROUND_KCAL;
  if (size < REVIEW.STEP_MIN_KCAL) size = REVIEW.STEP_MIN_KCAL;
  if (size > cap) size = Math.floor(cap / REVIEW.STEP_ROUND_KCAL) * REVIEW.STEP_ROUND_KCAL;
  return sign * size;
}

/** Average of the five weekly ratings (hunger, energy, sleep, mood, training), each 1 (fine) to 5 (rough). @science G2 */
export function fatigueScore(ratings) {
  if (!ratings) return null;
  const vals = ['hunger', 'energy', 'sleep', 'mood', 'training'].map((k) => ratings[k]).filter((v) => Number.isFinite(v) && v >= 1 && v <= 5);
  if (vals.length < 3) return null;
  return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10;
}

/**
 * Decide this week's action.
 *
 *   phase:        { kind, startDate }
 *   today
 *   target:       { kcal, ratePct } — calories in force; the planned rate, % of body weight per week
 *                 (positive number; direction comes from the phase kind)
 *   candidateKcal: what the rules would set today from the current energy estimate (targets.js)
 *   floorKcal:    the calorie floor for this user
 *   rate:         { pct14, pct28, weeksTooFast, change21Pct } — observed trend:
 *                   pct14/pct28  rate over the last 14/28 days, % body weight per week (negative = losing)
 *                   weeksTooFast consecutive weeks faster than allowed
 *                   change21Pct  total change of the trend over 21 (or 28) days, % of body weight
 *   adherence:    { loggedShare, withinBand, weighInsOk } over the last 14 days (insights.adherence)
 *   lastChangeDay: day of the previous calorie change in this phase, or null
 *   flags:        { stepsDropped, breakAvailable, auditDone, cycle }
 *
 * Returns { action, deltaKcal, toKcal, reasons: [ruleIds], key, facts } where
 *   action: 'hold' | 'raise' | 'lower' | 'coachAdherence' | 'audit' | 'restoreSteps' | 'offerBreak' | 'wait'
 *   key:    a stable id of the situation, for the coach's wording
 * @science H1 H2 H3 H4 H5 H6 H7 C3
 */
export function decide({ phase, today, target, candidateKcal, floorKcal, rate, adherence, lastChangeDay = null, flags = {} }) {
  const kind = phase.kind;
  const dayInPhase = diffDays(phase.startDate, today) + 1;
  const sinceChange = lastChangeDay ? diffDays(lastChangeDay, today) : Infinity;
  const hold = (key, reasons, facts = {}) => ({ action: 'hold', deltaKcal: 0, toKcal: target.kcal, reasons, key, facts });
  const other = (action, key, reasons, facts = {}) => ({ action, deltaKcal: 0, toKcal: target.kcal, reasons, key, facts });
  const change = (wanted, key, reasons, facts = {}) => {
    let delta = boundedStep(wanted, target.kcal);
    let to = target.kcal + delta;
    if (to < floorKcal) { to = floorKcal; delta = to - target.kcal; reasons = [...reasons, 'D1']; }
    if (delta === 0) return hold('atFloor', [...reasons], facts);
    return { action: delta > 0 ? 'raise' : 'lower', deltaKcal: delta, toKcal: to, reasons, key, facts };
  };
  if (!Number.isFinite(target.kcal)) return other('wait', 'noTarget', ['A'], {});

  const deficit = kind === 'loss' || kind === 'miniCut';
  const planned = Number.isFinite(target.ratePct) ? target.ratePct : 0;

  // ---- deficit phases ----
  if (deficit) {
    const observed = Number.isFinite(rate.pct14) ? -rate.pct14 : null; // positive = losing
    // 1. Too fast: more than 1 % a week, or more than planned + 0.25, two weeks running, after day 14.
    if (dayInPhase > REVIEW.SETTLE_DAYS && (rate.weeksTooFast || 0) >= 2) {
      const wanted = Number.isFinite(candidateKcal) && candidateKcal > target.kcal ? candidateKcal - target.kcal : REVIEW.STEP_DEFAULT_KCAL;
      return change(Math.abs(wanted), 'tooFast', ['H6', 'C3', 'H4'], { observed, planned });
    }
    // 2. First 28 days: watch, do not touch. Then at most one change a fortnight.
    if (dayInPhase <= REVIEW.FIRST_CHANGE_DAY) return other('wait', 'settling', ['H1'], { dayInPhase, firstReviewDay: REVIEW.FIRST_CHANGE_DAY + 1 });
    if (sinceChange < REVIEW.MIN_DAYS_BETWEEN) return other('wait', 'recentChange', ['H1'], { daysSinceChange: sinceChange });
    if (observed === null) return other('coachAdherence', 'noTrend', ['H3', 'B3'], {});
    // 3. Within ±0.15 of the plan: nothing to do.
    if (Math.abs(observed - planned) <= PHASE.STABLE_RATE_PCT) return hold('onTarget', ['H2'], { observed, planned });
    if (observed > planned) return hold('aheadButSafe', ['H2', 'H6'], { observed, planned });
    // 4. Slower than planned. Calories are cut only when the data can be trusted.
    const gate = adherence.loggedShare >= REVIEW.GATE_LOGGED_SHARE && adherence.withinBand && adherence.weighInsOk;
    if (!gate) {
      return other('coachAdherence', adherence.loggedShare < REVIEW.GATE_LOGGED_SHARE ? 'logMore' : !adherence.weighInsOk ? 'weighMore' : 'overTarget', ['H3'], { observed, planned, loggedShare: adherence.loggedShare });
    }
    // 5. A true plateau gets the cheaper fixes first.
    const plateau = Number.isFinite(rate.change21Pct) && Math.abs(rate.change21Pct) < REVIEW.PLATEAU_PCT;
    if (plateau) {
      if (!flags.auditDone) return other('audit', 'plateauAudit', ['H5'], { observed, planned });
      if (flags.stepsDropped) return other('restoreSteps', 'plateauSteps', ['H5', 'M5'], { observed, planned });
      if (flags.breakAvailable && dayInPhase >= REVIEW.BREAK_OFFER_DAY) return other('offerBreak', 'plateauBreak', ['H5', 'G3'], { observed, planned });
    }
    // 6. One bounded step down, toward what the current energy estimate calls for.
    const wanted = Number.isFinite(candidateKcal) && candidateKcal < target.kcal ? candidateKcal - target.kcal : -REVIEW.STEP_DEFAULT_KCAL;
    return change(wanted, plateau ? 'plateauLower' : 'slowLower', ['H4', 'H8'], { observed, planned });
  }

  // ---- maintenance, diet break, recomposition, habits ----
  if (kind !== 'gain') {
    if (kind === 'dietBreak') return hold('onBreak', ['G4', 'B6'], {});
    if (dayInPhase <= REVIEW.FIRST_CHANGE_DAY) return other('wait', 'settling', ['H1', 'B6'], { dayInPhase, firstReviewDay: REVIEW.FIRST_CHANGE_DAY + 1 });
    if (sinceChange < REVIEW.MIN_DAYS_BETWEEN) return other('wait', 'recentChange', ['H1'], { daysSinceChange: sinceChange });
    const drift = Number.isFinite(rate.pct28) ? rate.pct28 : null;
    if (drift === null) return other('coachAdherence', 'noTrend', ['H3', 'B3'], {});
    if (kind === 'recomp') return hold('recomp', ['C6'], { drift });
    if (Math.abs(drift) <= PHASE.STABLE_RATE_PCT) return hold('stable', ['H7', 'L4'], { drift });
    // Drifting: one step toward zero. Upward drift needs trustworthy logging first, as in a deficit.
    if (drift > 0) {
      if (!(adherence.loggedShare >= REVIEW.GATE_LOGGED_SHARE && adherence.weighInsOk)) return other('coachAdherence', 'maintainLogMore', ['H3', 'L5'], { drift });
      return change(-REVIEW.STEP_DEFAULT_KCAL, 'maintainLower', ['H7', 'H4'], { drift });
    }
    return change(REVIEW.STEP_DEFAULT_KCAL, 'maintainRaise', ['H7', 'H4'], { drift });
  }

  // ---- gain ----
  if (dayInPhase <= REVIEW.FIRST_CHANGE_DAY) return other('wait', 'settling', ['H1'], { dayInPhase, firstReviewDay: REVIEW.FIRST_CHANGE_DAY + 1 });
  if (sinceChange < REVIEW.GAIN_WINDOW_DAYS) return other('wait', 'recentChange', ['H1', 'H7'], { daysSinceChange: sinceChange });
  const gaining = Number.isFinite(rate.pct28) ? rate.pct28 : null;
  if (gaining === null) return other('coachAdherence', 'noTrend', ['H3', 'B3'], {});
  if (gaining > planned + PHASE.STABLE_RATE_PCT) return change(-REVIEW.GAIN_STEP_SHARE * target.kcal, 'gainLower', ['H7'], { observed: gaining, planned });
  if (gaining < planned - PHASE.STABLE_RATE_PCT) return change(REVIEW.GAIN_STEP_SHARE * target.kcal, 'gainRaise', ['H7'], { observed: gaining, planned });
  return hold('onTarget', ['H7', 'H2'], { observed: gaining, planned });
}

/**
 * How many of the last weekly rates were "too fast" in a row (newest last)?
 * Too fast = losing more than 1.0 % a week, or more than the plan + 0.25.
 * @science H6 C3
 */
export function weeksTooFast(weeklyRatesPct, plannedPct) {
  let n = 0;
  for (let i = weeklyRatesPct.length - 1; i >= 0; i--) {
    const loss = -weeklyRatesPct[i];
    if (Number.isFinite(loss) && (loss > RATE.MAX_OBSERVED_LOSS_PCT || loss > (plannedPct || 0) + REVIEW.TOO_FAST_MARGIN_PCT)) n += 1;
    else break;
  }
  return n;
}

/** Is a review due? On the user's check-in weekday, once the last one is at least six days old. */
export function reviewDue(reviews, today, weekdayToday, checkInWeekday) {
  const last = (reviews || []).slice(-1)[0];
  if (last && diffDays(last.date, today) < 6) return false;
  if (!last) return weekdayToday === checkInWeekday;
  return weekdayToday === checkInWeekday || diffDays(last.date, today) >= 10;
}

/**
 * Regain zones in maintenance, relative to the weight when maintenance began.
 * green: under +1.4 kg and under +2 %; yellow: +1.4 kg or +2 %; red: +2.3 kg or +3 % (whichever is smaller).
 * Returns { zone, deltaKg, deltaPct }.
 * @science L4
 */
export function regainZone(referenceKg, nowKg) {
  if (!(referenceKg > 0) || !Number.isFinite(nowKg)) return { zone: 'green', deltaKg: null, deltaPct: null };
  const deltaKg = nowKg - referenceKg;
  const deltaPct = (deltaKg / referenceKg) * 100;
  const red = Math.min(REVIEW.REGAIN_RED_KG, (REVIEW.REGAIN_RED_PCT / 100) * referenceKg);
  const yellow = Math.min(REVIEW.REGAIN_YELLOW_KG, (REVIEW.REGAIN_YELLOW_PCT / 100) * referenceKg);
  const eps = 1e-9; // 82.3 − 80 is 2.2999999… in floating point
  const zone = deltaKg >= red - eps ? 'red' : deltaKg >= yellow - eps ? 'yellow' : 'green';
  return { zone, deltaKg: Math.round(deltaKg * 10) / 10, deltaPct: Math.round(deltaPct * 10) / 10 };
}
