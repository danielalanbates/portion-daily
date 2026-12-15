// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — dietary rules and nutrient arithmetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkFood, filterFoods, termMatches, hasRules, PRESETS, describeReasons } from '../../public/portion-daily/js/engine/rules.js';
import * as N from '../../public/portion-daily/js/engine/nutrition.js';

const food = (name, ingredients = '', extra = {}) => ({ name, brand: '', ingredients, categories: '', source: 'off', per100: { kcal: 100, protein: 5, fat: 5, carbs: 5 }, ...extra });
const banned = (f, presets, own = {}) => checkFood(f, { presets, ...own }).banned;

test('whole words and regular plurals', () => {
  assert.equal(termMatches('Roasted peanuts, salt', 'peanut'), true);
  assert.equal(termMatches('Roasted peanut halves', 'peanuts'), true);
  assert.equal(termMatches('Eggplant parmesan', 'egg'), false);
  assert.equal(termMatches('Mixed berries', 'berry'), true);
  assert.equal(termMatches('Strawberry jam', 'berries'), false);
  assert.equal(termMatches('Sun-dried tomatoes', 'tomato'), true);
  assert.equal(termMatches('Anchovy paste', 'anchovies'), true);
  assert.equal(termMatches('Smoked turkeys', 'turkey'), true);
  assert.equal(termMatches('Crème fraîche', 'creme fraiche'), true);
  assert.equal(termMatches('anything', ''), false);
});

test('"free from" wording is not a match, "may contain" is', () => {
  assert.equal(termMatches('Gluten-free oat bread', 'gluten'), false);
  assert.equal(termMatches('Free from gluten and nuts', 'gluten'), false);
  assert.equal(termMatches('No peanuts used', 'peanut'), false);
  assert.equal(termMatches('Non-dairy creamer', 'dairy'), false);
  assert.equal(termMatches('May contain traces of milk', 'milk'), true);
  assert.equal(termMatches('Gluten free. Contains wheat starch and gluten.', 'gluten'), true);
});

test('milk preset: dairy is blocked, plant milks and nut butters are not', () => {
  assert.equal(banned(food('Whole milk'), ['milk']), true);
  assert.equal(banned(food('Protein bar', 'oats, whey protein isolate, cocoa'), ['milk']), true);
  assert.equal(banned(food('Cheddar cheese'), ['milk']), true);
  assert.equal(banned(food('Unsweetened almond milk'), ['milk']), false);
  assert.equal(banned(food('Oat milk barista'), ['milk']), false);
  assert.equal(banned(food('Peanut butter', 'peanuts, salt'), ['milk']), false);
  assert.equal(banned(food('Dark chocolate', 'cocoa mass, cocoa butter, sugar'), ['milk']), false);
  assert.equal(banned(food('Butternut squash soup', 'butternut squash, water, onion'), ['milk']), false);
  assert.equal(banned(food('Coconut milk curry', 'coconut milk, chicken, cream'), ['milk']), true);
});

test('nut, wheat, fish and shellfish presets handle the usual traps', () => {
  assert.equal(banned(food('Almond granola'), ['treenut']), true);
  assert.equal(banned(food('Trail mix', 'raisins, mixed nuts, seeds'), ['treenut']), true);
  assert.equal(banned(food('Nutmeg'), ['treenut']), false);
  assert.equal(banned(food('Coconut water'), ['treenut']), false);
  assert.equal(banned(food('Glazed doughnut', 'sugar, palm oil'), ['treenut']), false);
  assert.equal(banned(food('Peanut butter', 'peanuts'), ['treenut']), false);
  assert.equal(banned(food('Peanut butter', 'peanuts'), ['peanut']), true);
  assert.equal(banned(food('Buckwheat noodles', 'buckwheat, water'), ['wheat']), false);
  assert.equal(banned(food('Bread', 'wheat flour, water, yeast'), ['wheat']), true);
  assert.equal(banned(food('Pancake mix', 'rice flour, tapioca flour'), ['wheat']), false);
  assert.equal(banned(food('Tuna salad'), ['fish']), true);
  assert.equal(banned(food('Shrimp tempura'), ['fish']), false);
  assert.equal(banned(food('Shrimp tempura'), ['shellfish']), true);
  assert.equal(banned(food('Oyster mushroom stir fry', 'oyster mushrooms, garlic'), ['shellfish']), false);
  assert.equal(banned(food('Gluten free bread', 'rice flour, water'), ['gluten']), false);
  assert.equal(banned(food('Malt loaf', 'barley malt extract'), ['gluten']), true);
});

