// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — brand-name foods: building the index and reading it back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as B from '../../public/portion-daily/js/data/brands.js';
import { rankPackaged, dedupe } from '../../public/portion-daily/js/data/packaged.js';
import { checkFood } from '../../public/portion-daily/js/engine/rules.js';
import { titleCase, tidyBrand, tidyName, tidyServing, toRecord, HEADERS } from '../../tools/portion-daily/build_branded.mjs';
import { sampleFoods, sampleIndex } from './fixtures/make_brand_fixture.mjs';

const { files, stats, left } = sampleIndex();
const reader = (map, log = []) => B.createBrandIndex({ fetchJson: async (path) => { log.push(path); return map.has(path) ? JSON.parse(map.get(path)) : null; } });
const names = (list) => list.map((f) => `${f.brand}: ${f.name}`);

test('barcodes: every length becomes the same 14 digits', () => {
  assert.equal(B.gtin14('016000275287'), '00016000275287');
  assert.equal(B.gtin14('0016000275287'), '00016000275287');
  assert.equal(B.gtin14('0 16000 27528 7'), '00016000275287');
  assert.equal(B.gtin14('16000275287'), '00016000275287');
  for (const bad of ['', '12345', '123456789012345', '0000000000', null, 'abc']) assert.equal(B.gtin14(bad), null, String(bad));
});

test('words: plurals meet their singular, filler is not indexed, a place is kept for each word', () => {
  assert.equal(B.stem('cheerios'), 'cheerio');
  assert.equal(B.stem('glass'), 'glass');
  assert.equal(B.stem('oat'), 'oat');
  assert.deepEqual(B.indexStems('berries'), ['berrie', 'berry']);
  assert.deepEqual(B.indexStems('tomatoes'), ['tomatoe', 'tomato']);
  assert.deepEqual(B.searchTokens('2 cups of Honey Nut Cheerios'), ['honey', 'nut', 'cheerio']);
  const t = B.brandTokens('Strawberries & Cream Protein Bar', "Kettle Creek's");
  assert.deepEqual([...t], [['kettle', 0], ['creek', 1], ['strawberrie', 2], ['strawberry', 2], ['cream', 3], ['protein', 4], ['bar', 5]]);
  assert.equal(B.wordCount('Strawberries & Cream Protein Bar', 'Kettle Creek'), 6);
  assert.equal(B.fileKey('m&m'), 'm_26m');
  assert.equal(B.prefixOf('2%'), '2_25');
  assert.equal(B.prefixOf('chocolate'), 'cho');
});

test('postings survive a round trip, and word order scores as typed', () => {
  const list = [[3, 2, 0], [4, 31, 7], [900, 5, 3], [409550, 12, 1]];
  const back = B.decodePostings(B.encodePostings(list));
  assert.deepEqual([...back], list.map(([id, count, pos]) => [id, pos * 32 + count]));
  assert.equal(B.phraseScore([0, 1, 2]), 4);       // three words in a row
  assert.equal(B.phraseScore([1, 0]), 0);          // typed the other way round
  assert.equal(B.phraseScore([0, 3]), 1);          // in order, something between
  assert.equal(B.phraseScore([7, 7]), 0);          // too far into the name to know
});

test('label text is tidied, numbers are not touched', () => {
  assert.equal(titleCase('HONEY NUT CHEERIOS, WHOLE GRAIN OAT CEREAL WITH REAL HONEY'), 'Honey Nut Cheerios, Whole Grain Oat Cereal with Real Honey');
  assert.equal(titleCase("REESE'S BBQ M&M'S MCCORMICK"), "Reese's BBQ M&M's McCormick");
  assert.equal(titleCase('Already Mixed case'), 'Already Mixed case');
  assert.equal(tidyBrand('', 'GENERAL MILLS SALES INC.'), 'General Mills');
  assert.equal(tidyBrand('CHOBANI', 'Chobani, LLC'), 'Chobani');
  assert.equal(tidyBrand('NOT A BRANDED ITEM', 'Wegmans Food Markets, Inc. '), 'Wegmans Food Markets');
  assert.equal(tidyName('PURPLE COW, VANILLA ICE CREAM, CHOCOLATE SWIRL, CHOCOLATE SWIRL', 'Purple Cow'), 'Vanilla Ice Cream, Chocolate Swirl');
  assert.equal(tidyName('CREAMY PEANUT BUTTER, CREAMY', 'Kettle Creek'), 'Creamy Peanut Butter');
  assert.equal(tidyName('GREEK YOGURT, VANILLA', 'Orchard Lane'), 'Greek Yogurt, Vanilla');
  for (const [raw, want] of [['8 CRACKERS', '8 crackers'], ['1 Container (150g)', '1 container'], ['6 OZA', ''], ['1 BOTTLE (12 OZA)', '1 bottle (12 fl oz)'], ['1.94 ONZ', ''], ['None', ''], ['35 g', ''], ['15 chips, about', '15 chips'], ['3/4 cup (20g) (age 1-3 years)', '3/4 cup'], ['2 Tbsp.', '2 tbsp'], ['', '']]) {
    assert.equal(tidyServing(raw), want, raw);
  }
  const r = toRecord(sampleFoods()[5]);
  assert.deepEqual(r.rec.slice(0, 15), ['099999000062', 9000062, 'Honey Nut Oat Rings Cereal', 'Northfield Oats', 393, 10.7, 5.4, 78.6, 7.1, 32.1, 0, 571, 28, '3/4 cup', 0]);
  assert.equal(r.rec[16], 'whole grain oats, sugar, honey, almonds.');
});

