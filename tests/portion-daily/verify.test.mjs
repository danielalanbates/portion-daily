// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — verified food data (SCIENCE.md rules Q1–Q8).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as V from '../../public/portion-daily/js/engine/verify.js';
import { plausibleLabel } from '../../public/portion-daily/js/data/brands.js';

const oats = { kcal: 379, protein: 13.2, fat: 6.5, carbs: 67.7, fiber: 10.1, sugar: 1, satFat: 1.1, sodiumMg: 6 };

test('Q1 Q2: USDA data carries the mark without examination; nothing else does by itself', () => {
  assert.deepEqual([V.checkmark({ source: 'usda' }).verified, V.checkmark({ source: 'usda' }).kind], [true, 'usda']);
  assert.deepEqual([V.checkmark({ source: 'fdc' }).verified, V.checkmark({ source: 'fdc' }).kind], [true, 'label']);
  for (const source of ['off', 'custom', 'recipe', 'estimate', '', undefined, 'USDA', 'verified']) {
    const c = V.checkmark({ source });
    assert.equal(c.verified, false, String(source));
    assert.equal(c.kind, null);
    assert.ok(c.text.length > 20);
  }
  assert.match(V.checkmark({ source: 'off' }).text, /^Not verified yet: entered by volunteers at Open Food Facts/);
  // A quick add is never verified, whatever it says about itself.
  assert.equal(V.checkmark({ source: 'usda', quick: true }).verified, false);
  assert.equal(V.checkmark(null).verified, false);
});

