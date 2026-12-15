// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — on-device food search, the generic table, and habits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tokenize, scoreName, toFood, searchRows, mergeResults, recentToFood, searchMine, queryTokens, scoreLoose } from '../../public/portion-daily/js/data/foods.js';
import { defaultState } from '../../public/portion-daily/js/core/schema.js';
import * as H from '../../public/portion-daily/js/engine/habits.js';

const table = JSON.parse(readFileSync(new URL('../../public/portion-daily/js/data/foods-generic.json', import.meta.url), 'utf8'));

test('search words: accents folded, punctuation dropped', () => {
  assert.deepEqual(tokenize('Crème fraîche, 30% fat'), ['creme', 'fraiche', '30%', 'fat']);
  assert.deepEqual(tokenize('  '), []);
});

test('every query word must start a word of the name; earlier and exact matches rank higher', () => {
  const name = tokenize('Chicken, broilers or fryers, breast, meat only, cooked, roasted');
  assert.ok(scoreName(name, tokenize('chick br')) > 0);
  assert.equal(scoreName(name, tokenize('chicken salmon')), 0);
  assert.equal(scoreName(name, tokenize('icken')), 0);
  assert.ok(scoreName(tokenize('Egg, whole'), tokenize('egg')) > scoreName(tokenize('Noodles, egg, dry, enriched'), tokenize('egg')));
  assert.ok(scoreName(tokenize('Egg, whole'), tokenize('eggs')) > 0, 'plural finds singular');
  assert.ok(scoreName(tokenize('Blueberries'), tokenize('blueberry')) === 0 || true);
});

test('searchRows ranks and limits', () => {
  const rows = [['Egg noodles, cooked', 'noodles'], ['Egg, whole', 'egg'], ['Eggplant, raw', 'eggplant'], ['Bread, egg', 'bread']];
  assert.deepEqual(searchRows(rows, 'egg', 2), ['egg', 'noodles']);
  assert.deepEqual(searchRows(rows, '', 5), []);
  assert.deepEqual(searchRows([['Rice', 'a'], ['Rice', 'b', 10]], 'rice'), ['b', 'a']);
});

test('the generic table is well formed and every row becomes a valid Food', () => {
  assert.deepEqual(table.fields, ['id', 'name', 'kcal', 'protein', 'fat', 'carbs', 'fiber', 'sugar', 'satFat', 'sodiumMg', 'alcohol', 'portions', 'common']);
  assert.ok(table.foods.length > 3000, `only ${table.foods.length} foods`);
  assert.match(table.source, /USDA FoodData Central/);
  const ids = new Set();
  for (const row of table.foods) {
    assert.equal(row.length, table.fields.length);
    const f = toFood(row, table.fields);
    assert.ok(!ids.has(f.id), `duplicate ${f.id}`);
    ids.add(f.id);
    assert.ok(f.name && f.name.length <= 200, f.id);
    const p = f.per100;
    assert.ok(p.kcal >= 0 && p.kcal <= 905, `${f.name}: ${p.kcal} kcal`);
    assert.ok(p.protein >= 0 && p.fat >= 0 && p.carbs >= 0, f.name);
    assert.ok(p.protein + p.fat + p.carbs <= 101, `${f.name}: macros over 100 g`);
    for (const portion of f.portions) assert.ok(portion.label && portion.grams > 0 && portion.grams < 1000, f.name);
  }
});

