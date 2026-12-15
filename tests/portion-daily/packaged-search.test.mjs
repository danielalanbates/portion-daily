// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Packaged-food search: query cleaning and ranking (data/packaged.js), and
// Describe keeping brand names whole (engine/describe.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { words, queryWords, offQueries, coverage, rankPackaged, dedupe } from '../../public/portion-daily/js/data/packaged.js';
import { parseLocal, sureMatch } from '../../public/portion-daily/js/engine/describe.js';
import { tokenize } from '../../public/portion-daily/js/data/foods.js';

test('curly and straight apostrophes, ampersands and hyphens become plain words', () => {
  assert.deepEqual(words('Ben & Jerry’s phish food non-dairy'), ['ben', 'jerry', 'phish', 'food', 'non', 'dairy']);
  assert.deepEqual(words("Ben & Jerry's"), ['ben', 'jerry']);
  assert.deepEqual(tokenize('Jerry’s'), ['jerry']);
  assert.deepEqual(tokenize("McDonald's fries"), ['mcdonald', 'fries']);
});

test('the Open Food Facts query has no Lucene symbols, and a loose OR query for several words', () => {
  const q = offQueries('Ben & Jerry’s phish food non-dairy');
  assert.equal(q.strict, 'ben jerry phish food non dairy');
  assert.equal(q.loose, 'ben OR jerry OR phish', 'common words like food, non and dairy stay out of the OR search');
  assert.deepEqual(q.all, ['ben jerry phish food non dairy', 'phish food non dairy', 'ben', 'jerry', 'phish', 'ben OR jerry OR phish']);
  assert.ok(!/[&'’-]/.test(q.strict));
  assert.equal(offQueries('oreo').loose, null);
  assert.equal(offQueries('  '), null);
});

test('filler and amounts are dropped from the query', () => {
  assert.deepEqual(queryWords('a grande starbucks caramel macchiato'), ['starbucks', 'caramel', 'macchiato']);
  assert.deepEqual(queryWords('2 cups fairlife milk'), ['fairlife', 'milk']);
});

test('ranking puts the product that covers the typed words, brand included, first', () => {
  const foods = [
    { name: "Ben & Jerry's", brand: 'sundae non dairy caramel cafe', code: '1' },
    { name: 'Phish Food', brand: '', code: '2' },
    { name: 'Phish Food - Non-Dairy', brand: 'ben jerry s', code: '3' },
    { name: 'Phish Food Ice Cream', brand: 'ben jerry s', code: '4' },
  ];
  const ranked = rankPackaged(foods, 'Ben & Jerry’s phish food non-dairy');
  assert.equal(ranked[0].code, '3');
  assert.equal(coverage(foods[2], queryWords('Ben & Jerry’s phish food non-dairy')), 1);
});

test('on a tie, the product named for the distinctive words beats a brand-only name', () => {
  // Real Open Food Facts data, Dec 14 2026: the non-dairy pint has no label
  // numbers, so these are what is left. Phish Food must beat a product whose
  // name is just the brand.
  const foods = [
    { name: "Ben & Jerry's", brand: 'sundae non dairy caramel cafe', code: '1' },
    { name: 'Phish food', brand: 'ben jerry s', code: '2' },
    { name: 'Ben & jerry& non-dairy p b and cookies frozen dessert', brand: 'ben jerry s', code: '3' },
    { name: 'Ben et Jerry', brand: '', code: '4' },
    { name: 'Ben Jerry cookie dough', brand: 'ben jerry s', code: '5' },
  ];
  const ranked = rankPackaged(foods, 'Ben & Jerry’s phish food non-dairy');
  assert.equal(ranked[0].code, '2');
});

test('dedupe keeps the first of each barcode', () => {
  const out = dedupe([{ code: '1', name: 'a' }, { code: '1', name: 'b' }, { code: null, name: 'C', brand: 'x' }, { code: null, name: 'c', brand: 'X' }]);
  assert.equal(out.length, 2);
});

test('dedupe drops the same product listed under another barcode', () => {
  const bar = (code, kcal) => ({ code, name: 'Kirkland Signature Protein Bar, Chocolate Brownie', brand: 'kirkland signature', per100: { kcal } });
  assert.equal(dedupe([bar('1', 317), bar('2', 317), bar('3', 350)]).length, 2);
});

test('Describe keeps a brand with an ampersand as one item', () => {
  assert.deepEqual(parseLocal('Ben & Jerry’s phish food non-dairy').map((i) => i.food), ["ben & jerry's phish food non-dairy"]);
  assert.deepEqual(parseLocal("m&m's and a coke").map((i) => i.food), ["m & m's", 'coke']);
  assert.deepEqual(parseLocal('eggs & toast').map((i) => i.food), ['eggs', 'toast']);
});

test('a sure match needs every word of the item', () => {
  assert.equal(sureMatch("ben & jerry's phish food non-dairy", { name: 'Shake, fast food, vanilla' }), false);
  assert.equal(sureMatch("ben & jerry's phish food non-dairy", { name: 'Phish Food - Non-Dairy', brand: 'ben jerry s' }), true);
  assert.equal(sureMatch('eggs', { name: 'Egg, whole, cooked, scrambled' }), true);
  assert.equal(sureMatch('toast', { name: 'Bread, whole-wheat, toasted' }), true);
});

test('a one-letter word matches only a whole word in common foods ("m&m\'s" is not mango)', async () => {
  const { tokenize, scoreName, queryTokens } = await import('../../public/portion-daily/js/data/foods.js');
  const q = queryTokens("m&m's");
  assert.equal(scoreName(tokenize('Mango'), q), 0);
  assert.ok(scoreName(tokenize('Candies, M&M Mars Pretzel Chocolate Candies'), q) > 0);
});

// ---- searchPackaged survives Open Food Facts server errors (Dec 14 2026) ----

function hit(code, name, kcal) {
  return { code, product_name: name, lang: 'en', brands: ['xx:ben-jerry-s'], nutriments: { 'energy-kcal_100g': kcal, proteins_100g: 3 } };
}

async function withFetch(handler, fn) {
  const real = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => { calls.push(String(url)); return handler(String(url)); };
  try { return await fn(calls); } finally { globalThis.fetch = real; }
}

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('a server error on the full field list is retried with the bare minimum', async () => {
  const { searchPackaged } = await import('../../public/portion-daily/js/core/api.js');
  await withFetch((url) => {
    if (url.includes('ingredients_text')) return reply(500, null);
    if (url.includes('search.openfoodfacts.org')) return reply(200, { hits: [hit('76840790937', 'Phish Food', 273)] });
    return reply(404, null);
  }, async (calls) => {
    const list = await searchPackaged('zz phish food retry test');
    assert.equal(list[0].name, 'Phish Food');
    assert.ok(calls.some((u) => !u.includes('ingredients_text')), 'asked again with fewer fields');
    assert.ok(calls.every((u) => !u.includes('product_quantity_unit')), 'text search never asks for product_quantity_unit');
  });
});

test('when every source fails the search says unavailable, not "no matches"', async () => {
  const { searchPackaged } = await import('../../public/portion-daily/js/core/api.js');
  await withFetch(() => reply(500, null), async () => {
    await assert.rejects(searchPackaged('zz nothing answers test'), (e) => e.message === 'unavailable');
  });
});

test('one failing request does not hide the other one\'s results', async () => {
  const { searchPackaged } = await import('../../public/portion-daily/js/core/api.js');
  await withFetch((url) => (url.includes('%20OR%20') ? reply(500, null) : reply(200, { hits: [hit('8711327373013', 'Phish food', 273)] })), async () => {
    const list = await searchPackaged('zz phish food half test');
    assert.equal(list.length, 1);
  });
});

test('a serving size in ml marks the product as a drink even without the unit field', async () => {
  const { searchPackaged } = await import('../../public/portion-daily/js/core/api.js');
  await withFetch(() => reply(200, { hits: [{ ...hit('5000112637922', 'Cola', 42), serving_size: '330 ml', serving_quantity: 330 }] }), async () => {
    const list = await searchPackaged('zz cola ml test');
    assert.equal(list[0].liquid, true);
  });
});

test('a browser network error on the full field list (no CORS header on a 500) is retried too', async () => {
  const { searchPackaged } = await import('../../public/portion-daily/js/core/api.js');
  await withFetch((url) => {
    if (url.includes('ingredients_text')) throw new TypeError('Failed to fetch');
    return reply(200, { hits: [hit('8711327373013', 'Phish food', 273)] });
  }, async () => {
    const list = await searchPackaged('zz phish food cors test');
    assert.equal(list[0].name, 'Phish food');
  });
});

test('short queries stay short', () => {
  assert.deepEqual(offQueries('oreo').all, ['oreo']);
  assert.deepEqual(offQueries('fairlife milk').all, ['fairlife milk', 'fairlife', 'milk', 'fairlife OR milk']);
  assert.deepEqual(offQueries('clif bar chocolate chip').all.length <= 6, true);
});

test('a product with no label numbers is offered for Add from label, not dropped silently', async () => {
  const { searchPackaged, packagedNoLabel } = await import('../../public/portion-daily/js/core/api.js');
  await withFetch(() => reply(200, { hits: [
    { code: '0076840000291', product_name: 'Phish Food - Non-Dairy', lang: 'en', brands: ['xx:ben-jerry-s'] },
    hit('8711327373013', 'Phish food', 273),
  ] }), async () => {
    const q = 'zz Ben & Jerry’s phish food non-dairy';
    const list = await searchPackaged(q);
    assert.equal(list.length, 1);
    const bare = packagedNoLabel(q);
    assert.equal(bare[0].name, 'Phish Food - Non-Dairy');
    assert.equal(bare[0].code, '0076840000291');
  });
});

test('brand tags read as names', async () => {
  const { brandName } = await import('../../public/portion-daily/js/core/api.js');
  assert.equal(brandName(['xx:ben-jerry-s']), "Ben Jerry's");
  assert.equal(brandName(['xx:Ben & Jerry’s']), 'Ben & Jerry’s');
  assert.equal(brandName('Kirkland Signature,Costco'), 'Kirkland Signature');
});

test('a packaged serving label shows its weight once', async () => {
  const { amountToGrams } = await import('../../public/portion-daily/js/engine/describe.js');
  const f = (label, grams) => ({ portions: [{ label, grams }] });
  assert.equal(amountToGrams(f('1 BAR (68 g)', 68), 1, null).label, '1 bar (68 g)');
  assert.equal(amountToGrams(f('1 serving (141 g)', 141), 1, null).label, '1 serving (141 g)');
  assert.equal(amountToGrams(f('1 cup (1 cup)', 240), 1, null).label, '1 cup (240 g)');
});

test('short brands joined by & stay one word (A&W, M&M’s)', () => {
  assert.deepEqual(words('a&w root beer'), ['a&w', 'root', 'beer']);
  assert.deepEqual(words('M&M’s peanut'), ['m&m', 'peanut']);
  assert.equal(offQueries('A&W root beer').strict, 'a&w root beer');
  // Longer words around "&" still split: "Ben & Jerry's", "mac & cheese".
  assert.deepEqual(words('Ben & Jerry’s'), ['ben', 'jerry']);
  assert.deepEqual(words('mac & cheese'), ['mac', 'cheese']);
});

test('a label portion that starts with an amount is not called a serving', async () => {
  const { amountToGrams } = await import('../../public/portion-daily/js/engine/describe.js');
  const food = { name: 'Phish Food - Non-Dairy', per100: { kcal: 241 }, portions: [{ label: '2/3 cup', grams: 137 }] };
  const r = amountToGrams(food, 1, null);
  assert.equal(amountToGrams(food, 2, null).label, '2 × 2/3 cup (274 g)');
  assert.ok(r && !/serving/.test(r.label), r && r.label);
  assert.match(r.label, /^2\/3 cup \(137 g\)$/);
});
