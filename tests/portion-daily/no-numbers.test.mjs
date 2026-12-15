// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved. https://batesai.org
// No-numbers mode (S9, S3, habits and hand-portion levels): one switch decides
// whether the diary shows or asks for numbers, every add path logs by name with
// a plain size, and no screen asks for grams or calories while it is off.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { numbersShown, SIZES, plainAmount } from '../../public/portion-daily/js/ui/fmt.js';
import { plainEntry, plainServing } from '../../public/portion-daily/js/ui/food-sheet.js';
import { defaultState, normalize } from '../../public/portion-daily/js/core/schema.js';

const st = (trackingMode) => ({ prefs: { trackingMode } });
const safe = (mode, manualTargets = true) => ({ mode, allow: { manualTargets } });

test('numbers show only when tracking numbers and the health check allows them', () => {
  assert.equal(numbersShown(st('calories'), safe('standard')), true);
  assert.equal(numbersShown(st('macros'), safe('standard')), true);
  assert.equal(numbersShown(st('calories'), safe('edSafe', false)), false);
  assert.equal(numbersShown(st('calories'), safe('edSafe', true)), false);
  assert.equal(numbersShown(st('calories'), safe('unscreened', false)), false);
  assert.equal(numbersShown(st('calories'), safe('minor', false)), false);
  assert.equal(numbersShown(st('portions'), safe('standard')), false);
  assert.equal(numbersShown(st('habits'), safe('standard')), false);
});

test('sizes are small, regular and large around a usual serving', () => {
  assert.deepEqual(SIZES.map((s) => s.value), ['small', 'regular', 'large']);
  const egg = { id: 'g:1', name: 'Egg, whole, cooked, hard-boiled', per100: { kcal: 155, protein: 12.6, fat: 10.6, carbs: 1.1 }, portions: [{ label: '1 large', grams: 50 }] };
  assert.deepEqual(plainServing(egg), { grams: 50, label: '1 large', last: false });
  const e = plainEntry(egg, { id: 'x', size: 'large', meal: 'Breakfast' });
  assert.equal(e.grams, 75);
  assert.equal(e.size, 'large');
  assert.equal(e.baseGrams, 50);
  assert.equal(plainAmount(e), 'Large');
  const last = plainServing({ ...egg, lastGrams: 100, lastQty: 2, lastPortion: '1 large' });
  assert.equal(last.grams, 100);
  assert.equal(last.last, true);
  assert.equal(plainServing({ name: 'x', per100: {}, portions: [] }).grams, 100);
});

test('plain amounts never show grams', () => {
  assert.equal(plainAmount({ grams: 137 }), '');
  assert.equal(plainAmount({ grams: 150, portionLabel: '150 g' }), '');
  assert.equal(plainAmount({ grams: 100, portionLabel: '1 medium potato', qty: 1 }), '1 × medium potato');
  assert.equal(plainAmount({ grams: 240, portionLabel: '1 cup' }), '1 cup');
  assert.equal(plainAmount({ grams: 100, quick: true, size: 'small' }), 'Small');
});

test('size and base serving survive saving and loading', () => {
  const s = defaultState(new Date('2026-12-14T12:00:00Z'));
  s.days['2026-12-14'] = { ...s.days['2026-12-14'], entries: [{ id: 'a', name: 'Burrito bowl', meal: 'Lunch', grams: 100, per100: { kcal: 0, protein: 0, fat: 0, carbs: 0 }, quick: true, size: 'large', baseGrams: 80 }] };
  const n = normalize(JSON.parse(JSON.stringify(s)), new Date('2026-12-14T12:00:00Z'));
  const e = n.days['2026-12-14'].entries[0];
  assert.equal(e.size, 'large');
  assert.equal(e.baseGrams, 80);
  assert.equal(e.quick, true);
});

const src = (p) => readFileSync(new URL(`../../public/portion-daily/js/${p}`, import.meta.url), 'utf8');

test('every add path and number display checks the same switch', () => {
  for (const [file, needle] of [
    ['ui/food-sheet.js', 'if (!numbersOn(ctx)) return openPlainFoodSheet'],
    ['ui/food-sheet.js', 'if (!numbersOn(ctx)) return openPlainQuickAdd'],
    ['ui/screens/add.js', "numbersOn(ctx) ? h('button', { class: 'btn btn-secondary grow', type: 'button', onClick: () => openCreateFood"],
    ['ui/screens/today.js', 'if (!fmt.numbersShown(ctx.state, ctx.derived().safety)) { editEntryPlain'],
    ['ui/screens/today.js', 'const showNumbers = fmt.numbersShown(state, d.safety);'],
    ['ui/describe-sheet.js', 'return fmt.numbersShown(state, safety);'],
    ['ui/plan.js', 'fmt.numbersShown(ctx.state, ctx.derived().safety)'],
    ['ui/review.js', 'fmt.numbersShown(state, ctx.derived().safety)'],
    ['ui/screens/progress.js', 'const showNumbers = fmt.numbersShown(state, d.safety);'],
    ['ui/screens/more-food.js', 'const numbers = numbersOn(ctx);'],
    ['ui/screens/coach.js', 'if (numbersOn(ctx)) openCreateFood'],
  ]) assert.ok(src(file).includes(needle), `${file}: ${needle}`);
});

test('the plain sheets ask for no grams, calories or macros', () => {
  const s = src('ui/food-sheet.js');
  const plain = s.slice(s.indexOf('function openPlainFoodSheet'), s.indexOf('/** Log calories (and macros'))
    + s.slice(s.indexOf('function openPlainQuickAdd'), s.indexOf(' * Create (or edit) a custom food'));
  assert.ok(plain.length > 1000);
  assert.ok(!/Calories \(|Protein \(g\)|Amount \(g\)|inputmode: 'decimal'|fmt\.energy|foodLine\(/.test(plain));
});

// Dec 14 2026 (Daniel): a flagged or skipped health check keeps numbers on (S9a);
// the user's own "Hide numbers" switch turns them off (S9b).
import { evaluate } from '../../public/portion-daily/js/engine/safety.js';
test('S9a, S9b: extra care keeps numbers on; Hide numbers turns them off', () => {
  const s = defaultState(new Date('2026-12-14T12:00:00Z'));
  s.profile.birthDate = '1988-01-01'; s.profile.heightCm = 180; s.profile.sex = 'male';
  s.prefs.trackingMode = 'calories';
  assert.equal(numbersShown(s, evaluate(s, '2026-12-14', 90)), true, 'health check skipped');
  s.profile.screen = { ...s.profile.screen, answeredAt: '2026-12-14T12:00:00Z', scoff: [true, true, false, false, false], edHistory: false, conditions: [] };
  assert.equal(evaluate(s, '2026-12-14', 90).mode, 'guarded');
  assert.equal(numbersShown(s, evaluate(s, '2026-12-14', 90)), true, 'positive screen');
  s.prefs.hideNumbers = true;
  assert.equal(numbersShown(s, evaluate(s, '2026-12-14', 90)), false, 'hidden by choice');
  assert.equal(normalize(JSON.parse(JSON.stringify(s))).prefs.hideNumbers, true);
  s.prefs.hideNumbers = false; s.profile.screen.edHistory = true;
  assert.equal(numbersShown(s, evaluate(s, '2026-12-14', 90)), false, 'past diagnosis');
});
