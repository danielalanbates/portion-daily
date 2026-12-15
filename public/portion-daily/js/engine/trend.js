// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — weight trend. A daily scale reading is mostly water; the
// engine only ever acts on the smoothed trend. Pure functions over
// state.weights ([{ date: 'YYYY-MM-DD', kg }], one per day, sorted).

import { addDays, diffDays, startOfWeek } from '../core/dates.js';
import { TREND } from './constants.js';

const round = (n, p) => Math.round(n * 10 ** p) / 10 ** p;

function clean(weights) {
  return (weights || [])
    .filter((w) => w && typeof w.date === 'string' && Number.isFinite(w.kg))
    .slice()
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * The smoothed series, one point per weigh-in: [{ date, kg, trend }].
 * Exponentially weighted moving average, seeded with the running mean of the
 * first seven readings. Days without a weigh-in carry the trend forward
 * (nothing is imputed). A gap of 30 days or more starts a fresh seed, so an
 * old trend never drags a returning user's numbers.
 * @science B1 B3
 */
export function trendSeries(weights, { alpha = TREND.ALPHA } = {}) {
  const rows = clean(weights);
  const out = [];
  let trend = null;
  let seedSum = 0;
  let seedCount = 0;
  let prevDate = null;
  for (const w of rows) {
    if (prevDate && diffDays(prevDate, w.date) >= TREND.REBASELINE_GAP_DAYS) {
      trend = null; seedSum = 0; seedCount = 0;
    }
    if (seedCount < TREND.SEED_READINGS) {
      seedSum += w.kg;
      seedCount += 1;
      trend = seedSum / seedCount;
    } else {
      trend += alpha * (w.kg - trend);
    }
    out.push({ date: w.date, kg: w.kg, trend: round(trend, 3) });
    prevDate = w.date;
  }
  return out;
}

/** The trend on a given day (carried forward from the last weigh-in on or before it), or null. */
export function trendOn(series, day) {
  let hit = null;
  for (const p of series) {
    if (p.date <= day) hit = p;
    else break;
  }
  return hit ? hit.trend : null;
}

/** The newest point of the series, or null. */
export function latest(series) {
  return series.length ? series[series.length - 1] : null;
}

/**
 * Rate of change from the slope of the trend over the window ending at
 * `endDay` (least squares on the actual dates). Negative = losing.
 * Returns { kgPerWeek, pctPerWeek, points, spanDays, ok } — ok is false with
 * fewer than three points or less than a week between the first and last.
 * @science B1 B5
 */
export function weeklyRate(series, endDay, { windowDays = TREND.RATE_WINDOW_DAYS } = {}) {
  const start = addDays(endDay, -(windowDays - 1));
  const pts = series.filter((p) => p.date >= start && p.date <= endDay);
  const none = { kgPerWeek: null, pctPerWeek: null, points: pts.length, spanDays: 0, ok: false };
  if (pts.length < 2) return none;
  const xs = pts.map((p) => diffDays(start, p.date));
  const ys = pts.map((p) => p.trend);
  const n = pts.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  const spanDays = xs[n - 1] - xs[0];
  if (!den) return { ...none, spanDays };
  const kgPerWeek = (num / den) * 7;
  const ref = ys[n - 1];
  return {
    kgPerWeek: round(kgPerWeek, 3),
    pctPerWeek: ref > 0 ? round((kgPerWeek / ref) * 100, 3) : null,
    points: n,
    spanDays,
    ok: n >= 3 && spanDays >= 7,
  };
}

/**
 * Weigh-ins per calendar week for the `weeks` weeks ending with the week of
 * `endDay`. A week counts toward trend-based decisions with four or more
 * weigh-ins; three is "low confidence".
 * Returns { weeks: [{ start, count }], enough, lowConfidence }.
 * @science B3
 */
export function weighInCoverage(weights, endDay, { weeks = 2, weekStart = 1 } = {}) {
  const rows = clean(weights);
  const out = [];
  const lastStart = startOfWeek(endDay, weekStart);
  for (let i = weeks - 1; i >= 0; i--) {
    const start = addDays(lastStart, -7 * i);
    const end = addDays(start, 6);
    out.push({ start, count: rows.filter((w) => w.date >= start && w.date <= end && w.date <= endDay).length });
  }
  // The current week is still filling up: judge it on the days so far.
  const daysIntoWeek = diffDays(lastStart, endDay) + 1;
  const need = (i, per) => (i === out.length - 1 ? Math.min(per, Math.ceil((per * daysIntoWeek) / 7)) : per);
  const enough = out.every((w, i) => w.count >= need(i, TREND.MIN_WEIGHINS_PER_WEEK));
  const lowConfidence = !enough && out.every((w, i) => w.count >= need(i, TREND.LOW_CONFIDENCE_WEIGHINS));
  return { weeks: out, enough, lowConfidence };
}

/** Weigh-ins in the trailing `days` days ending at `endDay`. */
export function weighInsInWindow(weights, endDay, days) {
  const start = addDays(endDay, -(days - 1));
  return clean(weights).filter((w) => w.date >= start && w.date <= endDay).length;
}

/**
 * Is a single reading just normal fluctuation? Within ±1.5 % of the trend it
 * must never be described as fat gained or lost.
 * Returns { deltaKg, deltaPct, expected }.
 * @science B4
 */
export function classifyReading(kg, trendKg) {
  if (!Number.isFinite(kg) || !(trendKg > 0)) return { deltaKg: null, deltaPct: null, expected: true };
  const deltaKg = kg - trendKg;
  const deltaPct = (deltaKg / trendKg) * 100;
  return { deltaKg: round(deltaKg, 2), deltaPct: round(deltaPct, 2), expected: Math.abs(deltaPct) <= TREND.NOISE_PCT };
}

/**
 * Days since the last weigh-in, and whether the user is coming back after a
 * break long enough to re-baseline.
 * @science B3
 */
export function weighInGap(weights, today) {
  const rows = clean(weights);
  if (!rows.length) return { days: null, rebaseline: false };
  const days = diffDays(rows[rows.length - 1].date, today);
  return { days, rebaseline: days >= TREND.REBASELINE_GAP_DAYS };
}

/**
 * Change since a day: trend now minus trend then, so both ends are smoothed
 * the same way. Returns { fromKg, toKg, deltaKg, deltaPct } or null.
 */
export function changeSince(series, fromDay, toDay) {
  const fromKg = trendOn(series, fromDay) ?? (series.length ? series[0].trend : null);
  const toKg = trendOn(series, toDay);
  if (fromKg === null || toKg === null) return null;
  return { fromKg, toKg, deltaKg: round(toKg - fromKg, 2), deltaPct: fromKg > 0 ? round(((toKg - fromKg) / fromKg) * 100, 2) : null };
}

/**
 * Chart data for the last `days` days: raw readings as dots, the trend as a
 * line. Returns [{ date, kg, trend }] (only days with a weigh-in).
 */
export function chartPoints(series, endDay, days = 90) {
  const start = addDays(endDay, -(days - 1));
  return series.filter((p) => p.date >= start && p.date <= endDay);
}
