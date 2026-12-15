// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the meal planner.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toFood } from '../../public/portion-daily/js/data/foods.js';
import * as P from '../../public/portion-daily/js/engine/planner.js';
import { checkFood } from '../../public/portion-daily/js/engine/rules.js';

const table = JSON.parse(readFileSync(new URL('../../public/portion-daily/js/data/foods-generic.json', import.meta.url), 'utf8'));
const generic = (name) => { const row = table.foods.find((r) => r[1] === name); assert.ok(row, `missing ${name}`); return toFood(row, table.fields); };
const have = (name) => table.foods.some((r) => r[1] === name);
const FALLBACK = P.FALLBACK_NAMES.filter(have).map(generic);
const own = (names, extra = {}) => names.map((n) => ({ food: generic(n), favorite: true, times: 3, meals: {}, ...extra }));

const T = { kcal: 2410, proteinG: 165, fatG: 80, carbsG: 260 };
const MEALS3 = ['Breakfast', 'Lunch', 'Dinner'];

test('roles come from where the calories are', () => {
  const role = (n) => P.roleOf(generic(n));
  assert.equal(role('Chicken breast, cooked'), 'protein');
  assert.equal(role('Egg, whole'), 'protein');
  assert.equal(role('White rice, cooked'), 'carb');
  assert.equal(role('Potato, baked'), 'carb');
  assert.equal(role('Olive oil'), 'fat');
  assert.equal(role('Almonds'), 'fat');
  assert.equal(role('Broccoli'), 'veg');
  assert.equal(role('Spinach'), 'veg');
  assert.equal(role('Orange'), 'fruit');
  assert.equal(role('Strawberries'), 'fruit');
  assert.equal(role('Tomato'), 'veg');
  assert.equal(role('Milk, skim'), 'protein');
  assert.equal(P.roleOf({ per100: { kcal: 0, protein: 0, fat: 0, carbs: 0 } }), 'free');
});

test('amounts stay sensible: eggs by the egg, oil by the gram', () => {
  const egg = P.boundsFor(generic('Egg, whole'), 'protein');
  assert.deepEqual([egg.lo, egg.step, egg.optional], [50, 50, false]);
  const oil = P.boundsFor(generic('Olive oil'), 'fat');
  assert.deepEqual([oil.lo, oil.hi, oil.step, oil.optional], [3, 30, 1, true]);
  const rice = P.boundsFor(generic('White rice, cooked'), 'carb');
  assert.ok(rice.lo >= 50 && rice.hi <= 450);
  assert.deepEqual(P.describeAmount(generic('Egg, whole'), 150), { text: '3 × large egg', qty: 3, portionLabel: '1 large egg' });
  assert.deepEqual(P.describeAmount(generic('White rice, cooked'), 185), { text: '185 g', qty: null, portionLabel: null });
});

test('a day from the user\'s own foods lands on the targets', () => {
  const pool = P.buildPool({ own: own(['Chicken breast, cooked', 'Egg, whole', 'White rice, cooked', 'Potato, baked', 'Broccoli', 'Olive oil', 'Orange', 'Almonds']), fallback: FALLBACK });
  const plan = P.planDay({ pool, targets: T, mealNames: MEALS3 });
  assert.equal(plan.planned, true);
  assert.equal(plan.ok, true, JSON.stringify(plan.fit));
  assert.ok(Math.abs(plan.fit.kcalPct) <= 3, `calories off by ${plan.fit.kcalPct}%`);
  assert.ok(Math.abs(plan.fit.proteinG) <= 12, `protein off by ${plan.fit.proteinG} g`);
  assert.ok(Math.abs(plan.fit.fatG) <= 12 && Math.abs(plan.fit.carbsG) <= 30, JSON.stringify(plan.fit));
  for (const meal of plan.meals) {
    assert.ok(meal.items.length >= 2, `${meal.meal} has ${meal.items.length} items`);
    assert.ok(meal.items.some((i) => i.role === 'protein'), `${meal.meal} has no protein food`);
    assert.ok(meal.totals.protein >= 25, `${meal.meal}: only ${meal.totals.protein} g protein`);   // E7: protein at every meal
    for (const item of meal.items) assert.ok(item.grams > 0 && item.grams <= 450, `${item.food.name}: ${item.grams} g`);
  }
  // the day is reasonably even: no meal over half the calories
  assert.ok(Math.max(...plan.meals.map((m) => m.totals.kcal)) < 0.5 * plan.totals.kcal);
});

