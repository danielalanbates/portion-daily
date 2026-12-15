// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved. https://batesai.org
// Plate ideas (engine/plates.js): every food is in the generic table, each
// idea names exact foods with household amounts and no energy figures, food
// rules swap foods instead of emptying a meal, a day never repeats an idea,
// and "Another idea" on one meal leaves the others alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLATES, plateFoodNames, plateFor, platesFor, plateKind, dayPlates, dayNumber } from '../../public/portion-daily/js/engine/plates.js';

const table = JSON.parse(readFileSync(new URL('../../public/portion-daily/js/data/foods-generic.json', import.meta.url)));
const names = new Set(table.foods.map((r) => r[table.fields.indexOf('name')]));
const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
const day = (i) => new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);

test('every plate food is in the generic food table', () => {
  assert.deepEqual(plateFoodNames().filter((n) => !names.has(n)), []);
});

test('meals map to breakfast, main and snack lists', () => {
  assert.equal(plateKind('Breakfast'), 'breakfast');
  assert.equal(plateKind('Lunch'), 'main');
  assert.equal(plateKind('Dinner'), 'main');
  assert.equal(plateKind('Afternoon snack'), 'snack');
});

test('each food has a household amount and no energy or diet wording', () => {
  for (const list of Object.values(PLATES)) {
    for (const p of list) {
      for (const slot of p.slots) {
        for (const [name, grams, words] of (slot.choices || slot)) {
          assert.ok(grams > 0 && grams <= 300, `${p.id} ${name}: serving in range (${grams})`);
          assert.ok(/\d|\bhalf\b|\bone\b|\btwo\b|\ba (handful|small|medium|large)\b/i.test(words), `${p.id} ${name}: "${words}" has an amount`);
          assert.ok(!/\b\d+\s*(g|kcal|cal|calories)\b|protein|carb|\blean\b|\blight\b|low-fat/i.test(words), `${p.id} ${name}: "${words}"`);
        }
      }
    }
  }
});

test('lists are big enough to vary: 12+ breakfasts, 18+ main meals, 10+ snacks', () => {
  assert.ok(platesFor('Breakfast').length >= 12);
  assert.ok(platesFor('Lunch').length >= 18);
  assert.ok(platesFor('Snack').length >= 10);
});

const VEGAN = { presets: ['vegan'] };
const NO_DAIRY_GLUTEN = { presets: ['milk', 'gluten'] };
const NO_EGG_PEANUT = { presets: ['egg', 'peanut', 'milk'] };

test('food rules swap foods instead of emptying a meal', () => {
  for (const rules of [VEGAN, NO_DAIRY_GLUTEN, NO_EGG_PEANUT]) {
    for (const meal of MEALS) assert.ok(platesFor(meal, { rules }).length >= 6, `${meal} under ${JSON.stringify(rules)}: ${platesFor(meal, { rules }).length}`);
  }
});

test('vegan ideas hold no animal foods', () => {
  for (const meal of MEALS) {
    for (const p of platesFor(meal, { rules: VEGAN })) {
      for (const [n] of p.items) assert.ok(!/^(egg|milk|yogurt|cheese|butter)|\begg|yogurt|cheese|chicken|salmon|tuna|turkey|beef|pork|shrimp|honey|\bcod\b|fish/i.test(n), `${p.title}: ${n}`);
    }
  }
});

test('no-gluten ideas skip wheat bread, bagels, flour tortillas, pasta and soba', () => {
  for (const meal of MEALS) {
    for (const p of platesFor(meal, { rules: NO_DAIRY_GLUTEN })) {
      for (const [n] of p.items) assert.ok(!/whole-wheat|whole wheat|bagel|english muffin|flour tortilla|tortillas, ready-to-bake|soba|pita|spaghetti, cooked|crackers, whole/i.test(n) || /gluten-free/i.test(n), `${p.title}: ${n}`);
    }
  }
  assert.ok(platesFor('Breakfast', { rules: NO_DAIRY_GLUTEN }).length >= 6);
});

test('a day never repeats an idea and the set changes from day to day', () => {
  let overlap = 0;
  let prev = null;
  for (let i = 0; i < 60; i++) {
    const titles = Object.values(dayPlates(MEALS, day(i))).map((p) => p.title);
    assert.equal(titles.length, 4);
    assert.equal(new Set(titles).size, titles.length, `${day(i)}: ${titles.join(' / ')}`);
    if (prev) overlap += titles.filter((t) => prev.includes(t)).length;
    prev = titles;
  }
  assert.ok(overlap <= 12, `few ideas carry over to the next day (${overlap} in 60 days)`);
});

test('lunch and dinner differ even when food rules leave few ideas', () => {
  const rules = { presets: ['vegan', 'gluten', 'soy'] };
  for (let i = 0; i < 30; i++) {
    const p = dayPlates(MEALS, day(i), { rules });
    assert.ok(p.Breakfast, `${day(i)} has a breakfast`);
    if (p.Lunch && p.Dinner) assert.notEqual(p.Lunch.title, p.Dinner.title);
  }
});

test('Another idea changes only its own meal and cycles through the rest', () => {
  const base = dayPlates(MEALS, '2026-12-13');
  const seen = new Set();
  const n = platesFor('Lunch').length;
  for (let k = 0; k < n * 2; k++) {
    const p = dayPlates(MEALS, '2026-12-13', {}, { Lunch: k });
    assert.equal(p.Dinner.title, base.Dinner.title);
    assert.equal(p.Breakfast.title, base.Breakfast.title);
    assert.notEqual(p.Lunch.title, p.Dinner.title);
    seen.add(p.Lunch.title);
  }
  assert.equal(seen.size, n - 1);
  assert.notEqual(dayPlates(MEALS, '2026-12-13', {}, { Lunch: 1 }).Lunch.title, base.Lunch.title);
});

test('the same day and presses always give the same ideas', () => {
  assert.deepEqual(dayPlates(MEALS, '2026-12-20', {}, { Dinner: 3 }), dayPlates(MEALS, '2026-12-20', {}, { Dinner: 3 }));
  assert.equal(dayNumber('2026-01-02') - dayNumber('2026-01-01'), 1);
});

test('a meal no idea fits comes back empty, not wrong', () => {
  const rules = { bannedOther: ['oats', 'egg', 'yogurt', 'bread', 'tortilla', 'bagel', 'muffin', 'tofu', 'cottage', 'potato', 'rice', 'peanut', 'almond', 'sunflower', 'salmon', 'beans', 'chia'] };
  const p = dayPlates(['Breakfast'], '2026-12-13', { rules });
  if (p.Breakfast) for (const [n] of p.Breakfast.items) assert.ok(!/oats|egg|yogurt|bread|tortilla|bagel|muffin|tofu|cottage|potato|rice/i.test(n), n);
});

test('plateFor still picks by seed and wraps', () => {
  const list = platesFor('Dinner');
  assert.equal(plateFor('Dinner', list.length).title, plateFor('Dinner', 0).title);
});
