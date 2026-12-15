// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — counted foods (rule J21), the page shell whose bottom menu
// cannot drift, and the return to the meal after adding (owner, Dec 15 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { countedPortion, defaultPortionIndex } from '../../public/portion-daily/js/engine/nutrition.js';
import { packagePortions } from '../../public/portion-daily/js/core/api.js';

const read = (p) => readFileSync(new URL(`../../public/portion-daily/${p}`, import.meta.url), 'utf8');
const P = (...pairs) => pairs.map(([label, grams]) => ({ label, grams }));

test('J21: a counted portion is a thing, not a measure', () => {
  for (const yes of ['1 large egg', '1 nugget', '1 piece', '1 medium', '1 small/regular', '1 McDonald\'s Big Mac', '1 bar (40 g)', '1 can', '1 slice']) assert.equal(countedPortion(yes), true, yes);
  for (const no of ['1 cup', '1 cup, sliced', '1 tbsp', '1 fl oz', '1 oz', '100 g', '1 serving', '1 serving (9 per 24 oz package)', '2 cookies', '']) assert.equal(countedPortion(no), false, no);
});

test('J21: a food that comes in units starts on the unit, in its ordinary size', () => {
  // The survey's "1 serving" gives way to the counted portion.
  assert.equal(defaultPortionIndex(P(['1 serving', 80], ['1 nugget', 16], ['1 cup', 140])), 1);
  assert.equal(defaultPortionIndex(P(['1 serving', 238], ['1 piece', 119], ['1 piece, small pizza', 80])), 1);
  assert.equal(defaultPortionIndex(P(['1 serving', 60], ['1 miniature/bite size', 5], ['1 small', 20], ['1 medium', 30])), 3);
  assert.equal(defaultPortionIndex(P(['1 serving', 77], ['1 small', 18], ['1 medium', 28], ['1 large', 44])), 2);
  assert.equal(defaultPortionIndex(P(['1 serving', 100], ['1 miniature/bite size pancake', 10], ['1 silver dollar pancake', 20], ['1 medium pancake', 50])), 3);
  // Only odd sizes on offer: the first counted one.
  assert.equal(defaultPortionIndex(P(['1 serving', 50], ['1 miniature', 10], ['1 large', 90])), 1);
});

test('J21: any other first portion is left alone', () => {
  assert.equal(defaultPortionIndex(P(['1 large egg', 50], ['1 cup', 243])), 0);
  assert.equal(defaultPortionIndex(P(['1 cup', 158], ['1 oz', 28])), 0);
  assert.equal(defaultPortionIndex(P(['1 serving', 85], ['1 cup', 135])), 0, 'no counted portion: the serving stays');
  assert.equal(defaultPortionIndex(P(['1 serving (30 g)', 30])), 0);
  assert.equal(defaultPortionIndex([]), 0);
  assert.equal(defaultPortionIndex(null), 0);
});

test('J21: every survey food with a counted portion opens on it', () => {
  const table = JSON.parse(read('js/data/foods-generic.json'));
  const at = table.fields.indexOf('portions');
  const name = table.fields.indexOf('name');
  let moved = 0;
  for (const row of table.foods) {
    const portions = (row[at] || []).map(([label, grams]) => ({ label, grams }));
    const i = defaultPortionIndex(portions);
    assert.ok(i >= 0 && i < Math.max(1, portions.length), row[name]);
    if (i > 0) { moved += 1; assert.ok(countedPortion(portions[i].label), `${row[name]}: ${portions[i].label}`); }
  }
  assert.ok(moved > 500, `${moved} foods start on a counted portion`);
});

