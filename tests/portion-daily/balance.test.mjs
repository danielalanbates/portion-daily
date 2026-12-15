// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the weekly balance (engine/balance.js) and coach picks for one meal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as B from '../../public/portion-daily/js/engine/balance.js';
import * as P from '../../public/portion-daily/js/engine/planner.js';
import { makeEntry } from '../../public/portion-daily/js/engine/nutrition.js';
import { addDays } from '../../public/portion-daily/js/core/dates.js';
import { evaluate } from '../../public/portion-daily/js/engine/safety.js';
import { deriveNow } from '../../public/portion-daily/js/engine/derive.js';
import { defaultState } from '../../public/portion-daily/js/core/schema.js';
import { toFood } from '../../public/portion-daily/js/data/foods.js';

const TODAY = '2026-12-12';
const OK = { mode: 'normal', level: 'ok', caution: false, allow: { targets: true, manualTargets: true, deficit: true, flexWeek: true }, limits: {}, reasons: [] };
const FOOD = { name: 'Test food', per100: { kcal: 100, protein: 5, fat: 3, carbs: 12 } };

/** A logged day: three meals adding up to `kcal`. */
function dayOf(kcal, steps = null) {
  const g = kcal / 3;
  return { entries: ['Breakfast', 'Lunch', 'Dinner'].map((meal, i) => makeEntry(FOOD, { id: `e${i}`, grams: g, meal })), waterMl: 0, steps };
}
function week(kcals, steps = []) {
  const days = {};
  kcals.forEach((k, i) => { if (k !== null) days[addDays(TODAY, -(i + 1))] = dayOf(k, steps[i] ?? null); });
  return days;
}
const run = (over) => B.weekBalance({ today: TODAY, targetKcal: 2000, fiberG: 28, floorKcal: 1500, safety: OK, trackingMode: 'calories', ...over });

test('balance: nothing to show after an on-target week, or for small noise', () => {
  assert.equal(run({ days: week([2000, 2000, 2000]) }), null);
  assert.equal(run({ days: week([2100, 2000, 2000]) }), null, '100 kcal over is logging noise');
});

test('balance: extra calories raise the fiber aim and give tips, with no restriction by default', () => {
  const b = run({ days: week([2600, 2000, 2000]) });
  assert.ok(b);
  assert.equal(b.overKcal, 600);
  assert.equal(b.fiberG, 33, '+5 g fiber');
  assert.equal(b.spread.on, false, 'spreading is opt-in');
  assert.ok(b.tips.some((t) => t.id === 'normal' && /No skipping meals/.test(t.text)));
  assert.ok(!b.tips.some((t) => /burn/i.test(t.text) && !/not for "burning off"/.test(t.text)), 'steps are never priced as burning food');
  const big = run({ days: week([3200, 2000, 2000]) });
  assert.equal(big.fiberG, 36, '+8 g after half a day or more');
});

test('balance: under-target days earlier in the week count against the extra', () => {
  assert.equal(run({ days: week([2600, 1500, 2000]) }), null);
});

test('balance: today\'s own extra shows, but never lowers today\'s target', () => {
  const days = week([2000, 2000]);
  days[TODAY] = dayOf(2700);
  const b = run({ days, spread: true });
  assert.equal(b.todayKcal, 700);
  assert.equal(b.spread.on, false);
});

test('balance: an opted-in spread is small, capped and never below the floor', () => {
  const b = run({ days: week([3500, 2000, 2000]), spread: true });
  assert.equal(b.spread.on, true);
  assert.equal(b.spread.perDayKcal, 200, 'at most 10% of a day');
  assert.equal(b.spread.targetKcal, 1800);
  const small = run({ days: week([2450, 2000, 2000]), spread: true });
  assert.equal(small.spread.perDayKcal, 150, '450 over three days');
  const floor = run({ days: week([3500]), spread: true, floorKcal: 1950 });
  assert.equal(floor.spread.targetKcal, 1950, 'the D1 floor holds');
  const t = B.dayTargets({ kcal: 2000, proteinG: 150, fatG: 70, carbsG: 192, fiberG: 28 }, b);
  assert.equal(t.kcal, 1800); assert.equal(t.proteinG, 150, 'protein is untouched');
  assert.ok(t.fatG < 70 && t.carbsG < 192);
});

test('balance: off in ED-safe mode, the caution group, no-deficit states and modes without numbers', () => {
  const days = week([3500, 2000]);
  assert.equal(run({ days, safety: { ...OK, mode: 'edSafe', allow: { ...OK.allow, manualTargets: false } } }), null);
  assert.equal(run({ days, safety: { ...OK, caution: true } }), null);
  assert.equal(run({ days, safety: { ...OK, allow: { ...OK.allow, deficit: false } } }), null);
  assert.equal(run({ days, trackingMode: 'portions' }), null);
  assert.equal(run({ days, trackingMode: 'habits' }), null);
  const noFlex = run({ days, spread: true, safety: { ...OK, allow: { ...OK.allow, flexWeek: false } } });
  assert.equal(noFlex.spread.on, false); assert.equal(noFlex.spread.allowed, false);
});

