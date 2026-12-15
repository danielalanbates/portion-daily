// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the recipe builder. A recipe is a list of ingredients with
// weights, the number of servings it makes and, optionally, the weight of the
// finished dish (water lost or gained in cooking changes the per-100 g
// values, not the totals). Saved recipes are foods: they can be logged,
// starred and used by the meal planner like any other.

import { h, openSheet, field, stepper, toast, icon } from './dom.js';
import { recipeToFood, amountOf } from '../engine/nutrition.js';
import { recentFoods } from '../engine/insights.js';
import { checkFood } from '../engine/rules.js';
import { loadGeneric, searchGeneric, searchMine, mergeResults } from '../data/foods.js';
import { uid } from '../core/schema.js';
import * as fmt from './fmt.js';

/** Totals of a draft: { kcal, protein, rawGrams, finalGrams, perServing: { grams, kcal, protein } }. */
export function recipeTotals(draft) {
  let kcal = 0;
  let protein = 0;
  let rawGrams = 0;
  for (const i of draft.ingredients) {
    if (!(i.grams > 0)) continue;
    const a = amountOf(i.food.per100, i.grams);
    kcal += a.kcal || 0;
    protein += a.protein || 0;
    rawGrams += i.grams;
  }
  const finalGrams = draft.cookedGrams > 0 ? draft.cookedGrams : rawGrams;
  const n = Math.max(1, Math.round(draft.servings) || 1);
  return { kcal: Math.round(kcal), protein: Math.round(protein), rawGrams: Math.round(rawGrams), finalGrams: Math.round(finalGrams), perServing: { grams: Math.round(finalGrams / n), kcal: Math.round(kcal / n), protein: Math.round(protein / n) } };
}

export function openRecipeSheet(ctx, { recipe = null } = {}) {
  const state = ctx.state;
  const src = recipe && recipe.recipe ? recipe.recipe : null;
  const draft = {
    name: recipe ? recipe.name : '',
    servings: src ? src.servings : 2,
    cookedGrams: src && src.cookedGrams ? src.cookedGrams : null,
    ingredients: src ? src.ingredients.map((i) => ({ food: i.food, grams: i.grams })) : [],
  };
  let query = '';
  let results = [];
  const body = h('div', { class: 'stack' });
  const recents = recentFoods(state.days, ctx.today(), 60, 80);
  loadGeneric().then(() => { if (query) search(query); });

  function search(q) {
    query = q;
    const own = q.trim() ? searchMine(state, recents, q, 6).filter((f) => f.source !== 'recipe') : [];
    const generic = q.trim() ? searchGeneric(q, 8) : [];
    results = mergeResults(own, generic).slice(0, 8);
    paintResults();
  }

  const resultsBox = h('div', { class: 'list', 'aria-live': 'polite' });
  function paintResults() {
    resultsBox.replaceChildren(...results.map((f) => {
      const banned = checkFood(f, state.prefs.rules).banned;
      return h('button', { class: 'list-row', type: 'button', disabled: banned, onClick: () => {
        const first = (f.portions || []).find((p) => p.grams > 0);
        draft.ingredients.push({ food: f, grams: f.lastGrams || (first ? first.grams : 100) });
        query = ''; results = [];
        paint();
      } },
        h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: f.name }), h('span', { class: 'list-sub', text: banned ? 'Against one of your food rules' : `${fmt.energy(state, f.per100.kcal)} per 100 g` })),
        banned ? null : icon('plus', 20));
    }));
  }

  const summary = h('p', { class: 'muted', 'aria-live': 'polite' });
  function paintSummary() {
    const t = recipeTotals(draft);
    summary.textContent = draft.ingredients.length
      ? `Makes ${fmt.plural(Math.max(1, draft.servings), 'serving', 'servings')} of about ${t.perServing.grams} g: ${fmt.energy(state, t.perServing.kcal)} and ${t.perServing.protein} g protein each. Whole recipe: ${fmt.energy(state, t.kcal)}.`
      : 'Add the ingredients as you would weigh them before cooking.';
  }

  function paint() {
    const name = h('input', { class: 'input', type: 'text', maxlength: '60', value: draft.name, placeholder: 'Chilli, overnight oats', onInput: (e) => { draft.name = e.target.value; } });
    const searchBox = h('input', { class: 'input', type: 'search', value: query, placeholder: 'Search foods', autocomplete: 'off', 'aria-label': 'Search for an ingredient', onInput: (e) => search(e.target.value) });
    const cooked = h('input', { class: 'input', type: 'text', inputmode: 'decimal', value: draft.cookedGrams ? String(draft.cookedGrams) : '', placeholder: 'Leave empty if you did not weigh it', onInput: (e) => { const v = Number(String(e.target.value).replace(',', '.')); draft.cookedGrams = v > 0 ? v : null; paintSummary(); } });
    body.replaceChildren(
      field({ label: 'Recipe name' }, name),
      h('div', { class: 'field' },
        h('p', { class: 'field-label', text: `Ingredients (${draft.ingredients.length})` }),
        draft.ingredients.length ? h('div', { class: 'list' }, draft.ingredients.map((i, idx) => {
          const grams = h('input', { class: 'input input-narrow', type: 'text', inputmode: 'decimal', value: String(i.grams), 'aria-label': `Grams of ${i.food.name}`, onInput: (e) => { const v = Number(String(e.target.value).replace(',', '.')); i.grams = v > 0 ? v : 0; paintSummary(); } });
          return h('div', { class: 'list-row' },
            h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: i.food.name })),
            grams, h('span', { class: 'input-unit', text: 'g' }),
            h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Remove ${i.food.name}`, onClick: () => { draft.ingredients.splice(idx, 1); paint(); } }, icon('trash', 18)));
        })) : null,
        searchBox, resultsBox),
      stepper({ label: 'Servings it makes', value: draft.servings, min: 1, max: 24, step: 1, onChange: (v) => { draft.servings = v; paintSummary(); } }),
      field({ label: 'Weight of the finished dish, in grams (optional)', hint: 'Food loses or takes up water as it cooks. Weighing the finished dish makes each portion you log more accurate.' }, cooked),
      summary);
    paintResults();
    paintSummary();
  }
  paint();

  openSheet({
    title: recipe ? 'Edit recipe' : 'New recipe',
    content: body,
    actions: [
      { label: 'Cancel', kind: 'secondary', run: (close) => close() },
      { label: 'Save', kind: 'primary', run: (close) => {
        const name = draft.name.replace(/\s+/g, ' ').trim();
        const ingredients = draft.ingredients.filter((i) => i.grams > 0);
        if (!name) { toast('Give the recipe a name.'); return; }
        if (!ingredients.length) { toast('Add at least one ingredient.'); return; }
        const id = recipe ? recipe.id : `recipe:${uid()}`;
        const food = recipeToFood({ id, name, ingredients, cookedGrams: draft.cookedGrams, servings: draft.servings });
        // The ingredient list is kept so the recipe can be edited later.
        food.recipe = { servings: Math.max(1, Math.round(draft.servings) || 1), cookedGrams: draft.cookedGrams, ingredients: ingredients.map((i) => ({ grams: i.grams, food: { id: i.food.id || null, name: i.food.name, brand: i.food.brand || '', per100: i.food.per100, portions: (i.food.portions || []).slice(0, 3), source: i.food.source || 'custom' } })) };
        ctx.update((s) => { s.foods.recipes = [...s.foods.recipes.filter((r) => r.id !== id), food]; });
        toast(recipe ? 'Recipe updated.' : 'Recipe saved. You will find it under My foods when you add food.');
        close();
      } },
    ],
  });
}
