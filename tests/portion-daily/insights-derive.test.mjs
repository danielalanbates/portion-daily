// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — logging insights and the derived "now".
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, lastDays } from '../../public/portion-daily/js/core/dates.js';
import { defaultState } from '../../public/portion-daily/js/core/schema.js';
import * as I from '../../public/portion-daily/js/engine/insights.js';
import { deriveNow, derive, phaseKindFor } from '../../public/portion-daily/js/engine/derive.js';

const TODAY = '2026-12-04'; // a Friday
const entry = (meal, kcal, protein = 20) => ({ id: `${meal}${kcal}`, foodId: `custom:${meal}`, name: `${meal} food`, brand: '', meal, grams: 100, per100: { kcal, protein, fat: 5, carbs: 10 }, source: 'custom', at: null });
const dayOf = (...entries) => ({ entries });
const fullDay = (kcal = 2000) => dayOf(entry('Breakfast', kcal / 2, 40), entry('Dinner', kcal / 2, 60));

test('J1: a logged day has two eating occasions, or 800 kcal', () => {
  assert.equal(I.isLoggedDay(null), false);
  assert.equal(I.isLoggedDay(dayOf()), false);
  assert.equal(I.isLoggedDay(dayOf(entry('Lunch', 400))), false);
  assert.equal(I.isLoggedDay(dayOf(entry('Lunch', 400), entry('Lunch', 300))), false);
  assert.equal(I.isLoggedDay(dayOf(entry('Lunch', 400), entry('Dinner', 300))), true);
  assert.equal(I.isLoggedDay(dayOf(entry('Lunch', 850))), true);
});

test('J5/J10: on target is ±10 %; protein is met at 90 %', () => {
  assert.equal(I.onTarget(2190, 2000), true);
  assert.equal(I.onTarget(2210, 2000), false);
  assert.equal(I.onTarget(1800, 2000), true);
  assert.equal(I.onTarget(0, 2000), false);
  assert.equal(I.proteinMet(135, 150), true);
  assert.equal(I.proteinMet(134, 150), false);
});

test('J1/K6: weeks are consistent at four logged days; a thin week never zeroes the month', () => {
  const days = {};
  // three full earlier weeks (Mon 9 Nov – Sun 29 Nov), five logged days each
  for (const start of ['2026-11-09', '2026-11-16', '2026-11-23']) for (let i = 0; i < 5; i++) days[addDays(start, i)] = fullDay();
  // this week so far: Mon–Thu logged
  for (let i = 0; i < 4; i++) days[addDays('2026-11-30', i)] = fullDay();
  const c = I.consistency(days, TODAY);
  assert.deepEqual(c.thisWeek, { loggedDays: 4, consistent: true });
  assert.equal(c.weeks, 4);
  assert.deepEqual(c.last28, { logged: 19, of: 28, share: 0.68 });
  // a week with only two logged days ends the run but keeps the monthly figure meaningful
  delete days['2026-11-18']; delete days['2026-11-19']; delete days['2026-11-20'];
  const d = I.consistency(days, TODAY);
  assert.equal(d.weeks, 2);
  assert.equal(d.last28.logged, 16);
  assert.deepEqual(I.loggingWeek(days, '2026-11-18'), { start: '2026-11-16', loggedDays: 2, consistent: false, full: false });
});

test('H3: adherence over a window', () => {
  const days = {};
  const keys = lastDays('2026-12-03', 14);
  keys.forEach((k, i) => { if (i % 7 !== 6) days[k] = fullDay(i % 2 ? 2100 : 1900); });
  const a = I.adherence(days, keys, { kcal: 2000, proteinG: 100 });
  assert.equal(a.loggedDays, 12);
  assert.equal(a.loggedShare, 0.86);
  assert.equal(a.meanKcal, 2000);
  assert.equal(a.meanVsTargetPct, 0);
  assert.equal(a.onTargetDays, 12);
  assert.equal(a.proteinMetDays, 12);
  assert.equal(a.withinBand, true);
  const none = I.adherence({}, keys, { kcal: 2000, proteinG: 100 });
  assert.equal(none.loggedDays, 0);
  assert.equal(none.meanKcal, null);
  assert.equal(none.withinBand, false);
});

test('I7: weekend drift needs two of the last three weeks over 20 %', () => {
  const days = {};
  for (const start of ['2026-11-09', '2026-11-16', '2026-11-23']) {
    for (let i = 0; i < 7; i++) days[addDays(start, i)] = fullDay(i >= 4 ? 2600 : 2000);
  }
  const r = I.weekendDrift(days, TODAY);
  assert.equal(r.drift, true);
  assert.equal(r.weeks[0].pct, 30);
  for (let i = 4; i < 7; i++) { days[addDays('2026-11-16', i)] = fullDay(2100); days[addDays('2026-11-23', i)] = fullDay(2100); }
  assert.equal(I.weekendDrift(days, TODAY).drift, false);
  assert.equal(I.weekendDrift({}, TODAY).drift, false);
});

test('recent foods are listed once, newest first, with the amount last used', () => {
  const days = {
    '2026-12-01': dayOf({ ...entry('Lunch', 165), foodId: 'usda:1', name: 'Chicken', grams: 150 }),
    '2026-12-03': dayOf({ ...entry('Lunch', 165), foodId: 'usda:1', name: 'Chicken', grams: 200 }, { ...entry('Dinner', 130), foodId: null, name: 'Rice', grams: 180 }, { ...entry('Dinner', 300), quick: true }),
  };
  const r = I.recentFoods(days, TODAY);
  assert.deepEqual(r.map((f) => [f.name, f.grams, f.times]), [['Rice', 180, 1], ['Chicken', 200, 2]]);
});