test('Q6: a reviewed food says what it was checked against, and when', () => {
  const c = V.checkmark({ source: 'checked', check: { method: 'label-photo', on: '2026-12-15' } });
  assert.equal(c.verified, true);
  assert.equal(c.kind, 'reviewed');
  assert.match(c.text, /^Verified: checked against a photo of the nutrition label on 2026-12-15\./);
  assert.match(V.checkmark({ source: 'checked', check: { method: 'usda-label' } }).text, /the manufacturer's label filed with USDA\./);
  assert.match(V.checkmark({ source: 'checked', check: { method: 'made-up', on: 'soon' } }).text, /^Verified: checked against its label\./);
});

test('barcodes: only a whole barcode with a right check digit passes', () => {
  assert.equal(V.gtin('0 16000 27527 0'), '00016000275270');     // UPC-A (a cereal box)
  assert.equal(V.gtin('3017620422003'), '03017620422003');       // EAN-13
  assert.equal(V.gtin('96385074'), '00000096385074');            // EAN-8
  assert.equal(V.gtin('016000275279'), null, 'one digit off');
  assert.equal(V.gtin('016000257270'), null, 'two digits swapped');
  assert.equal(V.gtin('01600027520'), null, 'a digit dropped');
  assert.equal(V.gtin('16000275270'), '00016000275270', 'leading zeros do not matter');
  assert.equal(V.gtin('1234567'), null, 'too short to be a barcode');
  assert.equal(V.gtin('000000000000'), null);
  assert.equal(V.gtin(''), null);
  assert.equal(V.gtin(null), null);
});

test('Q3: real foods pass the arithmetic', () => {
  const ok = [
    oats,
    { kcal: 884, protein: 0, fat: 100, carbs: 0 },                       // olive oil
    { kcal: 0, protein: 0, fat: 0, carbs: 0 },                           // water, diet soda
    { kcal: 387, protein: 0, fat: 0, carbs: 100, sugar: 100 },           // sugar
    { kcal: 165, protein: 31, fat: 3.6, carbs: 0 },                      // chicken breast
    { kcal: 486, protein: 16.5, fat: 30.7, carbs: 42.1, fiber: 34.4 },   // chia seeds, U.S. label (fiber inside carbs)
    { kcal: 444, protein: 16.5, fat: 30.7, carbs: 7.7, fiber: 34.4 },    // chia seeds, European label (fiber outside)
    { kcal: 43, protein: 0.5, fat: 0, carbs: 3.6, alcohol: 3.9 },        // beer
    { kcal: 0, protein: 0, fat: 0, carbs: 0, sodiumMg: 38758 },          // table salt
  ];
  for (const p of ok) assert.deepEqual(V.checkNumbers(p), { impossible: [], doubtful: [] }, JSON.stringify(p));
});

test('Q3: impossible numbers are named', () => {
  const bad = [
    [{ kcal: 100, protein: 5, fat: 2 }, 'missing'],
    [{ kcal: 100, protein: 5, fat: 2, carbs: 'x' }, 'missing'],
    [{ kcal: 100, protein: -1, fat: 2, carbs: 10 }, 'negative'],
    [{ kcal: 1200, protein: 0, fat: 100, carbs: 0 }, 'energy-max'],
    [{ kcal: 400, protein: 0, fat: 0, carbs: 120 }, 'macro-max'],
    [{ kcal: 600, protein: 40, fat: 40, carbs: 40 }, 'sum-max'],
    [{ kcal: 200, protein: 2, fat: 1, carbs: 40, sugar: 60 }, 'sugar-over-carbs'],
    [{ kcal: 200, protein: 2, fat: 5, carbs: 30, satFat: 12 }, 'satfat-over-fat'],
    [{ kcal: 300, protein: 2, fat: 1, carbs: 50, fiber: 70 }, 'fiber-max'],
    [{ kcal: 0, protein: 0, fat: 0, carbs: 0, sodiumMg: 60000 }, 'sodium-max'],
  ];
  for (const [p, code] of bad) {
    assert.ok(V.checkNumbers(p).impossible.includes(code), `${code}: ${JSON.stringify(p)}`);
    assert.ok(V.PROBLEM_TEXT[code].length > 20, code);
  }
  assert.deepEqual(V.checkNumbers(oats, { servingG: 0 }).impossible, ['serving']);
  assert.deepEqual(V.checkNumbers(oats, { servingG: 5000 }).impossible, ['serving']);
  assert.deepEqual(V.checkNumbers(null).impossible, ['missing']);
});

test('Q3: energy that does not match the macronutrients is doubtful, not refused', () => {
  // A typing slip: 40 kcal for a food whose macros give about 380.
  assert.deepEqual(V.checkNumbers({ kcal: 40, protein: 13, fat: 6.5, carbs: 68 }), { impossible: [], doubtful: ['energy-low'] });
  assert.deepEqual(V.checkNumbers({ kcal: 700, protein: 13, fat: 6.5, carbs: 68 }), { impossible: [], doubtful: ['energy-high'] });
  // A sugar-free sweet: the carbs are polyols at about 2.4 kcal per gram. Right, but a reviewer must see the label.
  assert.deepEqual(V.checkNumbers({ kcal: 235, protein: 0, fat: 0, carbs: 97 }).doubtful, ['energy-low']);
  // A small serving magnifies label rounding: "0 g fat, 5 kcal" per 5 g is fine.
  assert.deepEqual(V.checkNumbers({ kcal: 100, protein: 0, fat: 0, carbs: 0 }, { servingG: 5 }).doubtful, []);
  assert.deepEqual(V.checkNumbers({ kcal: 100, protein: 0, fat: 0, carbs: 0 }).doubtful, ['energy-high']);
  const r = V.energyRange(oats);
  assert.ok(r.min < 379 && 379 < r.max * 1.2, JSON.stringify(r));
});

test('Q3: the checks are no looser than the label filter the USDA index was built with', () => {
  // Anything plausibleLabel refuses must not come out clean here.
  const cases = [{ kcal: 2000, protein: 13, fat: 43, carbs: 33 }, { kcal: 100, protein: 60, fat: 60, carbs: 0 }, { kcal: 20, protein: 20, fat: 20, carbs: 20 }];
  for (const p of cases) {
    assert.equal(plausibleLabel(p), false);
    const n = V.checkNumbers(p);
    assert.ok(n.impossible.length + n.doubtful.length > 0, JSON.stringify(p));
  }
});

test('Q4: two copies of one label agree; a different label does not', () => {
  assert.equal(V.sameLabel(oats, { ...oats }).agree, true);
  assert.equal(V.sameLabel(oats, { kcal: 380, protein: 13, fat: 6.6, carbs: 68 }).agree, true, 'rounding');
  const off = V.sameLabel(oats, { kcal: 379, protein: 13.2, fat: 12, carbs: 67.7 });
  assert.equal(off.agree, false);
  assert.deepEqual(off.diffs, [{ key: 'fat', a: 6.5, b: 12 }]);
  assert.equal(V.sameLabel(oats, { kcal: 450, protein: 13.2, fat: 6.5, carbs: 67.7 }).agree, false);
  // A core value missing on one side is never agreement.
  assert.equal(V.sameLabel(oats, { kcal: 379, protein: 13.2, fat: 6.5 }).agree, false);
  assert.equal(V.sameLabel(oats, null).agree, false);
  // Extras are compared only when both sides give them.
  assert.equal(V.sameLabel({ ...oats, sugar: 1 }, { ...oats, sugar: 25 }).agree, false);
  assert.equal(V.sameLabel({ kcal: 379, protein: 13.2, fat: 6.5, carbs: 67.7 }, oats).compared, 4);
  // A 15 g serving: "1 g protein" on the label is 6.7 g per 100 g, "0.5 g" would be 3.3.
  const small = { kcal: 533, protein: 6.7, fat: 33.3, carbs: 53.3 };
  assert.equal(V.sameLabel(small, { kcal: 520, protein: 8, fat: 32, carbs: 55 }, { servingG: 15 }).agree, true);
  assert.equal(V.sameLabel(small, { kcal: 520, protein: 8, fat: 32, carbs: 55 }).agree, false);
});

test('Q3 Q8: a shared food must be a packaged product with a real barcode and usable numbers', () => {
  const good = V.cleanSubmission({ name: '  Oat   Rings ', brand: 'Northfield', code: '016000275270', per100: { kcal: '379', protein: 13.24, fat: 6.5, carbs: 67.7, fiber: '' }, portions: [{ label: '1 cup', grams: 28 }, { label: '', grams: 5 }, { label: 'x', grams: 9999 }], liquid: 0, ingredients: 'Whole grain oats.' });
  assert.equal(good.ok, true);
  assert.deepEqual(good.food, { id: 'off:16000275270', code: '16000275270', name: 'Oat Rings', brand: 'Northfield', source: 'custom', per100: { kcal: 379, protein: 13.2, fat: 6.5, carbs: 67.7 }, portions: [{ label: '1 cup', grams: 28 }], liquid: false, ingredients: 'Whole grain oats.', categories: '' });
  assert.deepEqual(V.cleanSubmission({ name: 'Granola', code: '123', per100: oats }).problems, ['barcode']);
  assert.deepEqual(V.cleanSubmission({ name: 'Granola', per100: oats }).problems, ['barcode'], 'no barcode: a home-made food stays private');
  for (const name of ['x', '12345', 'visit https://example.com', 'call 555-123-4567', '<b>bar</b>', 'mail me@example.com']) {
    assert.ok(V.cleanSubmission({ name, code: '016000275270', per100: oats }).problems.includes('name'), name);
  }
  assert.ok(V.cleanSubmission({ name: 'Bar', code: '016000275270', per100: { kcal: 5000, protein: 1, fat: 1, carbs: 1 } }).problems.includes('energy-max'));
  assert.deepEqual(V.cleanSubmission(null).problems.sort(), ['barcode', 'missing', 'name']);
  // Doubtful numbers are passed on for the decision, not refused here.
  const sweet = V.cleanSubmission({ name: 'Sugar-free mints', code: '3017620422003', per100: { kcal: 235, protein: 0, fat: 0, carbs: 97 } });
  assert.equal(sweet.ok, true);
  assert.deepEqual(sweet.doubtful, ['energy-low']);
});

test('Q4: a label reading becomes per-100 g values, or nothing', () => {
  assert.deepEqual(V.labelReading({ basis: 'serving', servingGrams: 28, kcal: 110, protein: 4, fat: 2, carbs: 20, fiber: 3, sugar: 1, sodiumMg: 140 }),
    { per100: { kcal: 393, protein: 14.3, fat: 7.1, carbs: 71.4, fiber: 10.7, sugar: 3.6, sodiumMg: 500 }, servingG: 28 });
  assert.deepEqual(V.labelReading({ basis: '100g', kcal: 379, protein: 13.2, fat: 6.5, carbs: 67.7 }), { per100: { kcal: 379, protein: 13.2, fat: 6.5, carbs: 67.7 }, servingG: null });
  assert.deepEqual(V.labelReading({ basis: 'serving', servingMl: 355, kcal: 140, protein: 0, fat: 0, carbs: 39 }).per100, { kcal: 39, protein: 0, fat: 0, carbs: 11 });
  for (const bad of [null, {}, { basis: 'serving', kcal: 110, protein: 4, fat: 2, carbs: 20 }, { basis: '100g', kcal: 379, protein: 13.2, fat: 6.5 }, { basis: '100g', kcal: -5, protein: 1, fat: 1, carbs: 1 }, { basis: '100g', kcal: 5000, protein: 1, fat: 1, carbs: 1 }, { basis: 'cup', kcal: 1, protein: 1, fat: 1, carbs: 1 }]) {
    assert.equal(V.labelReading(bad), null, JSON.stringify(bad));
  }
});

test('Q5: the decision', () => {
  const agree = (source) => ({ source, agree: true, diffs: [] });
  const differ = (source) => ({ source, agree: false, diffs: [{ key: 'fat', a: 1, b: 9 }] });
  // Impossible numbers are refused whatever the evidence.
  assert.equal(V.verdict({ problems: ['sum-max'], evidence: [agree('usda-label')] }).state, 'rejected');
  assert.match(V.verdict({ problems: ['sum-max'] }).reason, /add up to more than the food weighs/);
  assert.match(V.verdict({ problems: ['barcode'] }).reason, /not a complete barcode/);
  // The manufacturer's label filed with USDA settles it either way.
  assert.deepEqual(V.verdict({ evidence: [agree('usda-label')] }), { state: 'approved', method: 'usda-label', reason: '' });
  assert.equal(V.verdict({ evidence: [differ('usda-label'), agree('label-photo')] }).state, 'rejected');
  // A label photo that agrees approves clean numbers, even when Open Food Facts says otherwise.
  assert.deepEqual(V.verdict({ evidence: [agree('label-photo'), differ('off')] }), { state: 'approved', method: 'label-photo', reason: '' });
  // ...but not doubtful numbers, and not a photo that disagrees.
  assert.equal(V.verdict({ doubtful: ['energy-low'], evidence: [agree('label-photo')] }).state, 'pending');
  assert.equal(V.verdict({ evidence: [differ('label-photo')] }).state, 'pending');
  assert.match(V.verdict({ evidence: [differ('label-photo')] }).reason, /did not match/);
  // Another volunteer's typing never approves by itself; nor does no evidence at all.
  assert.equal(V.verdict({ evidence: [agree('off')] }).state, 'pending');
  assert.equal(V.verdict({}).state, 'pending');
  assert.equal(V.verdict().state, 'pending');
});

test('Q6: a reviewer must say what the numbers were checked against', () => {
  const base = { decision: 'approve', method: 'off-label-photo', note: 'Read the nutrition photo on the product page; all rows match.', by: 'claude', per100: oats };
  assert.deepEqual(V.reviewProblems(base), []);
  assert.ok(V.reviewProblems({ ...base, method: 'looks right' }).length === 1);
  assert.ok(V.reviewProblems({ ...base, note: 'ok' }).length === 1);
  assert.ok(V.reviewProblems({ ...base, by: '' }).length === 1);
  assert.ok(V.reviewProblems({ ...base, per100: { kcal: 5000, protein: 1, fat: 1, carbs: 1 } }).length === 1);
  assert.deepEqual(V.reviewProblems({ decision: 'reject', note: 'The label shows 12 g fat, not 2 g.', by: 'muse' }), []);
  assert.ok(V.reviewProblems({ decision: 'reject', note: 'no', by: 'muse' }).length === 1);
  assert.ok(V.reviewProblems({ decision: 'maybe', by: 'x' }).length >= 1);
  assert.ok(V.reviewProblems().length >= 2);
  assert.deepEqual(Object.keys(V.REVIEW_METHODS), ['usda-label', 'label-photo', 'off-label-photo', 'manufacturer-site']);
});

test('words a verified food is found by', () => {
  assert.deepEqual(V.foodWords({ brand: 'Ben & Jerry’s', name: 'Phish Food Non-Dairy' }), ['ben', 'jerry', 'phish', 'food', 'non', 'dairy']);
  assert.deepEqual(V.foodWords({ name: 'Crème fraîche 30%' }), ['creme', 'fraiche', '30']);
  assert.deepEqual(V.foodWords(null), []);
});

test('the engine file stays pure', () => {
  const src = readFileSync(new URL('../../public/portion-daily/js/engine/verify.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /\bimport\b[^\n]*from/, 'no imports: shared by the app, the Worker and the review tool');
  assert.doesNotMatch(src, /\b(document|window|localStorage|fetch|Date\.now)\b/);
});

test('every Q rule the code cites is written down in SCIENCE.md, with the numbers the code uses', () => {
  const doc = readFileSync(new URL('../../docs/portion-daily/SCIENCE.md', import.meta.url), 'utf8');
  for (const id of ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8']) assert.ok(doc.includes(`\n| ${id} | `), id);
  const src = readFileSync(new URL('../../public/portion-daily/js/engine/verify.js', import.meta.url), 'utf8');
  for (const id of new Set([...src.matchAll(/@science ([Q\d ]+)/g)].flatMap((m) => m[1].trim().split(/\s+/)))) assert.ok(doc.includes(`\n| ${id} | `), id);
  const q3 = doc.slice(doc.indexOf('\n| Q3 | '), doc.indexOf('\n| Q4 | '));
  for (const n of ['902 kcal', '105 g', '39,500 mg', '80%', '120%', '13.5 kcal', '1–2,000 g']) assert.ok(q3.includes(n), n);
  const q4 = doc.slice(doc.indexOf('\n| Q4 | '), doc.indexOf('\n| Q5 | '));
  for (const n of ['5% (at least 5 kcal)', '6% (at least 0.6 g)', '10% (at least 15 mg)']) assert.ok(q4.includes(n), n);
});
