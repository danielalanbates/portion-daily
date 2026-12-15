// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the nutrition report: averages over logged days only,
// shares that add up, and the foods behind them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nutritionReport, notedDays } from '../../public/portion-daily/js/engine/report.js';
import { lastDays } from '../../public/portion-daily/js/core/dates.js';
import { migrate, defaultDay } from '../../public/portion-daily/js/core/schema.js';

const food = (meal, name, grams, per100) => ({ id: `${meal}-${name}-${grams}`, meal, name, grams, per100: { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0, ...per100 }, source: 'test' });
const CHICKEN = { kcal: 165, protein: 31, fat: 3.6, carbs: 0 };
const RICE = { kcal: 130, protein: 2.7, fat: 0.3, carbs: 28, fiber: 0.4 };
const OATS = { kcal: 380, protein: 13, fat: 7, carbs: 67, fiber: 10 };
const MEALS = ['Breakfast', 'Lunch', 'Dinner'];
const TODAY = '2026-12-14';

function week() {
  const days = {};
  const keys = lastDays(TODAY, 7);
  // five full days, one day with a single small snack (not a logged day), one empty day
  keys.slice(0, 5).forEach((k, i) => {
    days[k] = { ...defaultDay(), entries: [food('Breakfast', 'Oats', 80, OATS), food('Lunch', 'Chicken breast', 200, CHICKEN), food('Dinner', i % 2 ? 'Chicken breast' : 'chicken breast', 150, CHICKEN), food('Dinner', 'Rice', 300, RICE)] };
  });
  days[keys[5]] = { ...defaultDay(), entries: [food('Lunch', 'Rice', 100, RICE)] };
  return { days, keys };
}

test('averages are over logged days only, and the shares add up', () => {
  const { days, keys } = week();
  const r = nutritionReport(days, keys, { mealNames: MEALS, targets: { kcal: 1300, proteinG: 110 } });
  assert.deepEqual([r.days, r.loggedDays], [7, 5]);
  const perDay = { kcal: 0.8 * 380 + 3.5 * 165 + 3 * 130, protein: 0.8 * 13 + 3.5 * 31 + 3 * 2.7 };
  assert.equal(r.mean.kcal, Math.round(perDay.kcal));
  assert.equal(r.mean.protein, Math.round(perDay.protein));
  assert.equal(r.split.protein + r.split.carbs + r.split.fat + r.split.alcohol, 100);
  assert.deepEqual(r.meals.map((m) => m.meal), MEALS);
  assert.ok(Math.abs(r.meals.reduce((s, m) => s + m.share, 0) - 100) <= 1);
  assert.equal(r.meals.reduce((s, m) => s + m.kcal, 0), r.mean.kcal);
  assert.deepEqual([r.onTargetDays, r.proteinMetDays], [5, 5]);
  assert.equal(r.fiberPer1000, Math.round((r.mean.fiber / r.mean.kcal) * 10000) / 10);
});

test('foods are grouped by name whatever the capitals, ranked by what they add', () => {
  const { days, keys } = week();
  const r = nutritionReport(days, keys, { mealNames: MEALS });
  assert.deepEqual(r.topFoods.map((f) => f.name), ['Chicken breast', 'Rice', 'Oats']);
  assert.deepEqual([r.topFoods[0].days, r.topFoods[0].times], [5, 10]);
  assert.equal(r.proteinFoods[0].name, 'Chicken breast');
  assert.ok(r.proteinFoods[0].share > 80);
  // rice is on six days by count (the lone snack included), but its energy counts logged days only
  assert.deepEqual(r.regulars.map((f) => [f.name, f.days]), [['Rice', 6], ['Chicken breast', 5], ['Oats', 5]]);
  assert.equal(r.topFoods[1].kcal, 390);
  // no targets given: nothing is graded
  assert.deepEqual([r.onTargetDays, r.proteinMetDays], [0, 0]);
});

test('an empty stretch gives an empty report, not zeros', () => {
  const r = nutritionReport({}, lastDays(TODAY, 30), { mealNames: MEALS, targets: { kcal: 2000, proteinG: 120 } });
  assert.deepEqual([r.loggedDays, r.mean, r.split, r.meals.length, r.topFoods.length, r.regulars.length], [0, null, null, 0, 0, 0]);
});

test('notes: newest first, blanks left out, and a note survives a save and a reload', () => {
  const days = { '2026-12-10': { ...defaultDay(), note: ' Slept badly, ate lunch late. ' }, '2026-12-12': { ...defaultDay(), note: '   ' }, '2026-12-13': { ...defaultDay(), note: 'Cooked ahead.' } };
  assert.deepEqual(notedDays(days), [{ date: '2026-12-13', note: 'Cooked ahead.' }, { date: '2026-12-10', note: 'Slept badly, ate lunch late.' }]);
  const state = migrate({ days: { '2026-12-13': { ...defaultDay(), note: 'x'.repeat(900) }, '2026-12-12': { ...defaultDay(), note: 42 } } });
  assert.equal(state.days['2026-12-13'].note.length, 600);
  assert.equal(state.days['2026-12-12'].note, '');
});
