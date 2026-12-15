// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
//
// Portion Daily — plate ideas on Today (engine/plates.js). An empty meal
// shows one ordinary, balanced meal with its exact foods and household
// amounts, with "Log this meal" and "Another idea". The day's meals are picked
// together (dayPlates), so no idea repeats in a day and the ideas change from
// day to day. Used where the coach's own picks are off because there are no
// targets to size them to: health check not answered, numbers off for safety
// (rule S9), or no targets set. No energy or macro figure appears.

import { h, icon, toast } from './dom.js';
import { defaultDay, uid } from '../core/schema.js';
import { hhmm } from '../core/dates.js';
import { makeEntry } from '../engine/nutrition.js';
import { activeMealRules } from '../engine/rules.js';
import { describeAmount } from '../engine/planner.js';
import { dayPlates, plateFoodNames, plateKind } from '../engine/plates.js';
import { loadGeneric, genericByNames, genericLoaded } from '../data/foods.js';

// How many times "Another idea" was pressed, per day and meal.
const turn = new Map();
let warming = false;
let memo = { key: '', plan: null };

function turnsFor(date, meals) {
  const out = {};
  for (const m of meals) out[m] = turn.get(`${date}|${m}`) || 0;
  return out;
}

/** The day's plate ideas, one per meal, cached until the day, the presses or the food rules change. */
function planFor(ctx, date, byName) {
  const state = ctx.state;
  const meals = state.prefs.meals.names || [];
  const turns = turnsFor(date, meals);
  const mealRules = activeMealRules(state.prefs.mealRules, date);
  const key = JSON.stringify([date, meals, turns, state.prefs.rules || null, mealRules || null, !!byName]);
  if (memo.key !== key) memo = { key, plan: dayPlates(meals, date, { rules: state.prefs.rules, mealRules, foodsByName: byName }, turns) };
  return memo.plan;
}

function foodsByName() {
  if (!genericLoaded()) return null;
  return new Map(genericByNames(plateFoodNames()).map((f) => [f.name, f]));
}

/** May plate ideas be shown here? Not in habits-only mode (no food logging) and not for under-18s (no coaching). */
export function plateIdeasOn(ctx, d, date) {
  if (date < ctx.today()) return false;
  if (ctx.state.prefs.trackingMode === 'habits') return false;
  return d.safety.mode !== 'minor';
}

function logPlate(ctx, date, mealName, plate) {
  const byName = foodsByName();
  if (!byName) { toast('Still loading the food list. Try again in a moment.'); loadGeneric(); return; }
  const ids = [];
  ctx.update((s) => {
    if (!s.days[date]) s.days[date] = defaultDay();
    const day = s.days[date];
    for (const [name, grams] of plate.items) {
      const food = byName.get(name);
      if (!food) continue;
      const amount = describeAmount(food, grams);
      const id = uid();
      ids.push(id);
      day.entries.push(makeEntry(food, { id, grams, meal: mealName, at: hhmm(ctx.now()), qty: amount.qty, portionLabel: amount.portionLabel }));
    }
  });
  toast(`Logged ${mealName.toLowerCase()}. Nice.`, {
    action: { label: 'Undo', run: () => ctx.update((s) => { const day = s.days[date]; if (day) day.entries = day.entries.filter((e) => !ids.includes(e.id)); }) },
  });
}

/** The plate idea inside an empty meal's card, or null. */
export function plateIdea(ctx, d, date, mealName) {
  if (!plateIdeasOn(ctx, d, date)) return null;
  const byName = foodsByName();
  if (!byName && !warming) {
    warming = true;
    loadGeneric().then((ok) => { warming = false; if (ok) ctx.refresh({ force: true }); });
  }
  const at = `${date}|${mealName}`;
  const plate = planFor(ctx, date, byName)[mealName];
  if (!plate) {
    const kind = plateKind(mealName) === 'snack' ? 'snack' : mealName.toLowerCase();
    return h('div', { class: 'planned stack', dataset: { plate: mealName } },
      h('p', { class: 'small muted' }, `None of my ${kind} ideas fit your food rules. You can add your own below, or check the rules in `, h('a', { href: '#/more/rules', text: 'More → Food rules' }), '.'));
  }
  return h('div', { class: 'planned stack', dataset: { plate: mealName } },
    h('p', { class: 'small muted' }, h('strong', { text: 'Idea' }), ` · ${plate.title}`),
    h('ul', { class: 'plate-items' }, plate.items.map(([, , words]) => h('li', { text: words }))),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-primary grow', type: 'button', onClick: () => logPlate(ctx, date, mealName, plate) }, icon('check', 18), 'Log this meal'),
      h('button', { class: 'btn btn-secondary', type: 'button', 'aria-label': `Another idea for ${mealName.toLowerCase()}`,
        onClick: () => { turn.set(at, (turn.get(at) || 0) + 1); ctx.refresh({ force: true }); } }, icon('repeat', 18), 'Another idea')));
}
