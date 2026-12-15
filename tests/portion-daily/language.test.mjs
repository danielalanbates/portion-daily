// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — food names in the person's language (Dec 14 2026), and
// Daniel's exact search "Ben and Jerry's non dairy phish food".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameIn, nameFits, deviceLanguage, cleanFoodLanguage, foodLanguage } from '../../public/portion-daily/js/data/language.js';
import { offQueries, words } from '../../public/portion-daily/js/data/packaged.js';
import { parseLocal } from '../../public/portion-daily/js/engine/describe.js';

test('the device language decides when no language is chosen', () => {
  assert.equal(deviceLanguage({ languages: ['fr-CA', 'en-US'] }), 'fr');
  assert.equal(deviceLanguage({ languages: ['ja-JP'], language: 'ja' }), 'en');
  assert.equal(deviceLanguage(null), 'en');
  assert.equal(foodLanguage({ prefs: { foodLanguage: null } }, { languages: ['es-MX'] }), 'es');
  assert.equal(foodLanguage({ prefs: { foodLanguage: 'de' } }, { languages: ['es-MX'] }), 'de');
  assert.equal(cleanFoodLanguage('XX'), null);
  assert.equal(cleanFoodLanguage('NL'), 'nl');
});

test('a product needs a name in the language', () => {
  assert.equal(nameIn({ product_name: 'Phish Food - Non-Dairy', lang: 'en' }, 'en'), 'Phish Food - Non-Dairy');
  assert.equal(nameIn({ product_name: 'Glace vanille', lang: 'fr' }, 'en'), '');
  assert.equal(nameIn({ product_name: 'Glace vanille', product_name_en: 'Vanilla ice cream', lang: 'fr' }, 'en'), 'Vanilla ice cream');
  assert.equal(nameIn({ product_name: 'Something' }, 'en'), '', 'no language given and no English name');
  assert.equal(nameIn({ product_name: 'Мороженое', lang: 'en' }, 'en'), '', 'another alphabet');
});

test('names filed under the wrong language are read (Ben et Jerry, Ben en Jerry\'s chocola)', () => {
  assert.equal(nameIn({ product_name: 'Ben et Jerry', lang: 'en' }, 'en'), '');
  assert.equal(nameIn({ product_name: 'Ben en Jerry’s chocola', lang: 'en' }, 'en'), '');
  assert.equal(nameFits('Dunkle Vollmilchschokolade mit Browniestücken', 'en'), false);
  for (const n of ['Pico de gallo', 'Chili con carne', 'Caffe latte', 'Milk chocolate with almonds']) assert.equal(nameFits(n, 'en'), true, n);
  assert.equal(nameFits('Ben & Jerry\'s Glace en Pot Caramel Cookie Fix', 'fr'), true);
});

test('Daniel\'s exact search asks for the distinctive word on its own', () => {
  const q = offQueries("Ben and Jerry's non dairy phish food");
  assert.deepEqual(q.words, ['ben', 'jerry', 'non', 'dairy', 'phish', 'food']);
  assert.ok(q.all.includes('phish'), JSON.stringify(q.all));
  assert.ok(q.all.includes('non dairy phish food'));
  assert.ok(!q.all.includes('non dairy'), 'two common words alone are not a search');
});

test('possessives without the apostrophe and joined words are fixed', () => {
  assert.deepEqual(words('ben and jerrys nondairy'), ['ben', 'and', 'jerry', 'non', 'dairy']);
  assert.deepEqual(words('mcdonalds fries'), ['mcdonald', 'fries']);
  assert.deepEqual(words('oats'), ['oats']);
});

test('Describe keeps "Ben and Jerry\'s" as one food', () => {
  assert.deepEqual(parseLocal("Ben and Jerry's non dairy phish food").map((i) => i.food), ["ben & jerry's non dairy phish food"]);
  assert.deepEqual(parseLocal('ben and jerrys phish food and a coffee').map((i) => i.food), ['ben & jerrys phish food', 'coffee']);
  assert.deepEqual(parseLocal('2 eggs and toast').map((i) => i.food), ['eggs', 'toast']);
});

test('repeating a search keeps its Add from label row (the cache keeps it)', async () => {
  const api = await import('../../public/portion-daily/js/core/api.js');
  const store = {};
  globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; return { ok: true, status: 200, json: async () => ({ hits: [
    { code: '0076840000291', product_name: 'Phish Food - Non-Dairy', lang: 'en', brands: ['xx:ben-jerry-s'] },
    { code: '0076840100989', product_name: 'Phish Food Ice Cream', lang: 'en', brands: ['xx:ben-jerry-s'], nutriments: { 'energy-kcal_100g': 270, proteins_100g: 4 } },
    { code: '3758327373365', product_name: 'Ben et Jerry', lang: 'en', nutriments: { 'energy-kcal_100g': 196, proteins_100g: 3 } },
  ] }) }; };
  try {
    const q = "zz Ben and Jerry's non dairy phish food";
    const first = await api.searchPackaged(q);
    assert.deepEqual(first.map((f) => f.name), ['Phish Food Ice Cream'], 'the French-named product is left out');
    assert.equal(api.packagedNoLabel(q)[0].name, 'Phish Food - Non-Dairy');
    const before = calls;
    const again = await api.searchPackaged(q);
    assert.equal(calls, before, 'answered from the cache');
    assert.equal(again.length, 1);
    assert.equal(api.packagedNoLabel(q)[0].code, '0076840000291');
  } finally { globalThis.fetch = real; delete globalThis.localStorage; }
});

test('the search asks for names in the chosen language', async () => {
  const api = await import('../../public/portion-daily/js/core/api.js');
  const real = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (u) => { urls.push(String(u)); return { ok: true, status: 200, json: async () => ({ hits: [
    { code: '1', product_name: 'Helado de vainilla', lang: 'es', nutriments: { 'energy-kcal_100g': 200, proteins_100g: 3 } },
    { code: '2', product_name: 'Vanilla ice cream', lang: 'en', nutriments: { 'energy-kcal_100g': 210, proteins_100g: 3 } },
  ] }) }; };
  try {
    api.setFoodLanguage('es');
    const list = await api.searchPackaged('zz helado vainilla');
    assert.deepEqual(list.map((f) => f.name), ['Helado de vainilla']);
    // The verified-foods table is asked too (rules Q1–Q8); it has no language of its own, so the name filter does that part.
    const checked = urls.filter((u) => u.includes('/foods/checked'));
    assert.equal(checked.length, 1);
    assert.ok(urls.filter((u) => !u.includes('/foods/checked')).every((u) => u.includes('langs=es') && u.includes('product_name_es')));
  } finally { globalThis.fetch = real; api.setFoodLanguage('en'); }
});
