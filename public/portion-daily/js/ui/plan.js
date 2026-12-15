// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the meal plan on the Today screen. "Plan my day" builds
// meals from the user's own foods to today's targets; a planned meal is
// logged with one tap; logging or swapping a meal re-balances the rest.
// "Coach pick" on an empty meal plans that one meal alone, leaving the other
// meals their share of the day. When the week has extra calories (engine/
// balance.js) the picks lean toward vegetables and fiber.

import { h, card, cardTitle, icon, toast, banner } from './dom.js';
import { defaultDay, uid } from '../core/schema.js';
import { hhmm } from '../core/dates.js';
import { recentFoods } from '../engine/insights.js';
import { makeEntry } from '../engine/nutrition.js';
import { activeMealRules } from '../engine/rules.js';
import { buildPool, planDay, replan, storedPlan, keepOf, FALLBACK_NAMES } from '../engine/planner.js';
import { loadGeneric, genericByNames, genericLoaded, recentToFood } from '../data/foods.js';
import { openFoodSheet } from './food-sheet.js';
import * as fmt from './fmt.js';

function writableDay(state, date) {
  if (!state.days[date]) state.days[date] = defaultDay();
  return state.days[date];
}

function loggedByMeal(day) {
  const out = {};
  for (const e of (day && day.entries) || []) (out[e.meal] = out[e.meal] || []).push(e);
  return out;
}

/** May a plan be offered? Only with numeric targets, in a mode that shows numbers. */
export function planAvailable(ctx, d) {
  const mode = ctx.state.prefs.trackingMode;
  return ['calories', 'macros', 'micros'].includes(mode) && d.plan.mode !== 'none' && Number.isFinite(d.targets.kcal) && Number.isFinite(d.targets.proteinG)
    && d.safety.allow.manualTargets !== false;
}

/** Today's working targets: with the weekly balance applied when there is one. */
const workingTargets = (d) => d.dayTargets || d.targets;
/** What the picks should lean toward this week. */
const preferOf = (d) => (d.balance ? { fiber: true } : null);

/** Targets the planner aims at: a manual plan may lack fat or carbs, so those fall back to a balanced split. */
function plannerTargets(t) {
  const fatG = Number.isFinite(t.fatG) ? t.fatG : Math.round((0.3 * t.kcal) / 9);
  const carbsG = Number.isFinite(t.carbsG) ? t.carbsG : Math.max(0, Math.round((t.kcal - t.proteinG * 4 - fatG * 9) / 4));
  return { kcal: t.kcal, proteinG: t.proteinG, fatG, carbsG };
}

/** The user's foods with how often, and at which meals, they are eaten. */
function ownFoods(state, today) {
  const favorites = new Set(state.foods.favorites);
  const own = new Map();
  const put = (food, meta) => {
    const key = food.id || `name:${food.name.toLowerCase()}|${(food.brand || '').toLowerCase()}`;
    if (!own.has(key)) own.set(key, { food, favorite: favorites.has(food.id), times: 0, meals: {}, ...meta });
    return own.get(key);
  };
  for (const f of [...state.foods.custom, ...state.foods.recipes]) put(f, {});
  for (const r of recentFoods(state.days, today, 45, 80)) {
    const row = put(recentToFood(r), {});
    row.times += r.times;
    row.meals[r.meal] = (row.meals[r.meal] || 0) + r.times;
  }
  return [...own.values()];
}

export async function generatePlan(ctx, date, { seed = 0, keep = null } = {}) {
  await loadGeneric();
  const state = ctx.state;
  const d = ctx.derived();
  const day = state.days[date] || defaultDay();
  const pool = buildPool({ own: ownFoods(state, ctx.today()), fallback: genericByNames(FALLBACK_NAMES), rules: state.prefs.rules });
  const prefer = preferOf(d);
  const plan = planDay({
    pool, targets: plannerTargets(workingTargets(d)), mealNames: state.prefs.meals.names, logged: loggedByMeal(day),
    rules: state.prefs.rules, mealRules: activeMealRules(state.prefs.mealRules, date), seed, keep, prefer,
  });
  if (!plan.planned) { toast(plan.notes[0] || 'Nothing to plan right now.'); return null; }
  ctx.update((s) => { writableDay(s, date).plan = storedPlan(plan, seed, { prefer }); });
  return plan;
}

/**
 * The coach's pick for one meal: foods for that meal only, sized to its share of
 * what is left today. Meals already planned keep their foods; other open meals
 * keep their share free. Shown in the meal's card, logged with one tap.
 */