test('labels that cannot be right are left out, and say why', () => {
  assert.deepEqual(left, { 'older label of the same barcode': 1, 'label not believable': 1, 'not sold in the US': 1, 'serving not in g or ml': 1 });
  assert.equal(stats.count, 11);
  assert.equal(stats.indexed, 10, 'the family-size box shares the index entry of the same product');
  assert.equal(B.plausibleLabel({ kcal: 80, protein: 9.3, fat: 0, carbs: 10 }), true);
  assert.equal(B.plausibleLabel({ kcal: 0, protein: 0, fat: 0, carbs: 0 }), true);
  assert.equal(B.plausibleLabel({ kcal: 2000, protein: 13, fat: 43, carbs: 33 }), false);
  assert.equal(B.plausibleLabel({ kcal: 100, protein: 60, fat: 60, carbs: 0 }), false);
  assert.equal(B.plausibleLabel({ kcal: 20, protein: 20, fat: 20, carbs: 20 }), false);
  assert.equal(B.plausibleLabel({ kcal: 50, protein: null, fat: 1, carbs: 1 }), false);
});

test('a barcode finds its product, whatever digits the scanner adds', async () => {
  const log = [];
  const ix = reader(files, log);
  const food = await ix.lookup('0099999000017');
  assert.deepEqual(food, {
    id: 'fdc:9000017', code: '099999000017', name: 'Greek Yogurt, Vanilla', brand: 'Orchard Lane', source: 'fdc',
    per100: { kcal: 80, protein: 9.3, fat: 0, carbs: 10, fiber: 0, sugar: 8.7, satFat: 0, sodiumMg: 40 },
    portions: [{ label: '1 container', grams: 150 }], liquid: false, ingredients: 'cultured nonfat milk, cane sugar, natural flavor.', categories: 'Test Foods', image: null,
  });
  assert.deepEqual(log, ['meta.json', 'i/0.json'], 'two small files, no search');
  assert.equal((await ix.lookup('99999000086')).name, 'Oat Rings', 'the family-size box is found by its own barcode');
  assert.equal((await ix.lookup('099999000031')).liquid, true);
  assert.equal((await ix.lookup('099999000116')).portions[0].label, '1 serving', 'a label with no household serving');
  assert.equal(await ix.lookup('099999000123'), null, 'the label left out is not found');
  assert.equal(await ix.lookup('000000000001'), null);
  assert.equal(await ix.lookup('not a code'), null);
});