test('it works for small targets, many meals and different seeds', () => {
  const pool = P.buildPool({ own: own(['Chicken breast, cooked', 'Egg, whole', 'White rice, cooked', 'Potato, baked', 'Broccoli', 'Olive oil', 'Orange']), fallback: FALLBACK });
  const small = P.planDay({ pool, targets: { kcal: 1370, proteinG: 95, fatG: 45, carbsG: 145 }, mealNames: ['Breakfast', 'Lunch', 'Snack', 'Dinner'] });
  assert.equal(small.ok, true, JSON.stringify(small.fit));
  assert.ok(Math.abs(small.fit.kcalPct) <= 5, String(small.fit.kcalPct));
  const snack = small.meals.find((m) => m.meal === 'Snack');
  assert.ok(snack.totals.kcal < small.meals.find((m) => m.meal === 'Dinner').totals.kcal, 'a snack is smaller than dinner');
  const a = P.planDay({ pool, targets: T, mealNames: MEALS3, seed: 0 });
  const b = P.planDay({ pool, targets: T, mealNames: MEALS3, seed: 1 });
  assert.notDeepEqual(a.meals.map((m) => m.items.map((i) => i.key)), b.meals.map((m) => m.items.map((i) => i.key)), 'another seed gives another idea');
  assert.equal(b.ok, true, JSON.stringify(b.fit));
});

test('logged meals are kept, and the rest of the day re-balances around them', () => {
  const pool = P.buildPool({ own: own(['Chicken breast, cooked', 'White rice, cooked', 'Broccoli', 'Olive oil', 'Egg, whole', 'Orange']), fallback: FALLBACK });
  const bigBreakfast = [{ per100: { kcal: 500, protein: 10, fat: 25, carbs: 60 }, grams: 240 }]; // 1,200 kcal, 24 g protein
  const plan = P.planDay({ pool, targets: T, mealNames: MEALS3, logged: { Breakfast: bigBreakfast } });
  assert.equal(plan.meals[0].logged, true);
  assert.equal(plan.meals[0].totals.kcal, 1200);
  assert.deepEqual(plan.remaining, { kcal: 1210, protein: 141, fat: 20, carbs: 116 });
  assert.ok(Math.abs(plan.fit.kcalPct) <= 6, String(plan.fit.kcalPct));
  // the remaining meals lean on protein to make up the floor
  assert.ok(plan.totals.protein >= 0.9 * T.proteinG, `${plan.totals.protein} g protein`);
  const done = P.planDay({ pool, targets: T, mealNames: MEALS3, logged: { Breakfast: bigBreakfast, Lunch: bigBreakfast, Dinner: bigBreakfast } });
  assert.equal(done.planned, false);
  assert.match(done.notes[0], /already logged/);
});

test('swapping one meal keeps the others and re-balances the amounts', () => {
  const pool = P.buildPool({ own: own(['Chicken breast, cooked', 'Egg, whole', 'White rice, cooked', 'Potato, baked', 'Broccoli', 'Olive oil', 'Orange']), fallback: FALLBACK });
  const first = P.planDay({ pool, targets: T, mealNames: MEALS3, seed: 0 });
  const swapped = P.planDay({ pool, targets: T, mealNames: MEALS3, seed: 1, keep: P.keepOf(first, 'Lunch') });
  const keys = (plan, meal) => plan.meals.find((m) => m.meal === meal).items.map((i) => i.key).sort();
  for (const meal of ['Breakfast', 'Dinner']) {
    const before = keys(first, meal);
    const after = keys(swapped, meal);
    assert.ok(after.every((k) => before.includes(k)), `${meal} changed foods`);
  }
  assert.equal(swapped.ok, true, JSON.stringify(swapped.fit));
});

