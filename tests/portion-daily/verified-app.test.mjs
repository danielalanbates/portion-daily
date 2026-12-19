// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the verified mark in the app: saved foods, search order, and the screens that draw it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultState, normalize } from '../../public/portion-daily/js/core/schema.js';
import { checkmark } from '../../public/portion-daily/js/engine/verify.js';
import { dedupe, rankPackaged } from '../../public/portion-daily/js/data/packaged.js';

const src = (path) => readFileSync(new URL(`../../public/portion-daily/${path}`, import.meta.url), 'utf8');
const per100 = { kcal: 357, protein: 10.7, fat: 7.1, carbs: 71.4 };
const saved = (foods, favorites = []) => { const s = defaultState(); s.foods.custom = foods; s.foods.favorites = favorites; return normalize(JSON.parse(JSON.stringify(s))).foods; };

test('a starred USDA label food keeps its id through a reload, and a damaged one is repaired', () => {
  const label = { id: 'fdc:9000079', name: 'Oat Rings', brand: 'Northfield Oats', source: 'fdc', per100, portions: [{ label: '1 cup (28 g)', grams: 28 }] };
  let foods = saved([label], ['fdc:9000079']);
  assert.deepEqual(foods.custom.map((f) => [f.id, f.source]), [['fdc:9000079', 'fdc']]);
  assert.ok(foods.favorites.includes(foods.custom[0].id), 'still a favorite');
  // What versions before 2.5.0 wrote.
  foods = saved([{ ...label, id: 'custom:fdc:9000079' }], ['fdc:9000079']);
  assert.deepEqual(foods.custom.map((f) => [f.id, f.source]), [['fdc:9000079', 'fdc']]);
  assert.equal(checkmark(foods.custom[0]).kind, 'label');
});

test('Q1: a saved food keeps a verified source only when its id bears it out', () => {
  const foods = saved([
    { id: 'custom:abc', name: 'My granola', source: 'usda', per100 },
    { id: 'off:16000275270', name: 'Bar', source: 'fdc', per100 },
    { id: 'off:16000275270', name: 'Bar 2', source: 'checked', per100 },                                             // no record of the check
    { id: 'custom:xyz', name: 'Bar 3', source: 'checked', check: { method: 'label-photo', on: '2026-12-15' }, per100 },  // not a barcode id
    { id: 'off:3017620422003', name: 'Spread', source: 'checked', check: { method: 'label-photo', on: '2026-12-15', extra: 'x' }, per100 },
    { id: 'usda:171705', name: 'Avocado', source: 'usda', per100 },
    { id: 'rest:ihop-big-steak-omelette', name: 'Big Steak Omelette', source: 'checked', check: { method: 'manufacturer-site', on: '2026-12-19' }, per100 },
    { id: 'rest:fake-dish', name: 'Fake Dish', source: 'checked', per100 },  // no record of the check
  ]).custom;
  assert.deepEqual(foods.map((f) => [f.name, f.source, checkmark(f).verified]), [
    ['My granola', 'custom', false], ['Bar', 'custom', false], ['Bar 2', 'custom', false], ['Bar 3', 'custom', false], ['Spread', 'checked', true], ['Avocado', 'usda', true],
    ['Big Steak Omelette', 'checked', true], ['Fake Dish', 'custom', false],
  ]);
  assert.deepEqual(foods[4].check, { method: 'label-photo', on: '2026-12-15' });
});

test('a food offered to everyone remembers where that stands', () => {
  const foods = saved([
    { id: 'off:16000275270', name: 'Bar', source: 'custom', per100, shared: { state: 'pending', reason: '', on: '2026-12-15' } },
    { id: 'custom:b', name: 'Bar 2', source: 'custom', per100, shared: { state: 'published', reason: 'x' } },
  ]).custom;
  assert.deepEqual(foods[0].shared, { state: 'pending', reason: '', on: '2026-12-15' });
  assert.equal(foods[1].shared, undefined);
  assert.equal(checkmark(foods[0]).verified, false, 'waiting is not verified');
});

test('in search, a verified food replaces the same barcode from Open Food Facts and ranks with the labels', () => {
  const off = { id: 'off:0016000275270', code: '0016000275270', name: 'Oat honey bar', brand: 'Northfield', source: 'off', per100: { ...per100, kcal: 300 } };
  const checked = { id: 'off:16000275270', code: '16000275270', name: 'Oat & Honey Bar', brand: 'Northfield', source: 'checked', check: { method: 'label-photo', on: '2026-12-15' }, per100 };
  const other = { id: 'off:3017620422003', code: '3017620422003', name: 'Oat honey bar minis', brand: 'Other', source: 'off', per100 };
  const list = rankPackaged(dedupe([checked, off, other]), 'oat honey bar');
  assert.deepEqual(list.map((f) => f.source), ['checked', 'off']);
  assert.equal(list[0].per100.kcal, 357);
  const api = src('js/core/api.js');
  assert.match(api, /\[\.\.\.\(await soon\(fromLabels, 1500, \[\]\)\), \.\.\.\(await soon\(fromChecked, 1200, \[\]\)\), \.\.\.fromRestaurants, \.\.\.answers/);
  // A barcode: the USDA label, then a reviewed food, then Open Food Facts.
  const look = api.slice(api.indexOf('export async function lookupBarcode'));
  assert.ok(look.indexOf('lookupChecked(c)') > 0 && look.indexOf('lookupChecked(c)') < look.indexOf('`/barcode/${c}`'));
});

test('what leaves the device when a food is offered: the product, never the person or the diary', () => {
  const api = src('js/core/api.js');
  const fn = api.slice(api.indexOf('export function submitFood'), api.indexOf('/** What became of the foods this device offered'));
  assert.match(fn, /body = \{ device: deviceId, food: \{ name: food\.name, brand: food\.brand, code: [^}]+per100: food\.per100, portions: food\.portions, liquid: !!food\.liquid, ingredients: food\.ingredients \|\| '' \} \}/);
  assert.doesNotMatch(fn, /state|profile|days|entries|weight|email/);
  const ui = src('js/ui/verified.js');
  assert.match(ui, /Nothing about you or your diary\./);
  assert.match(ui, /It is read once to check the numbers and is not kept\./);
});