export async function pickMeal(ctx, date, mealName, { seed = null } = {}) {
  await loadGeneric();
  const state = ctx.state;
  const d = ctx.derived();
  const day = state.days[date] || defaultDay();
  const stored = day.plan && day.plan.meals ? day.plan : null;
  const useSeed = seed === null ? ((stored && stored.seed) || 0) : seed;
  const now = stored ? currentPlan(ctx, d, date) : null;
  const keep = now ? keepOf(now, mealName) : {};
  const logged = loggedByMeal(day);
  const names = state.prefs.meals.names;
  const reserve = names.filter((m) => m !== mealName && !(logged[m] && logged[m].length) && !(keep[m] && keep[m].length));
  const prefer = preferOf(d);
  // The stored foods of other meals go into the pool first, so `keep` can find them.
  const keptPool = stored ? Object.values(stored.meals).flat().map((it) => it.food) : [];
  const pool = buildPool({ own: [...keptPool.map((food) => ({ food, own: true })), ...ownFoods(state, ctx.today())], fallback: genericByNames(FALLBACK_NAMES), rules: state.prefs.rules });
  const plan = planDay({ pool, targets: plannerTargets(workingTargets(d)), mealNames: names, logged, rules: state.prefs.rules, mealRules: activeMealRules(state.prefs.mealRules, date), seed: useSeed, keep, reserve, prefer });
  const meal = plan.meals.find((m) => m.meal === mealName);
  if (!plan.planned || !meal || !meal.items.length) { toast(plan.notes[0] || 'Nothing to pick right now.'); return null; }
  ctx.update((s) => { writableDay(s, date).plan = storedPlan(plan, useSeed, { partial: true, prefer }); });
  return plan;
}

/** The plan for a day as it stands now (amounts re-balanced), or null when none is stored. */
export function currentPlan(ctx, d, date) {
  const state = ctx.state;
  const day = state.days[date];
  if (!day || !day.plan || !day.plan.meals || !Object.keys(day.plan.meals).length) return null;
  if (!planAvailable(ctx, d)) return null;
  return replan({ stored: day.plan, targets: plannerTargets(workingTargets(d)), mealNames: state.prefs.meals.names, logged: loggedByMeal(day), rules: state.prefs.rules, mealRules: activeMealRules(state.prefs.mealRules, date) });
}

function logMeal(ctx, date, meal, onLogged = null) {
  const ids = [];
  // In hand-portion mode the day's palm, fist, cupped-hand and thumb counts go up too.
  const hands = ctx.state.prefs.trackingMode === 'portions' ? handCounts(meal.items) : null;
  ctx.update((s) => {
    const day = writableDay(s, date);
    if (hands) for (const k of Object.keys(hands)) day.portions[k] = (day.portions[k] || 0) + hands[k];
    for (const item of meal.items) {
      const id = uid();
      ids.push(id);
      day.entries.push(makeEntry(item.food, { id, grams: item.grams, meal: meal.meal, at: hhmm(ctx.now()), qty: item.amount.qty, portionLabel: item.amount.portionLabel }));
    }
    if (day.plan && day.plan.meals) delete day.plan.meals[meal.meal];
  });
  toast(`Logged ${meal.meal.toLowerCase()}. The rest of the day is re-balanced.`, {
    action: { label: 'Undo', run: () => ctx.update((s) => {
      const day = writableDay(s, date);
      day.entries = day.entries.filter((e) => !ids.includes(e.id));
      if (hands) for (const k of Object.keys(hands)) day.portions[k] = Math.max(0, (day.portions[k] || 0) - hands[k]);
    }) },
  });
  if (onLogged) onLogged();
}

