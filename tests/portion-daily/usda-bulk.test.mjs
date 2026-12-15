// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — reading the USDA bulk downloads, and what the full table holds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { streamFoods, usdaPortions, amountText, nutrientAmounts } from '../../tools/portion-daily/usda_bulk.mjs';
import { MICROS_COUNT } from '../../public/portion-daily/js/data/micros-meta.js';

const table = JSON.parse(readFileSync(new URL('../../public/portion-daily/js/data/foods-generic.json', import.meta.url), 'utf8'));
const micros = JSON.parse(readFileSync(new URL('../../public/portion-daily/js/data/foods-micros.json', import.meta.url), 'utf8'));

test('streamFoods reads one food at a time, however the file is cut into chunks', async () => {
  const foods = [
    { fdcId: 1, description: 'Plain', foodNutrients: [{ nutrient: { number: '208' }, amount: 52 }] },
    { fdcId: 2, description: 'Braces } ] { [ inside "quotes" and a \\ backslash', foodPortions: [{ gramWeight: 30, portionDescription: '1 slice' }] },
    { fdcId: 3, description: 'Ünïcode — 1/2 cup', nested: { deep: [{ a: [1, 2, { b: '}' }] }] } },
  ];
  const bytes = Buffer.from(JSON.stringify({ SurveyFoods: foods }), 'utf8');
  for (const size of [1, 7, 64, bytes.length]) {
    const chunks = [];
    for (let i = 0; i < bytes.length; i += size) chunks.push(bytes.subarray(i, i + size));
    const out = [];
    for await (const f of streamFoods(Readable.from(chunks))) out.push(f);
    assert.deepEqual(out, foods, `chunk size ${size}`);
  }
});

test('portions: all three USDA shapes become plain household measures', () => {
  // SR Legacy: an amount and a modifier.
  assert.deepEqual(usdaPortions({ foodPortions: [
    { sequenceNumber: 2, amount: 1, modifier: 'large', gramWeight: 50, measureUnit: { name: 'undetermined' } },
    { sequenceNumber: 1, amount: 0.5, modifier: 'cup, sliced', gramWeight: 75, measureUnit: { name: 'undetermined' } },
    { sequenceNumber: 3, amount: 1, modifier: 'unit (yield from 1 lb ready-to-cook chicken)', gramWeight: 52, measureUnit: { name: 'undetermined' } },
  ] }), [['1/2 cup, sliced', 75], ['1 large', 50]]);
  // Foundation: an amount and a unit; "RACC" is label jargon.
  assert.deepEqual(usdaPortions({ foodPortions: [
    { sequenceNumber: 1, amount: 1, measureUnit: { name: 'spear' }, modifier: '', gramWeight: 40.4 },
    { sequenceNumber: 2, amount: 1, measureUnit: { name: 'RACC' }, gramWeight: 30 },
  ] }), [['1 spear', 40.4]]);
  // Survey foods: a ready description; the usual amount leads; a 40 fl oz bottle is not a portion.
  assert.deepEqual(usdaPortions({ foodPortions: [
    { sequenceNumber: 1, portionDescription: '1 miniature', gramWeight: 60 },
    { sequenceNumber: 2, portionDescription: '1 cheeseburger', gramWeight: 165 },
    { sequenceNumber: 3, portionDescription: 'Quantity not specified', gramWeight: 165 },
    { sequenceNumber: 4, portionDescription: '1 bottle (40 fl oz)', gramWeight: 1200 },
    { sequenceNumber: 5, portionDescription: '1 cubic inch', gramWeight: 17 },
  ] }), [['1 cheeseburger', 165], ['1 miniature', 60]]);
  assert.deepEqual(usdaPortions({ foodPortions: [{ portionDescription: 'Quantity not specified', gramWeight: 240 }, { portionDescription: '1 fl oz (NFS)', gramWeight: 30 }] }), [['1 serving', 240], ['1 fl oz', 30]]);
  assert.deepEqual(usdaPortions({}), []);
});

test('amounts read as people say them, and nutrients are keyed by USDA number', () => {
  assert.deepEqual([0.5, 1, 1.5, 0.25, 2, 0.333, 1.2].map(amountText), ['1/2', '1', '1 1/2', '1/4', '2', '1/3', '1.2']);
  assert.deepEqual(nutrientAmounts({ foodNutrients: [{ nutrient: { number: '208' }, amount: 52 }, { nutrient: { number: '269.3' }, amount: 10.4 }, { nutrient: { number: '203' }, amount: -1 }, { nutrient: {}, amount: 3 }] }), { 208: 52, '269.3': 10.4 });
});

test('the full table: dishes as eaten and restaurant food, with portions people use', () => {
  assert.equal(table.pages, 'bulk', 'the app ships the full (bulk) build');
  assert.ok(table.foods.length > 12000, `only ${table.foods.length} foods`);
  const byName = (name) => table.foods.find((r) => r[1] === name);
  for (const name of ['Pizza, cheese', 'Pizza, pepperoni', 'French fries', 'Cheeseburger', 'Hamburger', 'Burrito', 'Pad Thai', 'Coffee, Latte', "Big Mac (McDonald's)", "McDonald's, Egg McMuffin"]) assert.ok(byName(name), `missing ${name}`);
  assert.deepEqual(byName("Big Mac (McDonald's)")[11][0], ["1 McDonald's Big Mac", 205]);
  assert.equal(byName('Pizza, cheese')[11].some(([label]) => label === '1 piece'), true);
  let withPortions = 0;
  for (const row of table.foods) {
    assert.ok(!/\bNFS\b|NS as to|For Reference Only|McDONALD/.test(row[1]) || /cacao/.test(row[1]), `survey jargon in a name: ${row[1]}`);
    assert.ok(row[11].length <= 4, `${row[1]}: ${row[11].length} portions`);
    for (const [label, grams] of row[11]) assert.ok(label.length <= 40 && grams > 0 && grams < 1000, `${row[1]}: ${label} ${grams}`);
    if (row[11].length) withPortions += 1;
  }
  assert.ok(withPortions / table.foods.length > 0.9, `only ${withPortions} foods have a household portion`);
  // Fiber and sodium are no longer missing for most foods.
  const known = (i) => table.foods.filter((r) => r[i] !== null).length / table.foods.length;
  assert.ok(known(6) > 0.9 && known(9) > 0.95, `fiber ${known(6)}, sodium ${known(9)}`);
});

test('vitamin data covers the table, so the Micronutrients level is on', () => {
  assert.ok(MICROS_COUNT > 12000, `MICROS_COUNT ${MICROS_COUNT}`);
  assert.equal(Object.keys(micros.foods).length, MICROS_COUNT);
  assert.equal(micros.fields.length, 20);
  const ids = new Set(table.foods.map((r) => String(r[0])));
  for (const id of Object.keys(micros.foods)) assert.ok(ids.has(id), `vitamin row for a food not in the table: ${id}`);
  // Orange: vitamin C is the textbook value (USDA: 53.2 mg per 100 g).
  const orange = table.foods.find((r) => r[1] === 'Orange');
  assert.equal(micros.foods[String(orange[0])][micros.fields.indexOf('vitC')], 53.2);
});