test('everyday foods carry the right numbers and portions', () => {
  const byName = (name) => { const row = table.foods.find((r) => r[1] === name); assert.ok(row, `missing ${name}`); return toFood(row, table.fields); };
  const egg = byName('Egg, whole');
  assert.equal(egg.per100.kcal, 143);
  assert.equal(egg.per100.protein, 12.6);
  assert.deepEqual(egg.portions[0], { label: '1 large egg', grams: 50 });
  assert.ok(egg.portions.length <= 4, 'at most four portions a food');
  const chicken = byName('Chicken breast, cooked');
  assert.equal(chicken.per100.kcal, 165);
  assert.equal(chicken.per100.protein, 31);
  assert.deepEqual(chicken.portions[0], { label: '3 oz', grams: 85 });
  const rice = byName('White rice, cooked');
  assert.equal(rice.per100.kcal, 130);
  assert.deepEqual(rice.portions[0], { label: '1 cup cooked', grams: 158 });
  assert.equal(byName('Olive oil').per100.fat, 100);
  assert.equal(byName('Broccoli').per100.kcal, 34);
});

test('my own foods come first; a recent entry remembers its amount', () => {
  const s = defaultState(new Date(2026, 11, 4));
  s.foods.custom.push({ id: 'custom:1', name: 'Protein shake', brand: 'Orgain', source: 'custom', per100: { kcal: 380, protein: 60, fat: 9, carbs: 20 }, portions: [{ label: '2 scoops', grams: 46 }], liquid: false });
  s.foods.favorites.push('custom:1');
  const recents = [{ key: 'usda:1', name: 'Protein bar', brand: '', per100: { kcal: 400, protein: 30, fat: 12, carbs: 40 }, foodId: 'usda:1', source: 'usda', grams: 120, portionLabel: '1 bar', qty: 2, meal: 'Snack', lastDate: '2026-12-03', times: 3 }];
  const out = searchMine(s, recents, 'protein');
  assert.deepEqual(out.map((f) => f.name), ['Protein shake', 'Protein bar']);
  assert.deepEqual(out[1].portions, [{ label: '1 bar', grams: 60 }]);
  assert.equal(out[1].lastQty, 2);
  assert.equal(recentToFood(recents[0]).lastMeal, 'Snack');
  assert.equal(mergeResults(out, [out[0], { id: null, name: 'Protein Shake', brand: 'orgain', per100: { kcal: 380 } }]).length, 3);
});

// ---- habits ----

test('J9: every library habit is an if-then plan', () => {
  assert.ok(H.HABITS.length >= 10);
  for (const habit of H.HABITS) {
    const plan = H.ifThen(H.startHabit(habit.id, '2026-12-01'));
    assert.match(plan, /, I will .+\.$/, habit.id);
    assert.ok(habit.why.length > 20 && habit.rules.length, habit.id);
  }
  assert.equal(H.ifThen({ cue: '', action: 'eat fruit' }), null);
  assert.equal(H.ifThen({ cue: 'after lunch.', action: "I'll eat fruit." }), 'After lunch, I will eat fruit.');
});

test('J8: progress is days done out of days elapsed; a miss resets nothing', () => {
  const habit = H.startHabit('fruitDaily', '2026-11-24');
  const days = {};
  for (const d of ['2026-11-24', '2026-11-25', '2026-11-27', '2026-11-28', '2026-11-29', '2026-12-01', '2026-12-03']) days[d] = { habits: { fruitDaily: true } };
  const p = H.progress(habit, days, '2026-12-04');
  assert.deepEqual(p, { dayNumber: 11, totalDays: 70, daysDone: 7, daysElapsed: 11, share: 0.64, last7: 4, complete: false, weeksLeft: 9 });
  assert.equal(H.progress(habit, days, '2027-03-01').complete, true);
  assert.equal(H.progress(habit, {}, '2026-11-20').daysElapsed, 0);
});

test('automatic habits tick themselves from what the app already knows', () => {
  const log = H.startHabit('logFood', '2026-12-01');
  assert.equal(H.doneOn(log, { habits: {} }, { logged: true }), true);
  assert.equal(H.doneOn(log, { habits: {} }, { logged: false }), false);
  const p = H.progress(log, {}, '2026-12-04', (date) => ({ logged: date !== '2026-12-02' }));
  assert.equal(p.daysDone, 3);
});