/** The summary card: offer a plan, or show how the planned day lands. */
export function planCard(ctx, d, date, plan) {
  if (!planAvailable(ctx, d)) return null;
  const state = ctx.state;
  if (!plan || !plan.planned) {
    const day = state.days[date] || defaultDay();
    const open = state.prefs.meals.names.filter((m) => !day.entries.some((e) => e.meal === m));
    if (!open.length) return null;
    return h('section', { class: 'card stack' },
      h('div', { class: 'row' },
        h('span', { class: 'list-icon' }, icon('utensils')),
        h('div', { class: 'grow' }, h('p', { class: 'list-title', text: day.entries.length ? 'Plan the rest of today' : 'Not sure what to eat?' }), h('p', { class: 'list-sub', text: 'Meals from your own foods that land on your targets.' }))),
      h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: (e) => { e.currentTarget.disabled = true; generatePlan(ctx, date, { seed: 0 }); } }, day.entries.length ? 'Plan my remaining meals' : 'Plan my day'));
  }
  const t = plannerTargets(workingTargets(d));
  const numbers = `${fmt.energy(state, plan.totals.kcal)} of ${fmt.energy(state, t.kcal)}, ${plan.totals.protein} of ${t.proteinG} g protein`;
  const fitText = plan.exact
    ? `Lands on target: ${fmt.energy(state, plan.totals.kcal)} and ${plan.totals.protein} g protein.`
    : plan.ok
      ? `Close to your targets: ${numbers}.`
      : `Closest fit with these foods: ${numbers}. Add or star more foods for a better match.`;
  const seed = ((state.days[date] || {}).plan && state.days[date].plan.seed) || 0;
  return card({ title: 'Your plan' },
    h('p', { class: plan.ok ? 'muted' : '', text: fitText }),
    plan.notes.map((n) => h('p', { class: 'small muted', text: n })),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-secondary grow', type: 'button', onClick: (e) => { e.currentTarget.disabled = true; generatePlan(ctx, date, { seed: seed + 1 }); } }, icon('repeat', 18), 'Another idea'),
      h('button', { class: 'btn btn-ghost', type: 'button', onClick: () => ctx.update((s) => { delete writableDay(s, date).plan; }) }, 'Clear plan')));
}

/** The planned items for one meal, shown inside that meal's card until the meal is logged. */
export function plannedMeal(ctx, date, plan, mealName) {
  if (!plan) return null;
  const meal = plan.meals.find((m) => m.meal === mealName && !m.logged && m.items.length);
  if (!meal) return null;
  const state = ctx.state;
  const seed = ((state.days[date] || {}).plan && state.days[date].plan.seed) || 0;
  return h('div', { class: 'planned stack' },
    h('p', { class: 'small muted', text: `Planned: ${fmt.energy(state, meal.totals.kcal)} · ${meal.totals.protein} g protein` }),
    h('div', { class: 'list' }, meal.items.map((item) => h('button', { class: 'list-row', type: 'button', 'aria-label': `Log ${item.food.name}`,
      onClick: () => openFoodSheet(ctx, { ...item.food, lastGrams: item.amount.qty ? undefined : item.grams, lastQty: item.amount.qty || undefined, lastPortion: item.amount.portionLabel || undefined }, { meal: mealName, date }) },
      h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: item.food.name }), h('span', { class: 'list-sub', text: item.amount.qty ? `${item.amount.text} (${Math.round(item.grams)} g)` : item.amount.text })),
      h('span', { class: 'list-right', text: fmt.energyNum(state, Math.round((item.food.per100.kcal * item.grams) / 100)) })))),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-primary grow', type: 'button', onClick: () => logMeal(ctx, date, meal) }, icon('check', 18), 'Log this meal'),
      h('button', { class: 'btn btn-secondary', type: 'button', 'aria-label': `Swap ${mealName}`, onClick: (e) => { e.currentTarget.disabled = true; pickMeal(ctx, date, mealName, { seed: seed + 1 }); } }, icon('repeat', 18), 'Swap')));
}

// ---------------------------------------------------------------------------
// Coach picks: a suggested meal for every meal slot, shown without a tap.
// Each pick plans one meal from the user's own foods (everyday foods fill a
// short list), sized to that meal's share of what is left of the day; the
// other open meals keep their share. Nothing is stored until the user logs a
// pick or swaps it. In hand-portion mode the amounts read as palms, fists,
// cupped hands and thumbs, with no calories (rule J3). Picks stay off where
// numbers are off for safety (ED-safe, under 18, health check not done) and
// in habits-only mode, which has no food logging.
// ---------------------------------------------------------------------------

/** May coach picks be shown? Number modes as for the plan, plus hand portions. */
export function suggestAvailable(ctx, d) {
  if (planAvailable(ctx, d)) return true;
  return ctx.state.prefs.trackingMode === 'portions' && d.plan.mode !== 'none' && Number.isFinite(d.targets.kcal) && Number.isFinite(d.targets.proteinG)
    && d.safety.allow.manualTargets !== false;
}

const numbersOn = (ctx) => fmt.numbersShown(ctx.state, ctx.derived().safety);

const half = (x) => Math.max(0.5, Math.round(x * 2) / 2);
const HAND = { protein: ['palm', 'palms'], veg: ['fist', 'fists'], carbs: ['cupped hand', 'cupped hands'], fats: ['thumb', 'thumbs'] };