test('search: the closest name first, words in the order typed, size variants once', async () => {
  const ix = reader(files);
  assert.deepEqual(names(await ix.search('oat rings')), ['Northfield Oats: Oat Rings', 'Northfield Oats: Honey Nut Oat Rings Cereal', 'Northfield Oats: Honey Nut Oat Rings Treat Bars']);
  assert.deepEqual(names(await ix.search('chocolate milk')).slice(0, 2), ['Brightside: Chocolate Milk', 'Orchard Lane: Chocolate Milk, Lowfat']);
  assert.deepEqual(names(await ix.search('milk chocolate'))[0], 'Brightside: Milk Chocolate Bar');
  assert.deepEqual(names(await ix.search('orchard lane yogurt')), ['Orchard Lane: Greek Yogurt, Vanilla', 'Orchard Lane: Greek Yogurt, Plain, Nonfat']);
  assert.deepEqual(names(await ix.search("Kettle Creek's strawberry bars")), ['Kettle Creek: Strawberries & Cream Protein Bar']);
  // A half-typed last word.
  assert.deepEqual(names(await ix.search('northfield hon')), ['Northfield Oats: Honey Nut Oat Rings Cereal', 'Northfield Oats: Honey Nut Oat Rings Treat Bars']);
  // One word no product has: the others still find it.
  assert.deepEqual(names(await ix.search('creamy peanut butter organic')), ['Kettle Creek: Creamy Peanut Butter']);
  assert.deepEqual(await ix.search('zzzz'), []);
  assert.deepEqual(await ix.search('a'), []);
  // The app's own ranking and de-duplication accept the results as they are.
  const ranked = rankPackaged(dedupe(await ix.search('greek yogurt vanilla')), 'greek yogurt vanilla');
  assert.equal(ranked[0].name, 'Greek Yogurt, Vanilla');
  // The manufacturer's label goes before a volunteer's entry that covers the same words,
  // even one whose name is the query itself; a label that covers fewer words does not.
  const crowd = { id: 'off:1', code: '1', name: 'Kettle Creek protein bar', brand: '', source: 'off', per100: { kcal: 180, protein: 20, fat: 6, carbs: 20 } };
  const label = (await ix.search('kettle creek protein bar'))[0];
  assert.deepEqual(rankPackaged([crowd, label], 'kettle creek protein bar').map((f) => f.source), ['fdc', 'off']);
  assert.deepEqual(rankPackaged([crowd, label], 'kettle creek protein bar peanut').map((f) => f.source), ['fdc', 'off']);
  const partial = { ...label, name: 'Granola', id: 'fdc:2' };
  assert.deepEqual(rankPackaged([partial, crowd], 'kettle creek protein bar').map((f) => f.source), ['off', 'fdc']);
  // The same barcode from both sources (12 digits here, 13 there): the label is kept.
  assert.deepEqual(dedupe([label, { ...crowd, code: `0${label.code}` }]).map((f) => f.source), ['fdc']);
});

test('a search downloads few files, and keeps them for the next one', async () => {
  const log = [];
  const ix = reader(files, log);
  await ix.search('honey nut');
  assert.deepEqual([...log].sort(), ['i/0.json', 'meta.json', 'p/hon.json', 'p/nut.json']);
  log.length = 0;
  await ix.search('honey nut oat');
  assert.deepEqual(log, ['p/oat.json']);
});

test('no index on the server: search and barcode answer empty; a network failure is passed on, then retried', async () => {
  const none = reader(new Map());
  assert.deepEqual(await none.search('greek yogurt'), []);
  assert.equal(await none.lookup('099999000017'), null);
  let fail = true;
  const flaky = B.createBrandIndex({ fetchJson: async (path) => { if (fail) throw new Error('offline'); return files.has(path) ? JSON.parse(files.get(path)) : null; } });
  await assert.rejects(() => flaky.search('greek yogurt'), /offline/);
  fail = false;
  assert.equal((await flaky.search('greek yogurt')).length, 2);
});

test('food rules read the ingredient list of a label product', async () => {
  const ix = reader(files);
  const bar = await ix.lookup('099999000048');
  const rules = { presets: [], allergies: ['peanut'], histamine: [], notKosher: [], bannedOther: [], except: {} };
  assert.equal(checkFood(bar, rules).banned, true, 'the label says "may contain peanuts"');
  // A label product without an ingredient list cannot be cleared when an allergy rule is on.
  const yogurt = { ...(await ix.lookup('099999000017')), ingredients: '' };
  assert.equal(checkFood(yogurt, rules).unverified, true);
});

test('the committed test index is what the builder writes today', () => {
  const dir = fileURLToPath(new URL(`./fixtures/brand-assets/api/portion/brands/${B.BRANDS.VERSION}/`, import.meta.url));
  const onDisk = [];
  for (const sub of ['', 'i', 'p', 't']) {
    let list = [];
    try { list = readdirSync(join(dir, sub)); } catch { /* no big-word files in the sample */ }
    for (const f of list) if (f.endsWith('.json')) onDisk.push(sub ? `${sub}/${f}` : f);
  }
  assert.deepEqual(onDisk.sort(), [...files.keys()].sort(), 'run: node tests/portion-daily/fixtures/make_brand_fixture.mjs');
  for (const [path, body] of files) {
    if (path === 'meta.json') continue;   // holds the build date
    assert.equal(readFileSync(join(dir, path), 'utf8'), body, `${path} is stale; run: node tests/portion-daily/fixtures/make_brand_fixture.mjs`);
  }
  assert.match(HEADERS, /Access-Control-Allow-Origin: \*/);
});