test('balance: the step goal follows rule M1 and stays inside the healthy range', () => {
  assert.equal(B.stepGoal(4200, 40).goal, 5500, '+1,000 plus the nudge');
  assert.equal(B.stepGoal(9600, 40, true).goal, 10000, 'never past 10,000');
  assert.equal(B.stepGoal(10500, 40, true), null, 'already at the top: no push');
  assert.equal(B.stepGoal(7900, 65, true).goal, 8000, '8,000 at 60 and over');
  const b = run({ days: week([2800, 2000, 2000], [6000, 6400, 6200]), stepsOn: true });
  assert.equal(b.steps.goal, 8500);
  assert.equal(run({ days: week([2800], [6000]) }).steps, null, 'no step goal while the tracker is off');
});

test('balance: derive applies it for a real user and leaves the targets in force alone', () => {
  const s = defaultState(new Date('2026-12-12T12:00:00Z'));
  s.profile.birthDate = '1988-01-01'; s.profile.heightCm = 180; s.profile.sex = 'male';
  s.profile.screen = { ...s.profile.screen, answeredAt: '2026-12-01T12:00:00Z', scoff: [false, false, false, false, false], edHistory: false, conditions: [] };
  s.goal.type = 'maintain'; s.goal.startWeightKg = 85; s.meta.onboardedAt = '2026-12-01T12:00:00Z';
  s.weights = [{ date: '2026-12-01', kg: 85 }];
  const base = deriveNow(s, TODAY);
  assert.equal(base.balance, null);
  s.days[addDays(TODAY, -1)] = dayOf(base.targets.kcal + 900);
  s.meta.updatedAt = 'x';
  const d = deriveNow(s, TODAY);
  assert.ok(d.balance);
  assert.equal(d.targets.kcal, base.targets.kcal, 'targets in force unchanged');
  assert.equal(d.dayTargets.kcal, base.targets.kcal, 'no spread unless opted in');
  assert.ok(d.dayTargets.fiberG > d.targets.fiberG);
  s.prefs.balance.spread = true;
  const d2 = deriveNow(s, TODAY);
  assert.ok(d2.dayTargets.kcal < base.targets.kcal);
  assert.ok(d2.dayTargets.kcal >= base.targets.kcal * 0.9);
  // a positive screen alone is extra care (S9a): numbers stay on
  s.profile.screen.scoff = [true, true, false, false, false];
  assert.equal(evaluate(s, TODAY, 85).mode, 'guarded');
  // a past eating-disorder diagnosis is ED-safe mode: nothing at all
  s.profile.screen.edHistory = true;
  const ed = deriveNow(s, TODAY);
  assert.equal(evaluate(s, TODAY, 85).mode, 'edSafe');
  assert.equal(ed.balance, null);
});

// ---- coach picks: one meal at a time ----
const table = JSON.parse(readFileSync(new URL('../../public/portion-daily/js/data/foods-generic.json', import.meta.url), 'utf8'));
const have = (name) => table.foods.some((r) => r[1] === name);
const generic = (name) => toFood(table.foods.find((r) => r[1] === name), table.fields);
const POOL = P.buildPool({ own: [], fallback: P.FALLBACK_NAMES.filter(have).map(generic) });
const T = { kcal: 2400, proteinG: 160, fatG: 80, carbsG: 260 };
const MEALS = ['Breakfast', 'Lunch', 'Snack', 'Dinner'];

test('coach pick: one meal gets only its share, the others stay free', () => {
  const plan = P.planDay({ pool: POOL, targets: T, mealNames: MEALS, reserve: ['Breakfast', 'Snack', 'Dinner'] });
  const lunch = plan.meals.find((m) => m.meal === 'Lunch');
  assert.ok(lunch.items.length > 0);
  for (const m of plan.meals) if (m.meal !== 'Lunch') assert.equal(m.items.length, 0, `${m.meal} stays empty`);
  const share = P.mealShares(MEALS)[1];
  assert.ok(Math.abs(lunch.totals.kcal - T.kcal * share) <= T.kcal * share * 0.15, `lunch ${lunch.totals.kcal} near ${T.kcal * share}`);
  assert.ok(plan.ok, 'judged on its own share');
});

test('coach pick: a partial plan re-balances without swallowing the whole day', () => {
  const plan = P.planDay({ pool: POOL, targets: T, mealNames: MEALS, reserve: ['Breakfast', 'Snack', 'Dinner'] });
  const stored = P.storedPlan(plan, 0, { partial: true });
  assert.equal(stored.partial, true);
  assert.deepEqual(Object.keys(stored.meals), ['Lunch']);
  const again = P.replan({ stored, targets: T, mealNames: MEALS });
  const lunch = again.meals.find((m) => m.meal === 'Lunch');
  assert.ok(lunch.totals.kcal < T.kcal * 0.5, 'lunch keeps its share, not the whole day');
});

test('coach pick: the fiber preference adds vegetables to a main meal', () => {
  const plain = P.planDay({ pool: POOL, targets: T, mealNames: MEALS, reserve: ['Breakfast', 'Snack', 'Lunch'] });
  const fiber = P.planDay({ pool: POOL, targets: T, mealNames: MEALS, reserve: ['Breakfast', 'Snack', 'Lunch'], prefer: { fiber: true } });
  const vegCount = (p) => p.meals.find((m) => m.meal === 'Dinner').items.filter((i) => i.role === 'veg').length;
  assert.ok(vegCount(fiber) >= vegCount(plain));
  assert.ok(vegCount(fiber) >= 2, 'two vegetables at dinner');
});
