// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — energy needs. A formula gives the first estimate; the
// user's own logged intake and weight trend replace it as data arrives.
// Rule ids refer to docs/portion-daily/SCIENCE.md. Pure functions.

import { addDays, diffDays, ageOn } from '../core/dates.js';
import { ENERGY } from './constants.js';
import { trendOn } from './trend.js';

const roundTo = (n, step) => Math.round(n / step) * step;

/** Activity levels in the order shown to the user. `id` is stored in profile.activity. */
export const ACTIVITY_LEVELS = [
  { id: 'sedentary', label: 'Mostly sitting', hint: 'Desk job, under 5,000 steps a day', pal: ENERGY.PAL.sedentary },
  { id: 'light', label: 'Lightly active', hint: '5,000–7,500 steps a day', pal: ENERGY.PAL.light },
  { id: 'moderate', label: 'Fairly active', hint: '7,500–10,000 steps a day', pal: ENERGY.PAL.moderate },
  { id: 'very', label: 'Active', hint: 'Over 10,000 steps, or on your feet at work', pal: ENERGY.PAL.very },
  { id: 'athlete', label: 'Very active', hint: 'Heavy manual work or hard training every day', pal: ENERGY.PAL.athlete },
];

/**
 * Mifflin-St Jeor resting metabolic rate, kcal/day.
 * sex: 'male' | 'female' | null — with null the mean of the two equations is
 * used (the app never forces the question).
 * @science A1
 */
export function rmrMifflin({ sex, kg, cm, age }) {
  if (!(kg > 0) || !(cm > 0) || !Number.isFinite(age)) return null;
  const base = 10 * kg + 6.25 * cm - 5 * age;
  if (sex === 'male') return base + 5;
  if (sex === 'female') return base - 161;
  return base - 78; // mean of +5 and −161
}

/**
 * Cunningham (1991) resting metabolic rate from fat-free mass, kcal/day.
 * Only for a MEASURED body-fat percentage.
 * @science A2
 */
export function rmrCunningham({ kg, bodyFatPct }) {
  if (!(kg > 0) || !Number.isFinite(bodyFatPct) || bodyFatPct < 3 || bodyFatPct > 70) return null;
  const ffm = kg * (1 - bodyFatPct / 100);
  return 370 + 21.6 * ffm;
}

/** Fat mass in kg from a measured body-fat percentage, or null. */
export function fatMassKg(kg, bodyFatPct) {
  if (!(kg > 0) || !Number.isFinite(bodyFatPct) || bodyFatPct < 3 || bodyFatPct > 70) return null;
  return kg * (bodyFatPct / 100);
}

/**
 * Resting energy with the method chosen by the rules: the fat-free-mass
 * equation when body fat is measured and the user trains about four or more
 * days a week (or asks for it); otherwise Mifflin-St Jeor.
 * Returns { kcal, method, low, high } or null when the profile is incomplete.
 * `method` option: 'auto' | 'mifflin' | 'cunningham'.
 * @science A1 A2 A3
 */
export function restingEnergy(profile, kg, onDay, { method = 'auto' } = {}) {
  const age = ageOn(profile, onDay);
  const mifflin = rmrMifflin({ sex: profile.sex, kg, cm: profile.heightCm, age });
  const cunningham = rmrCunningham({ kg, bodyFatPct: profile.bodyFatPct });
  const preferFfm = method === 'cunningham' || (method === 'auto' && (profile.trainingDaysPerWeek || 0) >= ENERGY.CUNNINGHAM_TRAINING_DAYS);
  let kcal = null;
  let used = null;
  if (cunningham !== null && (preferFfm || mifflin === null) && method !== 'mifflin') { kcal = cunningham; used = 'cunningham'; }
  else if (mifflin !== null) { kcal = mifflin; used = 'mifflin'; }
  if (kcal === null) return null;
  return {
    kcal: Math.round(kcal),
    method: used,
    low: Math.round(kcal * (1 - ENERGY.RMR_ERROR)),
    high: Math.round(kcal * (1 + ENERGY.RMR_ERROR)),
  };
}

/** Physical activity level for a profile.activity id (defaults to "lightly active"). @science A4 */
export function palFor(activity) {
  const pal = ENERGY.PAL[activity] ?? ENERGY.PAL.light;
  return Math.min(ENERGY.PAL_MAX, pal);
}

