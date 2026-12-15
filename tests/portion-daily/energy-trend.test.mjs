// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — weight trend and energy needs (SCIENCE.md sections A and B).
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../../public/portion-daily/js/core/dates.js';
import * as T from '../../public/portion-daily/js/engine/trend.js';
import * as E from '../../public/portion-daily/js/engine/energy.js';
import { ENERGY, TREND } from '../../public/portion-daily/js/engine/constants.js';

const D0 = '2026-11-01';
const days = (n, fn) => Array.from({ length: n }, (_, i) => fn(i, addDays(D0, i)));
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

// ---- B: trend ----

test('B1: the first seven readings seed the trend with their running mean, then it smooths at alpha 0.10', () => {
  const kgs = [80, 81, 79, 80, 82, 78, 80, 81, 81];
  const s = T.trendSeries(days(kgs.length, (i, date) => ({ date, kg: kgs[i] })));
  assert.deepEqual(s.slice(0, 7).map((p) => p.trend), [80, 80.5, 80, 80, 80.4, 80, 80]);
  near(s[7].trend, 80.1);
  near(s[8].trend, 80.19);
  assert.equal(s[8].kg, 81);
});

test('B1: missing days carry the trend forward; nothing is imputed', () => {
  const w = [...days(7, (i, date) => ({ date, kg: 80 })), { date: addDays(D0, 12), kg: 81 }];
  const s = T.trendSeries(w);
  assert.equal(s.length, 8);
  assert.equal(T.trendOn(s, addDays(D0, 9)), 80);
  near(T.trendOn(s, addDays(D0, 12)), 80.1);
  assert.equal(T.trendOn(s, addDays(D0, -1)), null);
  assert.equal(T.trendOn([], D0), null);
});

test('B3: a 30-day gap starts a fresh seed', () => {
  const w = [...days(10, (i, date) => ({ date, kg: 90 })), { date: addDays(D0, 45), kg: 86 }, { date: addDays(D0, 46), kg: 85 }];
  const s = T.trendSeries(w);
  assert.equal(s[10].trend, 86);
  assert.equal(s[11].trend, 85.5);
  assert.deepEqual(T.weighInGap(w, addDays(D0, 47)), { days: 1, rebaseline: false });
  assert.deepEqual(T.weighInGap(w.slice(0, 10), addDays(D0, 45)), { days: 36, rebaseline: true });
  assert.deepEqual(T.weighInGap([], D0), { days: null, rebaseline: false });
});

test('input order and junk rows do not matter', () => {
  const w = [{ date: addDays(D0, 1), kg: 81 }, { date: D0, kg: 80 }, { date: addDays(D0, 2), kg: NaN }, null];
  assert.deepEqual(T.trendSeries(w).map((p) => p.date), [D0, addDays(D0, 1)]);
});

test('B1: weekly rate is the slope of the trend over the last 14 days', () => {
  const series = days(14, (i, date) => ({ date, kg: 80, trend: 80 - 0.1 * i }));
  const r = T.weeklyRate(series, addDays(D0, 13));
  near(r.kgPerWeek, -0.7, 1e-3);
  near(r.pctPerWeek, (-0.7 / 78.7) * 100, 1e-2);
  assert.equal(r.ok, true);
  assert.equal(r.points, 14);
  // too little data
  assert.equal(T.weeklyRate(series.slice(0, 1), D0).ok, false);
  assert.equal(T.weeklyRate(series.slice(11), addDays(D0, 13)).ok, false); // 3 points but only 2 days apart
  // a longer window for users who track a menstrual cycle
  const long = days(28, (i, date) => ({ date, kg: 70, trend: 70 - 0.05 * i }));
  near(T.weeklyRate(long, addDays(D0, 27), { windowDays: TREND.RATE_WINDOW_CYCLE_DAYS }).kgPerWeek, -0.35, 1e-3);
});

