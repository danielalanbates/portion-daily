// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — reviewed restaurant dishes (Dec 19 2026): the IHOP Big
// Steak Omelette search comes back empty because restaurant menu items are
// in none of the other sources (no USDA menus, no retail label index, and
// the one Open Food Facts entry is physically impossible and dropped).
import test from 'node:test';
import assert from 'node:assert/strict';
import { RESTAURANTS, searchRestaurants } from '../../public/portion-daily/js/data/restaurants.js';
import * as V from '../../public/portion-daily/js/engine/verify.js';
import { rankPackaged } from '../../public/portion-daily/js/data/packaged.js';
import { migrate } from '../../public/portion-daily/js/core/schema.js';

const NOW = new Date('2026-12-19T12:00:00.000Z');
const dish = RESTAURANTS.find((d) => d.id === 'rest:ihop-big-steak-omelette');
assert.ok(dish, 'the IHOP dish exists');

test('the IHOP entry passes the review arithmetic with nothing doubtful', () => {
  const { impossible, doubtful } = V.checkNumbers(dish.per100, { servingG: dish.portions[0].grams });
  assert.deepEqual(impossible, []);
  assert.deepEqual(doubtful, []);
});

test('the IHOP entry carries the verified mark as a reviewed food', () => {
  const c = V.checkmark(dish);
  assert.equal(c.verified, true);
  assert.equal(c.kind, 'reviewed');
  assert.match(c.text, /manufacturer.s published nutrition facts/);
});

test('brand, brand-less and misspelled queries all find the IHOP dish first', () => {
  for (const q of ['ihop steak omelette', 'steak omelette', 'big steak omelette', 'IHOP Big Steak Omelette', 'steak omelet']) {
    const hits = searchRestaurants(q);
    assert.ok(hits.length > 0, q);
    assert.equal(hits[0].brand, 'IHOP', q);
    assert.equal(hits[0].id, 'rest:ihop-big-steak-omelette', q);
  }
});

test('one serving reproduces the published panel (within label rounding)', () => {
  const f = dish.portions[0].grams / 100;
  assert.equal(dish.portions[0].grams, 556);
  // Per-100 g values are rounded to the label's own precision (kcal whole,
  // grams to 0.1), so one serving lands within 2 kcal / 1 g of the panel.
  assert.ok(Math.abs(dish.per100.kcal * f - 1010) <= 2);
  assert.ok(Math.abs(dish.per100.protein * f - 64) <= 1);
  assert.ok(Math.abs(dish.per100.fat * f - 68) <= 1);
  assert.ok(Math.abs(dish.per100.carbs * f - 37) <= 1);
});

test('unrelated foods do not match the restaurant table', () => {
  assert.deepEqual(searchRestaurants('grilled chicken breast'), []);
  assert.deepEqual(searchRestaurants('  '), []);
});

test('the dish ranks as a verified food, ahead of a crowd-sourced lookalike', () => {
  const off = { id: 'off:123', name: 'Big Steak Omelette', brand: 'IHOP', source: 'off', per100: { kcal: 200, protein: 10, fat: 12, carbs: 8 } };
  const ranked = rankPackaged([off, dish], 'ihop steak omelette');
  assert.deepEqual(ranked.map((f) => f.source), ['checked', 'off']);
});

test('the mark survives a save-and-reload; a forged one does not', () => {
  const s = migrate({ version: 2, foods: { custom: [dish] } }, NOW);
  const kept = s.foods.custom.find((f) => f.id === dish.id);
  assert.equal(kept.source, 'checked');
  assert.equal(kept.brand, 'IHOP');
  const forged = migrate({ version: 2, foods: { custom: [{ ...dish, check: null }] } }, NOW);
  assert.equal(forged.foods.custom.find((f) => f.id === dish.id).source, 'custom');
});