test('every place a food is listed draws the mark from the one rule', () => {
  const ui = src('js/ui/verified.js');
  assert.match(ui, /import \{ checkmark, gtin, PROBLEM_TEXT \} from '\.\.\/engine\/verify\.js'/);
  assert.doesNotMatch(ui, /source === '(usda|fdc)'\s*\?/, 'no second copy of the rule');
  assert.match(src('js/ui/screens/add.js'), /nameWithMark\(food\),/);
  assert.match(src('js/ui/screens/today.js'), /nameWithMark\(e\)/);
  const sheet = src('js/ui/food-sheet.js');
  assert.equal(sheet.split('verifiedNote(ctx, food,').length - 1, 2, 'the numbers sheet and the plain sheet');
  assert.doesNotMatch(sheet, /sourceNote/);
  // Only an unverified packaged food with a real barcode can be offered.
  assert.match(ui, /\['custom', 'off'\]\.includes\(food\.source\) && !!barcodeOf\(food\)/);
  // Editing a food makes it the person's own again, so the mark goes.
  assert.match(sheet, /name: name\.slice\(0, 120\), brand: v\.brand\.trim\(\)\.slice\(0, 60\), source: 'custom',/);
  const css = src('styles.css');
  assert.match(css, /\.verified \{[^}]*background: var\(--accent\); color: var\(--accent-ink\)/);
});

test('a verified hit does not hide that Open Food Facts never answered: the app\'s own server is still asked', async () => {
  const api = await import('../../public/portion-daily/js/core/api.js');
  const real = globalThis.fetch;
  const asked = [];
  const reply = (body) => ({ ok: true, status: 200, json: async () => body });
  globalThis.fetch = async (u) => {
    const url = String(u);
    asked.push(url);
    if (url.includes('openfoodfacts.org')) throw new TypeError('Failed to fetch');
    if (url.includes('/foods/checked')) return reply({ results: [{ id: 'off:3017620422003', code: '3017620422003', name: 'Qq Hazel Spread', brand: 'Testco', source: 'checked', check: { method: 'label-photo', on: '2026-12-15' }, per100 }] });
    if (url.includes('/search')) return reply({ lang: 'en', results: [{ id: 'off:0016000275270', code: '0016000275270', name: 'Qq Spread Bar', brand: 'Testco', source: 'off', per100 }, { id: 'off:3017620422003', code: '3017620422003', name: 'Qq hazel spread 400g', brand: 'Testco', source: 'off', per100: { ...per100, kcal: 500 } }] });
    return reply({});
  };
  try {
    const list = await api.searchPackaged('qq spread');
    assert.deepEqual(list.map((f) => [f.name, f.source]), [['Qq Hazel Spread', 'checked'], ['Qq Spread Bar', 'off']]);
    assert.deepEqual(list[0].check, { method: 'label-photo', on: '2026-12-15' });
    assert.ok(asked.some((u) => u.includes('/api/portion/search?q=')));
    // The verified food for a barcode is used before Open Food Facts is asked at all.
    asked.length = 0;
    globalThis.fetch = async (u) => { asked.push(String(u)); return String(u).includes('/foods/checked/') ? reply({ food: { id: 'off:3017620422003', code: '3017620422003', name: 'Qq Hazel Spread', source: 'checked', check: { method: 'usda-label', on: '2026-12-15' }, per100 } }) : reply({}); };
    const one = await api.lookupBarcode('3017620422003');
    assert.deepEqual([one.source, one.check.method], ['checked', 'usda-label']);
    assert.ok(!asked.some((u) => u.includes('openfoodfacts.org') || u.includes('/barcode/')), asked.join(' '));
    // A server that says something is verified without saying how is not believed.
    globalThis.fetch = async () => reply({ results: [{ id: 'off:1', code: '1', name: 'Qq thing spread', source: 'usda', per100 }], food: { id: 'off:1', name: 'x', source: 'off', per100 } });
    assert.deepEqual(await api.searchChecked('qq spread'), []);
    assert.equal(await api.lookupChecked('3017620422003'), null);
  } finally { globalThis.fetch = real; }
});