test('diet presets', () => {
  assert.equal(banned(food('Chicken breast'), ['vegetarian']), true);
  assert.equal(banned(food('Hamburger patty'), ['vegetarian']), true);
  assert.equal(banned(food('Meatless meatballs, vegan'), ['vegetarian']), false);
  assert.equal(banned(food('Gummy bears', 'sugar, gelatin. Not suitable for vegetarians.'), ['vegetarian']), true);
  assert.equal(banned(food('Jelly sweets', 'sugar, beef gelatine (not vegan)'), ['vegan']), true);
  assert.equal(banned(food('Greek yogurt'), ['vegetarian']), false);
  assert.equal(banned(food('Greek yogurt'), ['vegan']), true);
  assert.equal(banned(food('Granola', 'oats, honey'), ['vegan']), true);
  assert.equal(banned(food('Honeydew melon'), ['vegan']), false);
  assert.equal(banned(food('Lentil soup', 'lentils, carrot, onion'), ['vegan']), false);
  assert.equal(banned(food('Salmon fillet'), ['pescatarian']), false);
  assert.equal(banned(food('Tuna steak'), ['pescatarian']), false);
  assert.equal(banned(food('Sirloin steak'), ['pescatarian']), true);
  assert.equal(banned(food('Bacon'), ['halal']), true);
  assert.equal(banned(food('Turkey bacon'), ['halal']), false);
  assert.equal(banned(food('Root beer'), ['halal']), false);
  assert.equal(banned(food('Shrimp cocktail'), ['kosher']), true);
  assert.equal(banned(food('Pork chop'), ['kosher']), true);
});

test('the reason names the top-level preset', () => {
  const c = checkFood(food('Whey protein'), { presets: ['vegan'] });
  assert.deepEqual(c.reasons, [{ group: 'Vegan', term: 'whey' }]);
  assert.equal(describeReasons(c.reasons), 'Vegan: whey');
});

test('own terms and per-meal rules', () => {
  const rules = { presets: [], allergies: ['kiwi'], histamine: [], notKosher: [], bannedOther: ['cilantro'] };
  assert.equal(checkFood(food('Kiwi smoothie'), rules).banned, true);
  assert.equal(checkFood(food('Salsa', 'tomato, cilantro'), rules).reasons[0].group, 'Other foods to avoid');
  const mealRules = [{ meal: 'Dinner', term: 'salmon' }];
  assert.equal(checkFood(food('Grilled salmon'), rules, 'Dinner', mealRules).banned, true);
  assert.equal(checkFood(food('Grilled salmon'), rules, 'Lunch', mealRules).banned, false);
});

test('a packaged food with no ingredient list is flagged, not passed silently', () => {
  const c = checkFood(food('Mystery bar', ''), { presets: ['peanut'] });
  assert.equal(c.banned, false);
  assert.equal(c.unverified, true);
  assert.equal(checkFood(food('Mystery bar', 'oats, sugar'), { presets: ['peanut'] }).unverified, false);
  assert.equal(checkFood(food('Home made', '', { source: 'custom' }), { presets: ['peanut'] }).unverified, false);
  assert.equal(checkFood(food('Mystery bar', ''), { presets: ['halal'] }).unverified, false);
  const { allowed, hidden } = filterFoods([food('Mystery bar'), food('Peanut brittle'), food('Apple', 'apple')], { presets: ['peanut'] });
  assert.equal(hidden, 1);
  assert.deepEqual(allowed.map((f) => !!f.unverified), [true, false]);
});

test('hasRules and preset integrity', () => {
  assert.equal(hasRules({ presets: [] }, []), false);
  assert.equal(hasRules({ presets: ['milk'] }, []), true);
  assert.equal(hasRules({}, [{ meal: 'Dinner', term: 'x' }]), true);
  const ids = new Set(PRESETS.map((p) => p.id));
  assert.equal(ids.size, PRESETS.length);
  for (const p of PRESETS) {
    assert.ok(p.label && p.terms.length, p.id);
    for (const inc of p.includes || []) assert.ok(ids.has(inc), `${p.id} includes unknown ${inc}`);
  }
});

// ---- nutrition ----

const egg = { id: 'usda:1', name: 'Egg', brand: '', source: 'usda', per100: { kcal: 143, protein: 12.6, fat: 9.5, carbs: 0.7, fiber: 0, sodiumMg: 142 } };
const oats = { id: 'usda:2', name: 'Oats', brand: '', source: 'usda', per100: { kcal: 379, protein: 13.2, fat: 6.5, carbs: 67.7, fiber: 10.1 } };
const bar = { id: 'off:9', name: 'Bar', brand: 'X', source: 'off', per100: { kcal: 400, protein: 20, fat: 15, carbs: 45 } };

test('amounts scale with grams', () => {
  const a = N.amountOf(egg.per100, 50);
  assert.equal(a.kcal, 71.5);
  assert.ok(Math.abs(a.protein - 6.3) < 1e-9);
  assert.equal('sugar' in a, false);
  assert.deepEqual(N.amountOf({}, 100), { kcal: 0, protein: 0, fat: 0, carbs: 0 });
});