/** Which hand portion an item counts as, and how many (rule J3: rough guides, never calorie counts). */
export function handOf(item) {
  const p = item.food.per100 || {};
  const g = item.grams || 0;
  const protein = ((p.protein || 0) * g) / 100;
  const carbs = ((p.carbs || 0) * g) / 100;
  const fat = ((p.fat || 0) * g) / 100;
  let key = { protein: 'protein', veg: 'veg', carb: 'carbs', fruit: 'carbs', fat: 'fats' }[item.role];
  if (!key) key = protein >= 12 ? 'protein' : carbs >= fat * 2 ? 'carbs' : 'fats';
  const n = key === 'protein' ? protein / 25 : key === 'veg' ? g / 80 : key === 'carbs' ? carbs / 25 : fat / 10;
  return { key, n: half(n) };
}

/** "1½ palms" for one item. */
export function handText(item) {
  const { key, n } = handOf(item);
  const whole = Math.floor(n);
  const num = n % 1 ? (whole ? `${whole}½` : '½') : String(n);
  return `${num} ${n > 1 ? HAND[key][1] : HAND[key][0]}`;
}

/** Whole hand portions a meal adds to the day's counts. */
export function handCounts(items) {
  const out = { protein: 0, veg: 0, carbs: 0, fats: 0 };
  for (const it of items) { const { key, n } = handOf(it); out[key] += n; }
  for (const k of Object.keys(out)) out[k] = Math.round(out[k]);
  return out;
}

const ideaCache = new Map();

/**
 * Up to `count` different coach picks for one meal, best first. The meal is
 * planned as if empty (what is already logged in it is left out), sized to
 * its share of the day after the other meals; open meals keep their share.
 * Returns null while the everyday-foods table is still loading.
 */
export function mealIdeas(ctx, date, mealName, { count = 3, seedStart = 0, exclude = [] } = {}) {
  if (!genericLoaded()) return null;
  const state = ctx.state;
  const d = ctx.derived();
  const day = state.days[date] || defaultDay();
  const logged = loggedByMeal(day);
  delete logged[mealName];
  const names = state.prefs.meals.names;
  const targets = plannerTargets(workingTargets(d));
  const prefer = preferOf(d);
  const key = JSON.stringify([date, mealName, count, seedStart, exclude, targets, prefer, names, state.prefs.rules, state.prefs.mealRules,
    day.entries.map((e) => [e.meal, e.grams, e.name]), state.foods.custom.length, state.foods.recipes.length, state.foods.favorites.length]);
  if (ideaCache.has(key)) return ideaCache.get(key);
  const reserve = names.filter((m) => m !== mealName && !(logged[m] && logged[m].length));
  const pool = buildPool({ own: ownFoods(state, ctx.today()), fallback: genericByNames(FALLBACK_NAMES), rules: state.prefs.rules });
  const seen = new Set(exclude);
  const out = [];
  for (let seed = seedStart; seed < seedStart + count * 4 && out.length < count; seed++) {
    const plan = planDay({ pool, targets, mealNames: names, logged, rules: state.prefs.rules, mealRules: activeMealRules(state.prefs.mealRules, date), seed, reserve, prefer });
    const meal = plan.planned && plan.meals.find((m) => m.meal === mealName);
    if (!meal || !meal.items.length) continue;
    const sig = meal.items.map((i) => i.key).sort().join('|');
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push({ ...meal, seed, sig });
  }
  if (ideaCache.size > 60) ideaCache.clear();
  ideaCache.set(key, out);
  return out;
}

let warming = false;
/** Load the everyday-foods table once, then repaint so the picks appear. */
function warmThenRefresh(ctx) {
  if (warming) return;
  warming = true;
  loadGeneric().then((ok) => { warming = false; if (ok) ctx.refresh({ force: true }); });
}

/** The items of a pick: tap one to log it alone with the amount filled in. */
function ideaItems(ctx, date, mealName, meal) {
  const state = ctx.state;
  const numbers = numbersOn(ctx);
  return h('div', { class: 'list' }, meal.items.map((item) => h('button', { class: 'list-row', type: 'button', 'aria-label': `Log ${item.food.name}`,
    onClick: () => openFoodSheet(ctx, { ...item.food, lastGrams: item.amount.qty ? undefined : item.grams, lastQty: item.amount.qty || undefined, lastPortion: item.amount.portionLabel || undefined }, { meal: mealName, date }) },
    h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: item.food.name }),
      h('span', { class: 'list-sub', text: numbers ? (item.amount.qty ? `${item.amount.text} (${Math.round(item.grams)} g)` : item.amount.text) : handText(item) })),
    numbers ? h('span', { class: 'list-right', text: fmt.energyNum(state, Math.round((item.food.per100.kcal * item.grams) / 100)) }) : null)));
}

