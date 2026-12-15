// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — diaries from the v0.1 beta (`pd.<name>.*` localStorage keys) come over once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readBeta, mergeBeta } from '../../public/portion-daily/js/core/beta.js';
import { defaultState, migrate } from '../../public/portion-daily/js/core/schema.js';

function storage(obj) {
  const keys = Object.keys(obj);
  return { length: keys.length, key: (i) => keys[i], getItem: (k) => (k in obj ? obj[k] : null) };
}
const v01 = {
  'pd.you.day.2026-12-11': JSON.stringify([
    { meal: 'breakfast', name: 'Oats, regular', grams: 50, kcal: 190, protein: 6.5 },
    { meal: 'snacks', name: 'Banana', grams: 120, kcal: 107, protein: 1.3 },
    { meal: 'dinner', name: 'Bad', grams: 0, kcal: 10, protein: 0 },
  ]),
  'pd.you.userFoods': JSON.stringify([{ id: 'u-1', name: 'Mum\'s curry', grams: 300, kcal: 450, protein: 24, carbs: 40, fat: 20, confidence: 'low' }]),
  'pd.you.start': JSON.stringify('2026-12-11T17:00:00.000Z'),
  'pd.guest.day.2026-12-11': JSON.stringify([]),
  'portiondaily.ui': '{}',
};

test('readBeta finds the v0.1 user with data and ignores other keys', () => {
  const b = readBeta(storage(v01));
  assert.equal(b.name, 'you');
  assert.deepEqual(Object.keys(b.days), ['2026-12-11']);
  assert.equal(b.userFoods.length, 1);
  assert.equal(readBeta(storage({ 'portiondaily.v2': '{}' })), null);
  assert.equal(readBeta(null), null);
});

test('mergeBeta turns whole-entry numbers into per-100 g, maps meals, skips bad rows, runs once', () => {
  const s = defaultState(new Date(2026, 11, 12));
  const r = mergeBeta(s, readBeta(storage(v01)), new Date('2026-12-12T10:00:00Z'));
  assert.deepEqual(r, { days: 1, entries: 2, foods: 1 });
  const [oats, banana] = s.days['2026-12-11'].entries;
  assert.equal(oats.meal, 'Breakfast');
  assert.equal(banana.meal, 'Snack');
  assert.equal(oats.per100.kcal, 380);
  assert.equal(oats.per100.protein, 13);
  assert.equal(s.foods.custom[0].per100.kcal, 150);
  assert.equal(s.foods.custom[0].portions[0].grams, 300);
  assert.ok(s.meta.betaImportedAt);
  const back = migrate(JSON.parse(JSON.stringify(s)));
  assert.equal(back.days['2026-12-11'].entries.length, 2);
  assert.equal(back.meta.betaImport.entries, 2, 'the record survives a reload');
  assert.ok(back.meta.betaImportedAt);
});

test('a day already logged in v2 is left alone, and a food with the same name is not added twice', () => {
  const s = defaultState(new Date(2026, 11, 12));
  s.days['2026-12-11'] = { ...s.days['2026-12-11'], entries: [{ id: 'x', name: 'Eggs', meal: 'Breakfast', grams: 100, per100: { kcal: 143, protein: 12.6, fat: 9.5, carbs: 0.7 } }], waterMl: 0, portions: {}, habits: {} };
  s.foods.custom.push({ id: 'custom:a', name: "Mum's curry", per100: { kcal: 1, protein: 0, fat: 0, carbs: 0 }, portions: [] });
  const r = mergeBeta(s, readBeta(storage(v01)));
  assert.deepEqual(r, { days: 0, entries: 0, foods: 0 });
  assert.equal(s.days['2026-12-11'].entries[0].name, 'Eggs');
});
