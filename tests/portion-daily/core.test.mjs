// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — dates, units and the state schema.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../../public/portion-daily/js/core/dates.js';
import * as U from '../../public/portion-daily/js/engine/units.js';
import { defaultState, migrate, normalize, fromV1, looksLikeState, SCHEMA_VERSION, uid } from '../../public/portion-daily/js/core/schema.js';

const NOW = new Date(2026, 11, 4, 16, 0, 0);

test('day keys are local calendar days', () => {
  assert.equal(D.dayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(D.dayKey(new Date(2026, 0, 5, 0, 1)), '2026-01-05');
});

test('a late-night entry belongs to the previous day when the day starts at 3', () => {
  assert.equal(D.dayKey(new Date(2026, 0, 5, 1, 30), 3), '2026-01-04');
  assert.equal(D.dayKey(new Date(2026, 0, 5, 3, 0), 3), '2026-01-05');
  assert.equal(D.dayKey(new Date(2026, 0, 1, 2, 0), 3), '2025-12-31');
});

test('day arithmetic crosses months, years and daylight-saving changes', () => {
  assert.equal(D.addDays('2026-02-28', 1), '2026-03-01');
  assert.equal(D.addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(D.addDays('2026-01-01', -1), '2025-12-31');
  assert.equal(D.addDays('2026-03-07', 2), '2026-03-09');   // US spring forward
  assert.equal(D.diffDays('2026-03-07', '2026-03-09'), 2);
  assert.equal(D.diffDays('2026-10-31', '2026-11-02'), 2);  // US fall back
  assert.equal(D.diffDays('2026-12-04', '2026-11-27'), -7);
});

test('weeks, ranges and validation', () => {
  assert.equal(D.weekdayOf('2026-12-04'), 5); // Friday
  assert.equal(D.startOfWeek('2026-12-04', 1), '2026-11-30');
  assert.equal(D.startOfWeek('2026-12-04', 0), '2026-11-29');
  assert.equal(D.startOfWeek('2026-11-30', 1), '2026-11-30');
  assert.deepEqual(D.rangeDays('2026-12-30', '2027-01-02'), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(D.rangeDays('2026-12-05', '2026-12-04'), []);
  assert.deepEqual(D.lastDays('2026-12-04', 3), ['2026-12-02', '2026-12-03', '2026-12-04']);
  assert.equal(D.isDayKey('2026-02-30'), false);
  assert.equal(D.isDayKey('2026-2-3'), false);
  assert.equal(D.isDayKey('2026-12-04'), true);
  assert.equal(D.minutesOf('07:30'), 450);
  assert.equal(D.minutesOf('25:00'), null);
  assert.equal(D.ageFromBirthYear(1990, '2026-12-04'), 36);
});

test('unit conversions round-trip', () => {
  assert.ok(Math.abs(U.kgToLb(100) - 220.46226218) < 1e-6);
  assert.ok(Math.abs(U.lbToKg(U.kgToLb(82.5)) - 82.5) < 1e-9);
  assert.ok(Math.abs(U.inToCm(70) - 177.8) < 1e-9);
  assert.ok(Math.abs(U.flOzToMl(8) - 236.588) < 0.001);
  assert.ok(Math.abs(U.kcalToKj(2000) - 8368) < 1e-9);
  assert.deepEqual(U.cmToFtIn(177.8), { ft: 5, in: 10 });
  assert.ok(Math.abs(U.ftInToCm(5, 10) - 177.8) < 1e-9);
});

test('typed values come in through the user unit', () => {
  assert.ok(Math.abs(U.weightIn('180', 'lb') - 81.6466) < 0.001);
  assert.equal(U.weightIn('82', 'kg'), 82);
  assert.equal(U.weightIn('abc', 'kg'), null);
  assert.equal(U.energyIn(8368, 'kJ'), 2000);
});

test('formatting', () => {
  assert.equal(U.formatWeight(81.6466, 'lb'), '180.0 lb');
  assert.equal(U.formatWeight(81.6466, 'kg'), '81.6 kg');
  assert.equal(U.formatWeight(NaN, 'kg'), '—');
  assert.equal(U.formatEnergy(1850), '1,850 kcal');
  assert.equal(U.formatEnergy(1850, 'kJ'), '7,740 kJ');
  assert.equal(U.formatHeight(177.8, 'in'), '5\'10"');
  assert.equal(U.formatVolume(710, 'floz'), '24 fl oz');
  assert.equal(U.roundTo(1847, 10), 1850);
  assert.equal(U.round(1.005, 2), 1.01);
});

test('BMI helpers', () => {
  assert.ok(Math.abs(U.bmi(70, 175) - 22.857) < 0.001);
  assert.ok(Math.abs(U.kgAtBmi(18.5, 175) - 56.656) < 0.001);
  assert.equal(U.bmi(0, 175), null);
});

test('a new state is valid and stable through normalize', () => {
  const s = defaultState(NOW);
  assert.equal(s.version, SCHEMA_VERSION);
  const n = normalize(JSON.parse(JSON.stringify(s)), NOW);
  assert.ok(n.meta.deviceId);
  n.meta.deviceId = null;
  assert.deepEqual(n, s);
});

test('nothing, garbage and partial documents all become valid states', () => {
  for (const raw of [null, undefined, 'x', 42, [], {}, { version: 2 }, { version: 2, prefs: 'broken', days: [] }]) {
    const s = migrate(raw, NOW);
    assert.equal(s.version, SCHEMA_VERSION);
    assert.deepEqual(s.prefs.meals.names, ['Breakfast', 'Lunch', 'Snack', 'Dinner']);
    assert.deepEqual(s.days, {});
    assert.match(s.meta.deviceId, /^[0-9a-f-]{36}$/);
  }
});

test('unknown keys survive, wrong types fall back to defaults', () => {
  const s = migrate({ version: 2, future: { x: 1 }, prefs: { skillLevel: 'high', newPref: true, ui: { theme: 'dark', dayStartHour: 99 } } }, NOW);
  assert.deepEqual(s.future, { x: 1 });
  assert.equal(s.prefs.newPref, true);
  assert.equal(s.prefs.skillLevel, 1);
  assert.equal(s.prefs.ui.theme, 'dark');
  assert.equal(s.prefs.ui.dayStartHour, 6);
});

test('days, entries and weights are cleaned', () => {
  const s = migrate({
    version: 2,
    days: {
      '2026-12-01': { entries: [{ name: 'Egg', grams: 50, per100: { kcal: 143, protein: 12.6, fat: 9.5, carbs: 0.7, fiber: 0 } }, { name: 'No grams' }, null], waterMl: -5 },
      'not-a-day': { entries: [] },
    },
    weights: [{ date: '2026-12-02', kg: 80 }, { date: '2026-12-01', kg: 81 }, { date: '2026-12-02', kg: 79.5 }, { date: 'bad', kg: 80 }, { date: '2026-12-03', kg: 900 }],
  }, NOW);
  assert.deepEqual(Object.keys(s.days), ['2026-12-01']);
  assert.equal(s.days['2026-12-01'].entries.length, 1);
  assert.equal(s.days['2026-12-01'].entries[0].meal, 'Breakfast');
  assert.equal(s.days['2026-12-01'].entries[0].per100.fiber, 0);
  assert.equal(s.days['2026-12-01'].waterMl, 0);
  assert.deepEqual(s.days['2026-12-01'].portions, { protein: 0, veg: 0, carbs: 0, fats: 0 });
  assert.deepEqual(s.weights, [{ date: '2026-12-01', kg: 81 }, { date: '2026-12-02', kg: 79.5 }]);
});

const V1 = {
  version: 1,
  settings: {
    targets: { calories: 1900, protein: 170, proteinIsFloor: true, fat: 60, carbs: 170 },
    goal: { targetWeightLb: 180, rateLbPerWeek: 1 },
    meals: { count: 3, names: ['Breakfast', 'Lunch', 'Dinner', 'Unused'], times: ['07:00', '12:00', '18:00', '21:00'], maxGapHours: 5 },
    rules: { allergies: ['Peanuts'], histamine: [], notKosher: ['pork'], bannedOther: [] },
    mealRules: [{ meal: 'Dinner', term: 'salmon' }],
    staples: [{ id: 'abc', name: 'Chicken breast', brand: 'Costco', per100: { kcal: 165, protein: 31, fat: 3.6, carbs: 0 }, yieldFactor: 0.74 }],
  },
  customFoods: [
    { id: 'abc', name: 'Chicken breast', brand: 'Costco', per100: { kcal: 165, protein: 31, fat: 3.6, carbs: 0 }, yieldFactor: 0.74, source: 'custom' },
    { id: 'def', name: 'Rice', brand: '', per100: { kcal: 130, protein: 2.7, fat: 0.3, carbs: 28 }, yieldFactor: null, source: 'custom' },
  ],
  days: { '2026-12-03': { meals: [{ id: 'm1', name: 'Oats', grams: 80, per100: { kcal: 379, protein: 13, fat: 6.5, carbs: 68 }, meal: 'Breakfast', source: 'off', code: '123456' }] } },
  weights: [{ date: '2026-12-01', lb: 200, waistIn: 38 }, { date: '2026-12-03', lb: 199 }],
  meta: { created: '2026-12-01T10:00:00.000Z', updated: '2026-12-03T10:00:00.000Z' },
};

test('a version-1 document migrates without losing anything', () => {
  assert.equal(looksLikeState(V1), true);
  const s = migrate(JSON.parse(JSON.stringify(V1)), NOW);
  assert.equal(s.version, 2);
  assert.equal(s.meta.migratedFrom, 1);
  assert.equal(s.meta.createdAt, '2026-12-01T10:00:00.000Z');
  // targets carry over as a manual plan
  assert.equal(s.plan.mode, 'manual');
  assert.deepEqual(s.plan.manualTargets, { kcal: 1900, proteinG: 170, fatG: 60, carbsG: 170, fiberG: null, waterMl: null, proteinIsFloor: true });
  // goal in kg, rate as % of body weight per week (1 lb of 199 lb = 0.5 %)
  assert.equal(s.goal.type, 'lose');
  assert.ok(Math.abs(s.goal.targetWeightKg - 81.6466) < 0.001);
  assert.equal(s.goal.ratePctPerWeek, 0.5);
  assert.equal(s.goal.startDate, '2026-12-01');
  // meals trimmed to the count
  assert.deepEqual(s.prefs.meals.names, ['Breakfast', 'Lunch', 'Dinner']);
  assert.deepEqual(s.prefs.meals.times, ['07:00', '12:00', '18:00']);
  // rules lower-cased, meal rules kept
  assert.deepEqual(s.prefs.rules.allergies, ['peanuts']);
  assert.deepEqual(s.prefs.rules.notKosher, ['pork']);
  assert.deepEqual(s.prefs.mealRules, [{ meal: 'Dinner', term: 'salmon', days: null, except: [] }]);
  // staples become favorites; custom foods are not duplicated
  assert.equal(s.foods.custom.length, 2);
  assert.deepEqual(s.foods.favorites, ['custom:abc']);
  assert.equal(s.foods.custom[0].yieldFactor, 0.74);
  // the log
  const e = s.days['2026-12-03'].entries[0];
  assert.equal(e.foodId, 'off:123456');
  assert.equal(e.grams, 80);
  assert.equal(e.meal, 'Breakfast');
  assert.deepEqual(e.per100, { kcal: 379, protein: 13, fat: 6.5, carbs: 68 });
  // weights in kg, waist in cm
  assert.equal(s.weights.length, 2);
  assert.ok(Math.abs(s.weights[0].kg - 90.7185) < 0.001);
  assert.ok(Math.abs(s.weights[0].waistCm - 96.52) < 0.001);
  assert.equal(s.profile.units.weight, 'lb');
  assert.equal(s.prefs.trackingMode, 'macros');
  assert.equal(s.prefs.cloudBackup, false);
});

test('migrating twice changes nothing', () => {
  const once = migrate(JSON.parse(JSON.stringify(V1)), NOW);
  const twice = migrate(JSON.parse(JSON.stringify(once)), NOW);
  assert.deepEqual(twice, once);
});

test('a version-1 gain goal is recognized', () => {
  const s = migrate({ ...V1, settings: { ...V1.settings, goal: { targetWeightLb: 210, rateLbPerWeek: 0.5 } } }, NOW);
  assert.equal(s.goal.type, 'gain');
});

test('import guard', () => {
  assert.equal(looksLikeState({ foo: 1 }), false);
  assert.equal(looksLikeState(defaultState(NOW)), true);
  assert.equal(looksLikeState(null), false);
});

test('uid makes distinct version-4 UUIDs', () => {
  const a = uid();
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(a, uid());
});

test('cloud voice: on by default, older diaries move to on, a choice the person made is kept', () => {
  assert.equal(normalize({}).prefs.coach.cloudAI, true);
  const old = normalize({ prefs: { coach: { name: 'Coach', tone: 'warm', cloudAI: false } } });
  assert.equal(old.prefs.coach.cloudAI, true, 'stored old default (off) moves to on');
  const chosenOff = normalize({ prefs: { coach: { cloudAI: false, cloudAIChosen: true } } });
  assert.equal(chosenOff.prefs.coach.cloudAI, false, 'switched off by the person stays off');
  assert.equal(normalize(chosenOff).prefs.coach.cloudAI, false, 'and stays off on the next load');
});