test('a blocked food can never be planned', () => {
  const vegan = { presets: ['vegan'] };
  const pool = P.buildPool({ own: own(['Chicken breast, cooked', 'Egg, whole', 'White rice, cooked', 'Broccoli', 'Olive oil']), fallback: FALLBACK, rules: vegan });
  assert.ok(pool.length > 0);
  for (const p of pool) assert.equal(checkFood(p.food, vegan).banned, false, p.food.name);
  const plan = P.planDay({ pool, targets: T, mealNames: MEALS3, rules: vegan });
  for (const meal of plan.meals) for (const item of meal.items) assert.equal(checkFood(item.food, vegan).banned, false, item.food.name);
  // per-meal rule: no rice at dinner
  const pool2 = P.buildPool({ own: own(['Chicken breast, cooked', 'White rice, cooked', 'Potato, baked', 'Broccoli', 'Olive oil']), fallback: [] });
  const noRice = P.planDay({ pool: pool2, targets: T, mealNames: MEALS3, mealRules: [{ meal: 'Dinner', term: 'rice' }] });
  assert.ok(!noRice.meals.find((m) => m.meal === 'Dinner').items.some((i) => /rice/i.test(i.food.name)));
});

test('honest answers when there is nothing to plan with', () => {
  assert.match(P.planDay({ pool: [], targets: T, mealNames: MEALS3 }).notes[0], /Add a few foods/);
  const pool = P.buildPool({ own: own(['Chicken breast, cooked']), fallback: [] });
  assert.match(P.planDay({ pool, targets: { kcal: null }, mealNames: MEALS3 }).notes[0], /Set your targets/);
  const full = P.planDay({ pool, targets: T, mealNames: MEALS3, logged: { Breakfast: [{ per100: { kcal: 2400, protein: 100, fat: 80, carbs: 300 }, grams: 100 }] } });
  assert.match(full.notes[0], /reached today's calories/);
  assert.equal(full.planned, false);
  // a one-food pool still plans, and says how far off it is
  const thin = P.planDay({ pool, targets: T, mealNames: MEALS3 });
  assert.equal(thin.planned, true);
  assert.equal(thin.ok, false);
});

test('meals make sense: breakfast foods at breakfast, at most four eggs', () => {
  const pool = P.buildPool({ own: own(['Chicken breast, cooked', 'Egg, whole', 'White rice, cooked', 'Potato, baked', 'Broccoli', 'Olive oil', 'Orange', 'Almonds', 'Milk, whole', 'Strawberries']), fallback: FALLBACK });
  const plan = P.planDay({ pool, targets: T, mealNames: MEALS3 });
  const names = (meal) => plan.meals.find((m) => m.meal === meal).items.map((i) => i.food.name);
  assert.ok(names('Breakfast').includes('Egg, whole'), names('Breakfast').join(', '));
  assert.ok(!names('Breakfast').includes('Chicken breast, cooked') || names('Breakfast').includes('Egg, whole'));
  assert.ok(names('Dinner').some((n) => /Chicken|rice|Potato/.test(n)), names('Dinner').join(', '));
  for (const m of plan.meals) for (const i of m.items) if (i.food.name === 'Egg, whole') assert.ok(i.grams <= 200, `${i.grams} g of egg`);
  assert.equal(plan.ok, true, JSON.stringify(plan.fit));
  assert.equal(P.mealKind('Breakfast'), 'breakfast');
  assert.equal(P.mealKind('Snack 2'), 'snack');
  assert.equal(P.mealKind('Lunch'), 'main');
  assert.equal(P.mealKind('Meal 5', 0.1), 'snack');
});

test('a stored plan keeps foods, not amounts, and re-balances when a meal is logged', () => {
  const pool = P.buildPool({ own: own(['Chicken breast, cooked', 'Egg, whole', 'White rice, cooked', 'Potato, baked', 'Broccoli', 'Olive oil', 'Orange', 'Almonds']), fallback: FALLBACK });
  const plan = P.planDay({ pool, targets: T, mealNames: MEALS3 });
  const stored = JSON.parse(JSON.stringify(P.storedPlan(plan, 0)));
  assert.deepEqual(Object.keys(stored.meals), MEALS3);
  assert.equal('grams' in stored.meals.Lunch[0], false);
  // unchanged day: the same foods come back, on target, and the answer is stable from one look to the next
  const again = P.replan({ stored, targets: T, mealNames: MEALS3 });
  assert.deepEqual(again.meals.map((m) => m.items.map((i) => i.key).sort()), plan.meals.map((m) => m.items.map((i) => i.key).sort()));
  assert.equal(again.ok, true, JSON.stringify(again.fit));
  assert.ok(Math.abs(again.fit.kcalPct) <= 3);
  assert.deepEqual(P.replan({ stored, targets: T, mealNames: MEALS3 }).meals.map((m) => m.items.map((i) => i.grams)), again.meals.map((m) => m.items.map((i) => i.grams)));
  // breakfast eaten, and it was bigger than planned: lunch and dinner shrink to fit
  const logged = { Breakfast: [{ per100: { kcal: 500, protein: 20, fat: 25, carbs: 50 }, grams: 220 }] }; // 1,100 kcal
  delete stored.meals.Breakfast;
  const after = P.replan({ stored, targets: T, mealNames: MEALS3, logged });
  assert.equal(after.meals[0].logged, true);
  const kcal = (p, meal) => p.meals.find((m) => m.meal === meal).totals.kcal;
  assert.ok(kcal(after, 'Lunch') + kcal(after, 'Dinner') < kcal(plan, 'Lunch') + kcal(plan, 'Dinner'));
  assert.ok(Math.abs(after.fit.kcalPct) <= 5, String(after.fit.kcalPct));
  // a rule added later removes the food from the plan
  const noChicken = P.replan({ stored, targets: T, mealNames: MEALS3, rules: { presets: [], bannedOther: ['chicken'] } });
  assert.ok(noChicken.meals.every((m) => m.items.every((i) => !/chicken/i.test(i.food.name))));
  // a meal with no stored foods is not planned
  delete stored.meals.Dinner;
  assert.deepEqual(P.replan({ stored, targets: T, mealNames: MEALS3 }).meals.map((m) => m.meal), ['Lunch']);
  assert.equal(P.replan({ stored: { seed: 0, meals: {} }, targets: T, mealNames: MEALS3 }).planned, false);
});

test('a high target with a short food list still gets there: more foods are added before amounts hit their ceilings', () => {
  const pool = P.buildPool({ own: [], fallback: FALLBACK });
  const plan = P.planDay({ pool, targets: { kcal: 3150, proteinG: 135, fatG: 105, carbsG: 415 }, mealNames: MEALS3 });
  assert.ok(Math.abs(plan.fit.kcalPct) <= 4, `calories off by ${plan.fit.kcalPct}%`);
  assert.equal(plan.exact || plan.ok, true);
  assert.ok(plan.totals.protein >= 0.95 * 135);
});

test('meal shares: snacks count half', () => {
  assert.deepEqual(P.mealShares(['Breakfast', 'Lunch', 'Snack', 'Dinner']).map((x) => Math.round(x * 1000) / 1000), [0.286, 0.286, 0.143, 0.286]);
  assert.deepEqual(P.mealShares(['A', 'B']), [0.5, 0.5]);
});