test('B3: a week counts with four weigh-ins; three is low confidence', () => {
  const end = '2026-11-15'; // a Sunday: both weeks are complete (Mon 2 Nov – Sun 15 Nov)
  const pick = (list) => list.map((d) => ({ date: d, kg: 80 }));
  const four = pick(['2026-11-02', '2026-11-03', '2026-11-05', '2026-11-07', '2026-11-09', '2026-11-10', '2026-11-12', '2026-11-14']);
  assert.deepEqual(T.weighInCoverage(four, end).weeks, [{ start: '2026-11-02', count: 4 }, { start: '2026-11-09', count: 4 }]);
  assert.equal(T.weighInCoverage(four, end).enough, true);
  const three = four.filter((w) => w.date !== '2026-11-14');
  assert.equal(T.weighInCoverage(three, end).enough, false);
  assert.equal(T.weighInCoverage(three, end).lowConfidence, true);
  assert.equal(T.weighInCoverage(four.slice(0, 5), end).lowConfidence, false);
  // midweek the current week is judged on the days so far (Tuesday: 2 of 7 days → 2 weigh-ins needed)
  const tue = pick(['2026-11-02', '2026-11-03', '2026-11-05', '2026-11-07', '2026-11-09', '2026-11-10']);
  assert.equal(T.weighInCoverage(tue, '2026-11-10').enough, true);
  assert.equal(T.weighInsInWindow(four, end, 7), 4);
});

test('B4: a reading within 1.5 % of trend is expected fluctuation', () => {
  assert.deepEqual(T.classifyReading(81, 80), { deltaKg: 1, deltaPct: 1.25, expected: true });
  assert.equal(T.classifyReading(81.3, 80).expected, false);
  assert.equal(T.classifyReading(78.9, 80).expected, true);
  assert.equal(T.classifyReading(null, 80).expected, true);
});

test('change since a day uses the trend at both ends', () => {
  const series = days(10, (i, date) => ({ date, kg: 0, trend: 100 - i }));
  assert.deepEqual(T.changeSince(series, D0, addDays(D0, 9)), { fromKg: 100, toKg: 91, deltaKg: -9, deltaPct: -9 });
  assert.equal(T.changeSince([], D0, D0), null);
  assert.equal(T.chartPoints(series, addDays(D0, 9), 3).length, 3);
  assert.equal(T.latest(series).trend, 91);
});

// ---- A: energy ----

test('A1: Mifflin-St Jeor', () => {
  assert.equal(E.rmrMifflin({ sex: 'male', kg: 80, cm: 180, age: 30 }), 1780);
  assert.equal(E.rmrMifflin({ sex: 'female', kg: 65, cm: 165, age: 40 }), 1320.25);
  assert.equal(E.rmrMifflin({ sex: null, kg: 80, cm: 180, age: 30 }), 1697);
  assert.equal(E.rmrMifflin({ sex: 'male', kg: 80, cm: null, age: 30 }), null);
});

test('A2: Cunningham needs a measured, plausible body-fat value', () => {
  near(E.rmrCunningham({ kg: 80, bodyFatPct: 15 }), 1838.8);
  assert.equal(E.rmrCunningham({ kg: 80, bodyFatPct: null }), null);
  assert.equal(E.rmrCunningham({ kg: 80, bodyFatPct: 1 }), null);
  near(E.fatMassKg(80, 15), 12);
});

