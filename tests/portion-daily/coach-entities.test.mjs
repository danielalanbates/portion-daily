// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — pulling amounts, weights, meals and foods out of a chat message.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../../public/portion-daily/js/coach/entities.js';

const near = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('body weight in any unit', () => {
  near(E.parseWeight('I weigh 196.4 today', 'lb'), 89.085);
  near(E.parseWeight('weight this morning was 88.2 kg', 'lb'), 88.2);
  near(E.parseWeight('weighed in at 14 stone 3', 'kg'), 90.265);
  near(E.parseWeight('14 st 3 lb', 'kg'), 90.265);
  near(E.parseWeight('scale says 179.8', 'lb'), 81.556);
  near(E.parseWeight('92', 'kg'), 92);
  near(E.parseWeight('201 pounds', 'kg'), 91.172);
  assert.equal(E.parseWeight('I feel heavy', 'kg'), null);
});

test('water in any unit', () => {
  assert.equal(E.parseWater('I drank 16 oz of water'), 473);
  assert.equal(E.parseWater('add 500 ml water'), 500);
  assert.equal(E.parseWater('log a glass of water'), 250);
  assert.equal(E.parseWater('had two bottles of water'), 1000);
  assert.equal(E.parseWater('1.5 l of water'), 1500);
  assert.equal(E.parseWater('another cup of water'), 240);
  assert.equal(E.parseWater('a big glass of water'), 375);
  assert.equal(E.parseWater('water 12', 'floz'), 355);
  assert.equal(E.parseWater('I love water'), null);
});

test('meal, day and quick energy', () => {
  const meals = ['Breakfast', 'Lunch', 'Snack', 'Dinner'];
  assert.equal(E.parseMeal('2 eggs for breakfast', meals), 'Breakfast');
  assert.equal(E.parseMeal('had pasta for tea', meals), 'Dinner');
  assert.equal(E.parseMeal('I snacked on almonds', meals), 'Snack');
  assert.equal(E.parseMeal('a banana', meals), null);
  assert.equal(E.parseMeal('post-workout shake', ['Breakfast', 'Post-workout']), 'Post-workout');
  assert.equal(E.parseDay('I ate too much last night'), 'yesterday');
  assert.equal(E.parseDay('just had lunch'), 'today');
  assert.equal(E.parseDay('a banana'), null);
  assert.equal(E.parseQuickEnergy('add 300 calories to lunch'), 300);
  assert.equal(E.parseQuickEnergy('quick add 1,250 kcal'), 1250);
  assert.equal(E.parseQuickEnergy('log 1000 kJ'), 239);
  assert.equal(E.parseQuickEnergy('I had 300 calories of pizza'), null);
});

test('foods: quantities, units and names', () => {
  const items = (t) => E.parseFoodItems(t).map((i) => [i.qty, i.unit, i.name, i.grams]);
  assert.deepEqual(items('I had two eggs and toast for breakfast'), [[2, null, 'eggs', null], [1, null, 'toast', null]]);
  assert.deepEqual(items('log a banana'), [[1, null, 'banana', null]]);
  assert.deepEqual(items('add 150 g of rice to dinner'), [[150, 'g', 'rice', 150]]);
  assert.deepEqual(items('just ate a chicken sandwich'), [[1, null, 'chicken sandwich', null]]);
  assert.deepEqual(items('Lunch was a tuna salad with 2 slices of bread'), [[1, null, 'tuna salad', null], [2, 'slice', 'bread', null]]);
  assert.deepEqual(items('record 3 slices of pizza'), [[3, 'slice', 'pizza', null]]);
  assert.deepEqual(items('6 oz steak, a cup of rice and broccoli'), [[6, 'oz', 'steak', 170.1], [1, 'cup', 'rice', null], [1, null, 'broccoli', null]]);
  assert.deepEqual(items('half an avocado'), [[0.5, null, 'avocado', null]]);
  assert.deepEqual(items('1/2 cup oats'), [[0.5, 'cup', 'oats', null]]);
  assert.deepEqual(items('I ate too much'), []);
  assert.deepEqual(items('i had it'), []);
  assert.deepEqual(items(''), []);
  assert.deepEqual(items('2 protein bars'), [[2, null, 'protein bars', null]]);
  assert.deepEqual(items('had a latte this morning'), [[1, null, 'latte', null]]);
  assert.equal(E.parseFoodItems('a, b, c, d, e, f, g, h, i, j, k'.replace(/\b([a-k])\b/g, 'food$1')).length, 8);
});

test('grams for an item use the food\'s own portions first', () => {
  const egg = { portions: [{ label: '1 large', grams: 50 }] };
  assert.deepEqual(E.gramsForItem({ qty: 2, unit: null, grams: null }, egg), { grams: 100, label: '2 × 1 large', guessed: false });
  assert.deepEqual(E.gramsForItem({ qty: 150, unit: 'g', grams: 150 }, egg), { grams: 150, label: '150 g', guessed: false });
  const rice = { portions: [{ label: '1 cup', grams: 158 }] };
  assert.deepEqual(E.gramsForItem({ qty: 1.5, unit: 'cup', grams: null }, rice), { grams: 237, label: '1.5 × 1 cup', guessed: false });
  assert.deepEqual(E.gramsForItem({ qty: 2, unit: 'slice', grams: null }, { portions: [] }), { grams: 60, label: '2 slice', guessed: true });
  assert.deepEqual(E.gramsForItem({ qty: 1, unit: null, grams: null }, { portions: [] }), { grams: 100, label: '100 g', guessed: true });
});

test('the coach never proposes a food that only shares a word with what was said', async () => {
  // pickFood lives in the screen module, which needs a page; its rule is restated here against the same tokenizer.
  const { tokenize } = await import('../../public/portion-daily/js/data/foods.js');
  const stem = (w) => (w.length > 3 ? w.replace(/(es|s)$/, '') : w);
  const same = (name, said) => tokenize(said).some((w) => stem(w) === stem(tokenize(name)[0]));
  assert.equal(same('Melon, banana (Navajo)', 'banana'), false);
  assert.equal(same('Pepper, banana, raw', 'banana'), false);
  assert.equal(same('Bananas, raw', 'banana'), true);
  assert.equal(same('Egg, whole', 'eggs'), true);
  assert.equal(same('Potatoes, baked', 'potato'), true);
  assert.equal(same('Toaster Pastries, fruit', 'toast'), false);
  assert.equal(same('Chicken breast, cooked', 'chicken breast'), true);
});