test('a day adds up, and says how much of it lacks fiber data', () => {
  const entries = [
    N.makeEntry(egg, { id: 'a', grams: 100, meal: 'Breakfast' }),
    N.makeEntry(oats, { id: 'b', grams: 50, meal: 'Breakfast' }),
    N.makeEntry(bar, { id: 'c', grams: 50, meal: 'Snack' }),
  ];
  const { totals, coverage, count } = N.sumEntries(entries);
  assert.equal(count, 3);
  assert.equal(totals.kcal, 533);            // 143 + 189.5 + 200 = 532.5
  assert.equal(totals.protein, 29.2);        // 12.6 + 6.6 + 10
  assert.equal(totals.fiber, 5.1);           // 0 + 5.05 + unknown
  assert.equal(coverage.fiber, 0.62);        // (143 + 189.5) / 532.5
  assert.equal(coverage.sodiumMg, 0.27);
  assert.deepEqual(N.sumEntries([]).totals, N.zeroTotals());
  assert.equal(N.sumDay({ entries }).totals.kcal, 533);
  assert.equal(N.sumDay(null).count, 0);
});

test('meals keep the user order; stray meals come last', () => {
  const day = { entries: [N.makeEntry(bar, { id: 'c', grams: 50, meal: 'Old meal' }), N.makeEntry(egg, { id: 'a', grams: 100, meal: 'Lunch' })] };
  const out = N.byMeal(day, ['Breakfast', 'Lunch']);
  assert.deepEqual(out.map((m) => m.meal), ['Breakfast', 'Lunch', 'Old meal']);
  assert.equal(out[0].entries.length, 0);
  assert.equal(out[1].totals.kcal, 143);
});

test('macro split sums to 100', () => {
  assert.deepEqual(N.macroSplit({ protein: 150, fat: 60, carbs: 200 }), { protein: 31, fat: 28, carbs: 41, alcohol: 0 });
  const s = N.macroSplit({ protein: 33.3, fat: 33.3, carbs: 33.3 });
  assert.equal(s.protein + s.fat + s.carbs + s.alcohol, 100);
  assert.deepEqual(N.macroSplit({}), { protein: 0, fat: 0, carbs: 0, alcohol: 0 });
  assert.equal(N.kcalFromMacros({ protein: 150, fat: 60, carbs: 200 }), 1940);
  assert.equal(N.kcalFromMacros({ alcohol: 14 }), 98);
});

test('entries snapshot the food and carry portion and cost', () => {
  const e = N.makeEntry({ ...egg, costPer100: 0.6 }, { id: 'x', grams: 120, meal: 'Breakfast', qty: 2, portionLabel: '1 large egg', at: '08:00' });
  assert.equal(e.foodId, 'usda:1');
  assert.equal(e.cost, 0.72);
  assert.equal(e.qty, 2);
  assert.deepEqual(e.per100, { kcal: 143, protein: 12.6, fat: 9.5, carbs: 0.7, fiber: 0, sodiumMg: 142 });
  e.per100.kcal = 1;
  assert.equal(egg.per100.kcal, 143);
});

test('quick add works from calories alone or from macros alone', () => {
  const a = N.quickEntry({ id: 'q', kcal: 450, meal: 'Dinner' });
  assert.equal(N.entryTotals(a).kcal, 450);
  assert.equal(a.quick, true);
  const b = N.quickEntry({ id: 'q2', protein: 30, carbs: 40, fat: 10, meal: 'Dinner', name: 'Takeaway' });
  assert.equal(N.entryTotals(b).kcal, 370);
  assert.equal(b.name, 'Takeaway');
});

test('a recipe becomes a food per 100 g of the cooked dish', () => {
  const r = N.recipeToFood({ id: 'recipe:1', name: 'Egg oats', ingredients: [{ food: egg, grams: 100 }, { food: oats, grams: 100 }], cookedGrams: 400, servings: 2 });
  assert.equal(r.per100.kcal, 131);          // (143 + 379) / 4 = 130.5
  assert.equal(r.per100.protein, 6.5);       // 25.8 / 4 = 6.45
  assert.equal(r.per100.fiber, 2.5);         // both ingredients have fiber
  assert.equal('sodiumMg' in r.per100, false); // oats has no sodium value
  assert.deepEqual(r.portions, [{ label: '1 serving', grams: 200 }]);
  assert.equal(r.ingredients, 'Egg, Oats');
  const whole = N.recipeToFood({ id: 'recipe:2', name: 'One pot', ingredients: [{ food: egg, grams: 200 }] });
  assert.equal(whole.per100.kcal, 143);
  assert.deepEqual(whole.portions, [{ label: 'Whole recipe', grams: 200 }]);
  assert.deepEqual(N.recipeToFood({ id: 'recipe:3', name: 'Empty', ingredients: [] }).portions, []);
});

test('small helpers', () => {
  assert.equal(N.gramsFor(1.5, 240), 360);
  assert.equal(N.gramsFor('x', 240), 0);
  assert.equal(N.cookedGrams(270, 0.74), 200);
  assert.equal(N.proteinPer100Kcal(egg.per100), 8.8);
  assert.equal(N.energyDensity(oats.per100), 3.79);
  assert.deepEqual(N.remaining({ kcal: 1500, protein: 90, fat: 70, carbs: 100, fiber: 12 }, { kcal: 2000, proteinG: 150, fatG: 65, carbsG: 200, fiberG: null }),
    { kcal: 500, protein: 60, fat: 0, carbs: 100, fiber: null });
});