test('A1/A2/A3: the method follows the rules and carries a ±10 % range', () => {
  const base = { sex: 'male', birthYear: 1996, heightCm: 180, bodyFatPct: null, trainingDaysPerWeek: 0, activity: 'moderate' };
  const day = '2026-12-04';
  assert.deepEqual(E.restingEnergy(base, 80, day), { kcal: 1780, method: 'mifflin', low: 1602, high: 1958 });
  // measured body fat alone does not switch the method …
  assert.equal(E.restingEnergy({ ...base, bodyFatPct: 15 }, 80, day).method, 'mifflin');
  // … training four or more days a week does
  assert.deepEqual(E.restingEnergy({ ...base, bodyFatPct: 15, trainingDaysPerWeek: 4 }, 80, day), { kcal: 1839, method: 'cunningham', low: 1655, high: 2023 });
  assert.equal(E.restingEnergy({ ...base, bodyFatPct: 15 }, 80, day, { method: 'cunningham' }).method, 'cunningham');
  assert.equal(E.restingEnergy({ ...base, bodyFatPct: 15, trainingDaysPerWeek: 6 }, 80, day, { method: 'mifflin' }).method, 'mifflin');
  // no height: only the fat-free-mass equation can answer
  assert.equal(E.restingEnergy({ ...base, heightCm: null, bodyFatPct: 15 }, 80, day).method, 'cunningham');
  assert.equal(E.restingEnergy({ ...base, heightCm: null }, 80, day), null);
});

test('A4: starting TDEE = RMR × PAL, as a ±15 % range', () => {
  const p = { sex: 'male', birthYear: 1996, heightCm: 180, bodyFatPct: null, trainingDaysPerWeek: 0, activity: 'moderate' };
  assert.deepEqual(E.formulaTdee(p, 80, '2026-12-04'), { kcal: 3030, low: 2570, high: 3480, rmr: 1780, pal: 1.7, method: 'mifflin' });
  assert.equal(E.formulaTdee({ ...p, activity: 'sedentary' }, 80, '2026-12-04').kcal, 2490);
  assert.equal(E.palFor('nonsense'), 1.55);
  assert.deepEqual(E.ACTIVITY_LEVELS.map((a) => a.pal), [1.4, 1.55, 1.7, 1.85, 2]);
  assert.ok(E.ACTIVITY_LEVELS.every((a) => a.pal <= ENERGY.PAL_MAX));
});

test('A5: energy density of weight change', () => {
  assert.equal(E.energyDensity('loss'), 7700);
  assert.equal(E.energyDensity('loss', 12), 6500);
  assert.equal(E.energyDensity('loss', 25), 7700);
  assert.equal(E.energyDensity('gain', 12), 5600);
});

const flatIntake = (n, kcal, logged = true) => days(n, (i, date) => ({ date, kcal, logged }));

test('A6: observed TDEE = mean intake − ρ × trend change / days', () => {
  const end = addDays(D0, 20);
  const series = days(21, (i, date) => ({ date, kg: 0, trend: 80 - i * 0.05 })); // 80.0 → 79.0
  const r = E.observedTdee({ intake: flatIntake(21, 2000), series, endDay: end, weighIns: 12 });
  assert.equal(r.ok, true);
  assert.equal(r.kcal, 2385);          // 2000 + 7700 × 1.0 / 20
  assert.equal(r.meanIntake, 2000);
  assert.equal(r.deltaKg, -1);
  assert.deepEqual(r.reasons, []);
  // gaining on the same intake means expenditure is lower than intake
  const up = days(21, (i, date) => ({ date, kg: 0, trend: 80 + i * 0.025 }));
  assert.equal(E.observedTdee({ intake: flatIntake(21, 2000), series: up, endDay: end, weighIns: 12, rho: 5600 }).kcal, 1860);
});