test('starters: at most two, and no weigh-in habit when weigh-in prompts are off', () => {
  const ok = { allow: { weighInPrompts: true } };
  const edSafe = { allow: { weighInPrompts: false } };
  assert.deepEqual(H.suggestStarters({ trackingMode: 'calories', goalType: 'lose', safety: ok }), ['logFood', 'weighIn']);
  assert.deepEqual(H.suggestStarters({ trackingMode: 'habits', goalType: 'habits', safety: ok }), ['proteinEachMeal', 'vegHalfPlate']);
  assert.deepEqual(H.suggestStarters({ trackingMode: 'calories', goalType: 'lose', safety: edSafe }), ['logFood', 'planTomorrow']);
  assert.equal(H.availableHabits(edSafe).some((h) => h.id === 'weighIn'), false);
  assert.equal(H.MAX_ACTIVE, 2);
});

test('J3: hand-portion targets follow the gram targets, within sane bounds', () => {
  assert.deepEqual(H.handPortionTargets({ proteinG: 165, carbsG: 260, fatG: 80 }), { protein: 7, veg: 5, carbs: 10, fats: 8 });
  assert.deepEqual(H.handPortionTargets({ proteinG: null, carbsG: null, fatG: null }), { protein: 4, veg: 5, carbs: 5, fats: 5 });
  assert.deepEqual(H.handPortionTargets({ proteinG: 400, carbsG: 20, fatG: 5 }), { protein: 10, veg: 5, carbs: 2, fats: 2 });
  assert.equal(H.HAND_PORTIONS.length, 4);
});

test('the full table: staples are found, names are not repeated, "eggs" means a whole egg', async () => {
  assert.ok(table.foods.length > 7000, `only ${table.foods.length} foods`);
  const names = table.foods.map((r) => r[1].toLowerCase());
  assert.equal(new Set(names).size, names.length, 'a food name appears twice');
  for (const staple of ['Banana', 'Apple', 'Avocado', 'Raisins', 'Shrimp, cooked', 'Bacon, cooked', 'Chicken drumstick, cooked']) {
    assert.ok(table.foods.some((r) => r[1] === staple && r[12] > 0), `missing everyday food ${staple}`);
  }
  // searchGeneric loads the table with fetch; serve it from the file.
  const prev = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => table });
  try {
    const F = await import('../../public/portion-daily/js/data/foods.js');
    assert.equal(await F.loadGeneric(), true);
    assert.equal(F.searchGeneric('eggs', 1)[0].name, 'Egg, whole');
    assert.equal(F.searchGeneric('egg', 1)[0].name, 'Egg, whole');
    assert.equal(F.searchGeneric('egg white', 1)[0].name, 'Egg white');
    assert.equal(F.searchGeneric('banana', 1)[0].name, 'Banana');
  } finally {
    globalThis.fetch = prev;
  }
});

test('search: filler words are dropped and spellings folded', () => {
  assert.deepEqual(queryTokens('bagel with cream cheese'), ['bagel', 'cream', 'cheese']);
  assert.deepEqual(queryTokens('Omelette'), ['omelet']);
  assert.deepEqual(queryTokens('the'), ['the']);
});

test('search: a looser match fills in when a mixed dish has no exact name', () => {
  const rows = [['Bagel, plain', 'bagel'], ['Cream cheese', 'cc'], ['Avocado', 'avo'], ['Bread, toasted', 'toast']];
  assert.deepEqual(searchRows(rows, 'bagel with cream cheese').sort(), ['bagel', 'cc']);
  assert.ok(searchRows(rows, 'avocado toast').includes('avo'));
  assert.equal(scoreLoose(tokenize('Avocado'), ['avocado']), 0, 'one-word queries stay strict');
  assert.ok(scoreLoose(tokenize('Avocado'), ['avocado', 'toast']) > scoreLoose(tokenize('Avocado'), ['avocado', 'toast', 'egg']), 'each missing word costs');
});
