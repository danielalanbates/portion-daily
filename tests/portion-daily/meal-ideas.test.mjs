// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — coach picks: hand-portion amounts and where the picks show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { handOf, handText, handCounts } = await import('../../public/portion-daily/js/ui/plan.js');
const food = (per100) => ({ name: 'x', per100 });

test('hand portions follow rule J3 (25 g protein a palm, 25 g carbs a cupped hand, 10 g fat a thumb, 80 g veg a fist)', () => {
  assert.deepEqual(handOf({ role: 'protein', grams: 150, food: food({ kcal: 165, protein: 31, fat: 3.6, carbs: 0 }) }), { key: 'protein', n: 2 });
  assert.deepEqual(handOf({ role: 'carb', grams: 180, food: food({ kcal: 130, protein: 2.7, fat: 0.3, carbs: 28 }) }), { key: 'carbs', n: 2 });
  assert.deepEqual(handOf({ role: 'fat', grams: 14, food: food({ kcal: 884, protein: 0, fat: 100, carbs: 0 }) }), { key: 'fats', n: 1.5 });
  assert.deepEqual(handOf({ role: 'veg', grams: 160, food: food({ kcal: 34, protein: 2.8, fat: 0.4, carbs: 7 }) }), { key: 'veg', n: 2 });
  assert.equal(handOf({ role: 'veg', grams: 10, food: food({ kcal: 20, protein: 1, fat: 0, carbs: 3 }) }).n, 0.5, 'never below half a portion');
});

test('hand text reads naturally', () => {
  assert.equal(handText({ role: 'protein', grams: 100, food: food({ protein: 25 }) }), '1 palm');
  assert.equal(handText({ role: 'protein', grams: 150, food: food({ protein: 25 }) }), '1½ palms');
  assert.equal(handText({ role: 'fat', grams: 5, food: food({ fat: 100 }) }), '½ thumb');
  assert.equal(handText({ role: 'veg', grams: 160, food: food({ kcal: 30 }) }), '2 fists');
});

test('a logged pick adds whole hand portions to the day', () => {
  const items = [
    { role: 'protein', grams: 150, food: food({ protein: 31 }) },
    { role: 'carb', grams: 180, food: food({ carbs: 28 }) },
    { role: 'veg', grams: 80, food: food({ kcal: 30 }) },
  ];
  assert.deepEqual(handCounts(items), { protein: 2, veg: 1, carbs: 2, fats: 0 });
});

const src = (p) => readFileSync(new URL(`../../public/portion-daily/js/${p}`, import.meta.url), 'utf8');

test('every empty meal on Today shows a coach pick, and a meal with food links to more ideas', () => {
  const today = src('ui/screens/today.js');
  assert.match(today, /plannedMeal\(ctx, date, plan, meal\) \|\| mealPick\(ctx, d, date, meal\)/);
  assert.match(today, /'Meal ideas'/);
  assert.doesNotMatch(today, /coachPickButton/);
});

test('the Add screen leads with coach picks for the chosen meal and repaints when the meal changes', () => {
  const add = src('ui/screens/add.js');
  assert.match(add, /nodes\.push\(mealIdeasCard\(ctx, date, ui\.meal, done\)\)/);
  assert.match(add, /ui\.meal = e\.target\.value; paint\(\);/);
});

test('picks stay off where numbers are off for safety, and in habits-only mode', () => {
  const plan = src('ui/plan.js');
  const fn = plan.slice(plan.indexOf('export function suggestAvailable'), plan.indexOf('const numbersOn'));
  assert.match(fn, /planAvailable\(ctx, d\)/);
  assert.match(fn, /trackingMode === 'portions'/);
  assert.match(fn, /manualTargets !== false/);
  assert.doesNotMatch(fn, /habits/);
});