test('A6: the window is refused when data is thin or the phase is still settling', () => {
  const end = addDays(D0, 20);
  const series = days(21, (i, date) => ({ date, kg: 0, trend: 80 }));
  const ok = { intake: flatIntake(21, 2000), series, endDay: end, weighIns: 12 };
  // 16 of 21 logged days = 76 % < 80 %
  const sparse = flatIntake(21, 2000).map((d, i) => ({ ...d, logged: i < 16 }));
  assert.deepEqual(E.observedTdee({ ...ok, intake: sparse }).reasons, ['logging']);
  assert.equal(E.observedTdee({ ...ok, intake: sparse }).ok, false);
  // 17 of 21 = 81 % is enough
  assert.equal(E.observedTdee({ ...ok, intake: flatIntake(21, 2000).map((d, i) => ({ ...d, logged: i < 17 })) }).ok, true);
  assert.deepEqual(E.observedTdee({ ...ok, weighIns: 11 }).reasons, ['weighins']);
  assert.deepEqual(E.observedTdee({ ...ok, settleUntil: addDays(D0, 3) }).reasons, ['settling']);
  assert.deepEqual(E.observedTdee({ ...ok, series: [] }).reasons, ['trend']);
  // the window length is clamped to 14–28 days
  assert.equal(E.observedTdee({ ...ok, windowDays: 5 }).days, 14);
  assert.equal(E.observedTdee({ ...ok, windowDays: 90 }).days, 28);
});

test('A7: the formula and the observed value blend by the amount of valid data', () => {
  assert.deepEqual(E.blendTdee({ formulaKcal: 2500, observedKcal: null, validDays: 0 }), { kcal: 2500, weight: 0, source: 'formula', suspect: false });
  assert.deepEqual(E.blendTdee({ formulaKcal: 2500, observedKcal: 2385, validDays: 14 }), { kcal: 2440, weight: 0.5, source: 'blend', suspect: false });
  assert.equal(E.blendTdee({ formulaKcal: 2500, observedKcal: 2385, validDays: 28 }).kcal, 2420);
  assert.equal(E.blendTdee({ formulaKcal: 2500, observedKcal: 2385, validDays: 56 }).weight, 0.8);
  assert.equal(E.blendTdee({ formulaKcal: 2500, observedKcal: 2385, validDays: 500 }).weight, 0.8); // capped at 56 days
  // far outside the plausible band: keep the formula and flag a data problem
  assert.deepEqual(E.blendTdee({ formulaKcal: 2500, observedKcal: 1600, validDays: 28 }), { kcal: 2500, weight: 0, source: 'formula', suspect: true });
  assert.equal(E.blendTdee({ formulaKcal: 2500, observedKcal: 3400, validDays: 28 }).suspect, true);
  assert.equal(E.blendTdee({ formulaKcal: 2500, observedKcal: 3370, validDays: 28 }).suspect, false);
  // no profile yet: the observed value stands alone
  assert.deepEqual(E.blendTdee({ formulaKcal: null, observedKcal: 2385, validDays: 20 }), { kcal: 2390, weight: 1, source: 'observed', suspect: false });
  assert.equal(E.blendTdee({ formulaKcal: null, observedKcal: null, validDays: 0 }).kcal, null);
});

test('A8: recompute triggers, steady-state rule and a bounded forecast', () => {
  assert.equal(E.formulaIsStale({ lastKg: 80, lastDay: '2026-11-20', nowKg: 79, today: '2026-12-04' }), false);
  assert.equal(E.formulaIsStale({ lastKg: 80, lastDay: '2026-11-20', nowKg: 78, today: '2026-12-04' }), true);
  assert.equal(E.formulaIsStale({ lastKg: 80, lastDay: '2026-11-06', nowKg: 80, today: '2026-12-04' }), true);
  assert.equal(E.formulaIsStale({ lastKg: null, lastDay: null, nowKg: 80, today: '2026-12-04' }), true);
  assert.deepEqual(E.steadyStateShift(-220), { eventualKg: -10, oneYearKg: -5 });
  assert.equal(E.meaningfulChange(2400, 2460), false);
  assert.equal(E.meaningfulChange(2400, 2500), true);
  assert.equal(E.meaningfulChange(null, 2500), true);
  const f = E.forecast(80, -0.5, 20);
  assert.equal(f.weeks, 8);
  assert.equal(f.kg, 76);
  assert.ok(f.lowKg < 76 && f.highKg > 76);
  assert.equal(E.forecast(80, null, 4), null);
});