/**
 * The starting estimate of total daily energy expenditure: RMR × PAL, shown
 * as a range (±15 %), never as an exact figure.
 * Returns { kcal, low, high, rmr, pal, method } or null.
 * @science A3 A4
 */
export function formulaTdee(profile, kg, onDay, opts = {}) {
  const rest = restingEnergy(profile, kg, onDay, opts);
  if (!rest) return null;
  const pal = palFor(profile.activity);
  const kcal = rest.kcal * pal;
  return {
    kcal: roundTo(kcal, 10),
    low: roundTo(kcal * (1 - ENERGY.TDEE_ERROR), 10),
    high: roundTo(kcal * (1 + ENERGY.TDEE_ERROR), 10),
    rmr: rest.kcal,
    pal,
    method: rest.method,
  };
}

/**
 * Energy density of weight change, kcal per kg.
 *   direction: 'loss' | 'gain'
 *   fatMass:   measured fat mass in kg, or null
 * @science A5
 */
export function energyDensity(direction, fatMass = null) {
  if (direction === 'gain') return ENERGY.RHO_GAIN;
  if (Number.isFinite(fatMass) && fatMass < ENERGY.LEAN_FAT_MASS_KG) return ENERGY.RHO_LEAN;
  return ENERGY.RHO_LOSS;
}

/**
 * Expenditure observed from the user's own data over the trailing window:
 *   TDEE_obs = mean logged kcal − ρ × (trend_end − trend_start) / days
 *
 *   intake:   [{ date, kcal, logged }] — `logged` marks a complete "logged day" (rule J1)
 *   series:   trendSeries(weights)
 *   endDay:   last day of the window (normally yesterday: today is still being eaten)
 *   settleUntil: day key; the window may not start before it (the 14 days after a phase or
 *                diet-pattern change are excluded) — pass null when there is none
 *   weighIns: number of weigh-ins inside the window
 *
 * Returns { ok, kcal, meanIntake, deltaKg, days, loggedDays, loggedShare, reasons }.
 * `reasons` lists why the window is not valid: 'settling' | 'logging' | 'weighins' | 'trend'.
 * @science A6
 */
export function observedTdee({ intake, series, endDay, rho = ENERGY.RHO_LOSS, windowDays = ENERGY.OBS_WINDOW_DAYS, settleUntil = null, weighIns = 0 }) {
  const days = Math.min(ENERGY.OBS_WINDOW_MAX, Math.max(ENERGY.OBS_WINDOW_MIN, Math.round(windowDays)));
  const startDay = addDays(endDay, -(days - 1));
  const reasons = [];
  if (settleUntil && startDay < settleUntil) reasons.push('settling');

  const inWindow = (intake || []).filter((d) => d.date >= startDay && d.date <= endDay);
  const logged = inWindow.filter((d) => d.logged && d.kcal > 0);
  const loggedShare = logged.length / days;
  if (loggedShare < ENERGY.OBS_MIN_LOGGED_SHARE) reasons.push('logging');

  const needWeighIns = Math.ceil((ENERGY.OBS_MIN_WEIGHINS_PER_WEEK * days) / 7);
  if (weighIns < needWeighIns) reasons.push('weighins');

  const trendStart = trendOn(series, startDay);
  const trendEnd = trendOn(series, endDay);
  if (trendStart === null || trendEnd === null) reasons.push('trend');

  const meanIntake = logged.length ? logged.reduce((s, d) => s + d.kcal, 0) / logged.length : null;
  let kcal = null;
  let deltaKg = null;
  if (meanIntake !== null && trendStart !== null && trendEnd !== null) {
    deltaKg = trendEnd - trendStart;
    kcal = meanIntake - (rho * deltaKg) / (days - 1 || 1);
  }
  return {
    ok: reasons.length === 0 && kcal !== null,
    kcal: kcal === null ? null : Math.round(kcal),
    meanIntake: meanIntake === null ? null : Math.round(meanIntake),
    deltaKg: deltaKg === null ? null : Math.round(deltaKg * 100) / 100,
    days,
    loggedDays: logged.length,
    loggedShare: Math.round(loggedShare * 100) / 100,
    reasons,
  };
}