test('J21: a packaged food can be logged by the package when its size is known', () => {
  assert.deepEqual(packagePortions([], 45), [{ label: '1 package (45 g)', grams: 45 }]);
  assert.deepEqual(packagePortions([{ label: '1 can (330 ml)', grams: 330 }], 330, 'ml'), [{ label: '1 can (330 ml)', grams: 330 }], 'the serving is the package');
  assert.equal(packagePortions([{ label: '30 g', grams: 30 }], 400).length, 2);
  assert.equal(packagePortions([], 2500).length, 0, 'a bulk pack is not a unit');
  assert.equal(packagePortions([], null).length, 0);
  // With no serving on record the package would be the amount the app opens on: only when it could be one sitting.
  assert.equal(packagePortions([], 400, 'g', 539).length, 0, 'a 400 g jar of spread (2,156 kcal)');
  assert.equal(packagePortions([], 1000, 'ml', 64).length, 0, 'a litre of milk');
  assert.equal(packagePortions([], 400, 'g', 120).length, 1, 'a 400 g ready meal (480 kcal)');
  assert.equal(packagePortions([], 330, 'ml', 42).length, 1, 'a can');
  assert.equal(packagePortions([{ label: '15 g', grams: 15 }], 400, 'g', 539).length, 2, 'after a serving the jar is only a choice');
});

test('the bottom menu is a row of the page, not a layer over it', () => {
  const css = read('styles.css');
  const rule = (sel) => { const m = new RegExp(`(^|\\n)${sel} \\{([^}]*)\\}`).exec(css); assert.ok(m, `${sel} rule`); return m[2]; };
  assert.doesNotMatch(rule('\\.tabbar'), /position:\s*(fixed|sticky)/, 'a fixed bottom bar drifts on phones while the page scrolls');
  assert.match(rule('\\.tabbar'), /flex:\s*none/);
  assert.match(rule('body'), /overflow:\s*hidden/, 'the page itself does not scroll');
  assert.match(rule('main'), /overflow-y:\s*auto/, '<main> is the part that scrolls');
  assert.match(rule('main'), /min-height:\s*0/);
  assert.match(rule('\\.app'), /height:\s*100dvh/);
  // Nothing in the app scrolls the window any more (only the keyboard safeguard resets it).
  for (const f of ['js/ui/router.js', 'js/ui/screens/coach.js', 'js/ui/screens/welcome.js']) assert.doesNotMatch(read(f), /window\.scroll(To|Y)/, f);
  assert.match(read('js/ui/router.js'), /main\.scrollTop = y;/);
});

test('adding food from the Add screen ends on the meal it went into', () => {
  const add = read('js/ui/screens/add.js');
  assert.match(add, /function backToMeal\(ctx, date, meal\) \{\s*showMealOnReturn\(meal\);\s*ctx\.navigate\(date === ctx\.today\(\) \? '\/today' : `\/today\/\$\{date\}`, \{ replace: true \}\);/);
  assert.match(add, /const target = \(\) => \(\{ meal: ui\.meal, date, onDone: done \}\);/);
  // Every way in passes the same ending: search rows, quick add, describe, photo, scan, saved meals, coach picks.
  assert.ok((add.match(/onDone: done|onDone: \(list, m\) => done\(\{ meal: m \}\)|target\(\)/g) || []).length >= 14);
  assert.doesNotMatch(add, /openQuickAdd\(ctx, \{ meal: ui\.meal, date \}\)/);
  const today = read('js/ui/screens/today.js');
  assert.match(today, /export function showMealOnReturn\(meal\)/);
  assert.match(today, /card\.scrollIntoView\(\{ block: 'center' \}\)/);
  assert.match(read('js/ui/describe-sheet.js'), /if \(onDone\) onDone\(entries, mealName\);/);
  assert.match(read('js/ui/plan.js'), /if \(onLogged\) onLogged\(\);/);
});

test('J21: a food logged by the count is edited by the count', () => {
  const today = read('js/ui/screens/today.js');
  assert.match(today, /const perUnit = !entry\.quick && entry\.portionLabel && entry\.qty > 0/);
  assert.match(today, /if \(!entry\.quick && byUnit\) \{ e\.grams = g; e\.qty = Number\(amountText\); \}/);
});