test('the meal for "now" follows the meal times', () => {
  const names = ['Breakfast', 'Lunch', 'Snack', 'Dinner'];
  const times = ['07:00', '12:00', '15:30', '18:00'];
  assert.equal(I.mealForTime(names, times, 6 * 60), 'Breakfast');
  assert.equal(I.mealForTime(names, times, 8 * 60 + 29), 'Breakfast');
  assert.equal(I.mealForTime(names, times, 8 * 60 + 31), 'Lunch');
  assert.equal(I.mealForTime(names, times, 16 * 60), 'Snack');
  assert.equal(I.mealForTime(names, times, 23 * 60), 'Dinner');
});

function setUp() {
  const s = defaultState(new Date(2026, 9, 1));
  Object.assign(s.profile, { sex: 'male', birthYear: 1996, heightCm: 180, activity: 'moderate', resistanceTraining: true });
  s.profile.screen.answeredAt = '2026-10-01T00:00:00.000Z';
  s.goal.type = 'lose';
  s.goal.startDate = '2026-10-01';
  s.meta.onboardedAt = '2026-10-01T00:00:00.000Z';
  return s;
}

test('derive: a new user is held at maintenance for the 14-day baseline (G10)', () => {
  const s = setUp();
  s.weights = [{ date: '2026-10-01', kg: 90 }];
  assert.equal(phaseKindFor(s, '2026-10-05'), 'maintenance');
  assert.equal(phaseKindFor(s, '2026-10-15'), 'loss');
  const d = deriveNow(s, '2026-10-05');
  assert.equal(d.kg, 90);
  assert.equal(d.tdee.source, 'formula');
  assert.equal(d.tdee.kcal, 3200);          // Mifflin 1,880 × 1.70 = 3,196
  assert.equal(d.targets.kcal, 3200);
  assert.equal(d.plan.effectiveKind, 'maintenance');
  const later = deriveNow(s, '2026-10-20');
  assert.equal(later.phaseKind, 'loss');
  assert.equal(later.targets.kcal, 2710);   // 3,200 − 0.5 × 90 × 7700 / 700 = 2,705 → 2,710
});

test('derive: with eight weeks of data the estimate blends toward what the scale shows', () => {
  const s = setUp();
  // 2,400 kcal every day; trend falling 0.05 kg/day → expenditure ≈ 2,400 + 385 = 2,785
  for (let i = 0; i < 65; i++) {            // 1 October … 4 December (today)
    const date = addDays('2026-10-01', i);
    s.days[date] = fullDay(2400);
    s.weights.push({ date, kg: Math.round((90 - 0.05 * i) * 100) / 100 });
  }
  const d = deriveNow(s, TODAY);
  assert.equal(d.tdee.observed.ok, true);
  assert.ok(Math.abs(d.tdee.observed.kcal - 2785) < 40, String(d.tdee.observed.kcal));
  assert.equal(d.tdee.source, 'blend');
  assert.equal(d.tdee.weight, 0.8);
  assert.ok(d.tdee.kcal < d.tdee.formula.kcal && d.tdee.kcal > d.tdee.observed.kcal);
  assert.ok(d.rate.ok && d.rate.kgPerWeek < -0.3 && d.rate.kgPerWeek > -0.4);
  assert.equal(d.loggedToday, true);
  assert.equal(d.totals.kcal, 2400);
  assert.equal(d.left.kcal, Math.max(0, d.targets.kcal - 2400));
});

test('derive: early in the first deficit the estimate comes from the baseline fortnight, not from water-weight days', () => {
  const s = setUp();
  s.goal.startDate = '2026-11-10';              // baseline 10–23 Nov, deficit from 24 Nov
  for (let i = 0; i < 24; i++) {
    const date = addDays('2026-11-10', i);
    s.days[date] = fullDay(i < 14 ? 3000 : 2500);
    // flat during the baseline, then a fast (water) drop in the first days of the deficit
    s.weights.push({ date, kg: i < 14 ? 90 : Math.round((90 - 0.3 * (i - 13)) * 100) / 100 });
  }
  const d = deriveNow(s, '2026-12-04');
  assert.equal(d.phaseKind, 'loss');
  assert.equal(d.tdee.observed.ok, true);
  assert.equal(d.tdee.observed.fromBaseline, true);
  assert.equal(d.tdee.observed.kcal, 3000);     // flat weight at 3,000 kcal: that is maintenance
  assert.equal(d.tdee.source, 'blend');
  // not fooled by the water drop into thinking expenditure is enormous
  assert.ok(d.tdee.kcal <= d.tdee.formula.kcal + 50, String(d.tdee.kcal));
});

test('derive: an unscreened user gets maintenance numbers at most, and the cache follows the state', () => {
  const s = setUp();
  s.profile.birthDate = null; s.profile.birthYear = null;       // age unknown: still no numbers (S3)
  s.profile.screen.answeredAt = null;
  s.weights = [{ date: '2026-12-01', kg: 90 }];
  const d = derive(s, TODAY);
  assert.equal(d.safety.mode, 'unscreened');
  assert.equal(d.plan.effectiveKind, 'maintenance');
  assert.equal(derive(s, TODAY), d);
  s.meta.updatedAt = '2026-12-04T23:00:00.000Z';
  assert.notEqual(derive(s, TODAY), d);
});