/**
 * Blend the formula prior with the observed estimate:
 *   TDEE = w·observed + (1 − w)·formula,  w = n / (n + 14)
 * where n is the number of valid days in the trailing 56. An observed value
 * outside 0.70–1.35 × formula is not used: it points at a logging or scale
 * problem, and the caller should ask about that instead.
 * Returns { kcal, weight, source: 'formula' | 'blend' | 'observed', suspect }.
 * @science A7
 */
export function blendTdee({ formulaKcal, observedKcal, validDays }) {
  const hasFormula = Number.isFinite(formulaKcal) && formulaKcal > 0;
  const hasObserved = Number.isFinite(observedKcal) && observedKcal > 0;
  if (!hasFormula && !hasObserved) return { kcal: null, weight: 0, source: 'formula', suspect: false };
  if (!hasObserved) return { kcal: roundTo(formulaKcal, 10), weight: 0, source: 'formula', suspect: false };
  const n = Math.max(0, Math.min(ENERGY.BLEND_LOOKBACK_DAYS, Math.round(validDays || 0)));
  if (!hasFormula) return { kcal: roundTo(observedKcal, 10), weight: 1, source: 'observed', suspect: false };
  const ratio = observedKcal / formulaKcal;
  if (ratio < ENERGY.OBS_SANITY_LOW || ratio > ENERGY.OBS_SANITY_HIGH) {
    return { kcal: roundTo(formulaKcal, 10), weight: 0, source: 'formula', suspect: true };
  }
  const w = n / (n + ENERGY.BLEND_HALF_DAYS);
  return {
    kcal: roundTo(w * observedKcal + (1 - w) * formulaKcal, 10),
    weight: Math.round(w * 100) / 100,
    source: w > 0 ? 'blend' : 'formula',
    suspect: false,
  };
}

/** Is a new estimate different enough from the old one to act on? Under ~100 kcal/day is noise. @science A */
export function meaningfulChange(oldKcal, newKcal) {
  if (!Number.isFinite(oldKcal) || !Number.isFinite(newKcal)) return Number.isFinite(newKcal);
  return Math.abs(newKcal - oldKcal) >= ENERGY.NOISE_KCAL;
}

/**
 * Should the formula estimate be recomputed? Yes when the trend weight has
 * moved 2 kg or more since it was last computed, or after four weeks.
 * @science A8
 */
export function formulaIsStale({ lastKg, lastDay, nowKg, today }) {
  if (!lastDay || !Number.isFinite(lastKg)) return true;
  if (Number.isFinite(nowKg) && Math.abs(nowKg - lastKg) >= ENERGY.RECOMPUTE_KG) return true;
  return diffDays(lastDay, today) >= ENERGY.RECOMPUTE_DAYS;
}

/**
 * Long-run effect of a permanent change in daily intake: about 1 kg per
 * 22 kcal/day, half of it within a year and 95 % within three years. Used
 * for honest long-range statements instead of the linear 3,500-kcal rule.
 * Returns { eventualKg, oneYearKg }.
 * @science A8
 */
export function steadyStateShift(deltaKcalPerDay) {
  const eventualKg = deltaKcalPerDay / ENERGY.STEADY_STATE_KCAL_PER_KG;
  return { eventualKg: Math.round(eventualKg * 10) / 10, oneYearKg: Math.round((eventualKg / 2) * 10) / 10 };
}

/**
 * A short forecast from the current trend: where the trend points in
 * `weeks` weeks (never more than 8), as a range that widens with time.
 * Returns { weeks, kg, lowKg, highKg } or null without a usable rate.
 * @science A8
 */
export function forecast(trendKg, kgPerWeek, weeks) {
  if (!(trendKg > 0) || !Number.isFinite(kgPerWeek)) return null;
  const w = Math.min(ENERGY.FORECAST_MAX_WEEKS, Math.max(1, Math.round(weeks)));
  const kg = trendKg + kgPerWeek * w;
  const spread = Math.abs(kgPerWeek) * w * 0.35 + 0.3; // rate uncertainty plus day-to-day noise
  return { weeks: w, kg: Math.round(kg * 10) / 10, lowKg: Math.round((kg - spread) * 10) / 10, highKg: Math.round((kg + spread) * 10) / 10 };
}