function ideaLine(ctx, meal) {
  return numbersOn(ctx) ? `${fmt.energy(ctx.state, meal.totals.kcal)} · ${meal.totals.protein} g protein` : 'In hand portions';
}

// Which pick each meal is showing: { seed, seen: [signatures shown before] }, per day and meal.
const shown = new Map();

/**
 * The coach pick inside an empty meal's card on Today: shown straight away,
 * with "Log this meal" and "Another idea". Null when picks are off.
 */
export function mealPick(ctx, d, date, mealName) {
  if (date < ctx.today() || !suggestAvailable(ctx, d)) return null;
  const at = `${date}|${mealName}`;
  // Each meal starts from its own seed, so two meals with the same share (lunch and dinner) don't open on the same pick.
  const start = Math.max(0, ctx.state.prefs.meals.names.indexOf(mealName)) * 7;
  const cur = shown.get(at) || { seed: start, seen: [] };
  const ideas = mealIdeas(ctx, date, mealName, { count: 1, seedStart: cur.seed, exclude: cur.seen });
  if (ideas === null) { warmThenRefresh(ctx); return h('p', { class: 'small muted', text: 'Finding a coach pick…' }); }
  let meal = ideas[0];
  if (!meal && cur.seen.length) { shown.delete(at); meal = (mealIdeas(ctx, date, mealName, { count: 1, seedStart: start }) || [])[0]; }
  if (!meal) return null;
  return h('div', { class: 'planned stack', dataset: { pick: mealName } },
    h('p', { class: 'small muted' }, h('strong', { text: 'Coach pick' }), ` · ${ideaLine(ctx, meal)}`),
    ideaItems(ctx, date, mealName, meal),
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-primary grow', type: 'button', onClick: () => logMeal(ctx, date, meal) }, icon('check', 18), 'Log this meal'),
      h('button', { class: 'btn btn-secondary', type: 'button', 'aria-label': `Another idea for ${mealName.toLowerCase()}`,
        onClick: () => { shown.set(at, { seed: meal.seed + 1, seen: [...cur.seen, meal.sig].slice(-6) }); ctx.refresh({ force: true }); } }, icon('repeat', 18), 'Another idea')));
}

/** "Coach picks for lunch" on the Add screen: three ready meals, whatever is already logged. */
export function mealIdeasCard(ctx, date, mealName, onLogged = null) {
  const d = ctx.derived();
  if (date < ctx.today() || !suggestAvailable(ctx, d)) return null;
  const ideas = mealIdeas(ctx, date, mealName, { count: 3 });
  // While the food table loads the Add screen repaints by itself when it lands.
  if (ideas === null) return null;
  if (!ideas.length) return null;
  const day = ctx.state.days[date] || defaultDay();
  const already = day.entries.filter((e) => e.meal === mealName).length;
  return h('section', { class: 'card stack', dataset: { ideas: mealName } },
    cardTitle(`Coach picks for ${mealName.toLowerCase()}`, 'sparkle'),
    h('p', { class: 'small muted', text: already
      ? `You have already logged ${already} ${already === 1 ? 'item' : 'items'} here. These are sized as a whole ${mealName.toLowerCase()}.`
      : 'Ready meals from your foods, sized for what is left of your day. Tap a food to change its amount.' }),
    ideas.map((meal, i) => h('div', { class: ['stack', i ? 'idea-sep' : ''] },
      h('p', { class: 'small muted' }, h('strong', { text: `Idea ${i + 1}` }), ` · ${ideaLine(ctx, meal)}`),
      ideaItems(ctx, date, mealName, meal),
      h('button', { class: 'btn btn-secondary btn-block', type: 'button', 'aria-label': `Log idea ${i + 1} for ${mealName.toLowerCase()}`, onClick: () => logMeal(ctx, date, meal, onLogged) }, icon('check', 18), 'Log this meal'))));
}

/**
 * The Today cards in the user's order. Cards added after the order was saved
 * slot in where they belong: the plan above the meals, the weekly balance
 * under the targets, steps under water.
 */
export function homeOrder(homeCards) {
  let order = [...homeCards];
  const after = (key, anchor) => {
    if (order.includes(key)) return;
    const i = order.indexOf(anchor);
    if (i < 0) order.push(key); else order.splice(i + (anchor === 'meals' ? 0 : 1), 0, key);
  };
  after('plan', 'meals');
  after('balance', 'targets');
  after('micros', 'balance');
  after('steps', 'water');
  if (!order.includes('note')) order.push('note');
  return order;
}

/** Loading the everyday-foods table in the background makes the first plan instant. */
export function warmPlanner() {
  if (!genericLoaded()) loadGeneric();
}

export { banner };
