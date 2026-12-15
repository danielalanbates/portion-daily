// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the meal planner: "tell me what to eat". From the user's own
// foods (favorites, custom foods, recent foods; a few everyday foods fill any
// gap) it builds a day of meals whose calories and macros land on today's
// targets, and re-balances the rest of the day whenever a meal is logged or
// swapped. Dietary rules are applied before a food can enter the pool, so a
// blocked food can never be planned.
//
// Method: pick a few foods per meal by role (a protein food, a carbohydrate
// food, vegetables, a fat source), then find the gram amounts by bounded least
// squares (coordinate descent) on the relative error of calories, protein, fat
// and carbohydrate, with a light pull toward even meals. Amounts are then
// rounded to practical steps and nudged to the best nearby whole portions.
// Pure functions. Rules: E7 (protein across meals), I2 (any meal count),
// J10 (targets are ranges), F4 (the split is a preference).

import { checkFood } from './rules.js';
import { amountOf } from './nutrition.js';

const MACROS = ['kcal', 'protein', 'fat', 'carbs'];
const WEIGHT = { kcal: 1, protein: 1, fat: 0.45, carbs: 0.45 };
const MEAL_PULL = { kcal: 0.04, protein: 0.02 };

const FRUIT_WORDS = /\b(apple|banana|orange|grape|melon|watermelon|peach|pear|plum|mango|pineapple|kiwi|cherr|apricot|nectarine|clementine|mandarin|tangerine|papaya|pomegranate|grapefruit|\w*berr(y|ies)|fruit)/i;
const BREAKFAST_WORDS = /\b(egg|oat|yogurt|yoghurt|cereal|granola|muesli|milk|toast|bread|bagel|pancake|waffle|banana|\w*berr(y|ies)|smoothie|cottage|bacon|sausage|peanut butter|jam|honey|porridge)/i;
const MAIN_WORDS = /\b(chicken|beef|pork|turkey|lamb|fish|salmon|tuna|cod|tilapia|shrimp|steak|rice|pasta|noodle|potato|quinoa|bean|lentil|chickpea|tofu|tempeh|broccoli|spinach|salad|pepper|carrot|tomato|corn|peas|soup|curry|burger|tortilla|zucchini|cauliflower|cabbage|kale|asparagus)/i;
const SNACK_WORDS = /\b(yogurt|yoghurt|apple|banana|orange|\w*berr(y|ies)|grape|nut|almond|walnut|cashew|pistachio|peanut|bar|shake|protein powder|whey|cheese|cottage|hummus|jerky|popcorn|edamame)/i;

/** 'breakfast' | 'snack' | 'main', from the meal's name and its share of the day. */
export function mealKind(mealName, share = 0.33) {
  if (/breakfast|morning|brunch/i.test(mealName)) return 'breakfast';
  if (/snack|evening|supper|pre-?workout|post-?workout/i.test(mealName) || share < 0.2) return 'snack';
  return 'main';
}

/** How well a food suits a kind of meal when the user's own history has nothing to say. */
function affinity(food, kind) {
  const name = String(food.name || '');
  const b = BREAKFAST_WORDS.test(name);
  const m = MAIN_WORDS.test(name);
  if (kind === 'breakfast') return b ? 4 : m ? -4 : 0;
  if (kind === 'snack') return SNACK_WORDS.test(name) ? 4 : m ? -3 : 0;
  return m ? 3 : b && !m ? -3 : 0;
}

/** What a food mostly is, judged from where its calories come from. */
export function roleOf(food) {
  const p = food.per100 || {};
  const kcal = p.kcal > 0 ? p.kcal : (p.protein || 0) * 4 + (p.fat || 0) * 9 + (p.carbs || 0) * 4;
  if (!(kcal > 0)) return 'free';
  const proteinShare = ((p.protein || 0) * 4) / kcal;
  const fatShare = ((p.fat || 0) * 9) / kcal;
  const carbShare = ((p.carbs || 0) * 4) / kcal;
  // Fruit is recognized by name first: by numbers alone a strawberry and a tomato look the same.
  if (FRUIT_WORDS.test(String(food.name || '')) && carbShare >= 0.6 && kcal <= 110) return 'fruit';
  // Vegetables: very low in energy, and fibrous (which is what separates spinach from skim milk).
  const fibrous = Number.isFinite(p.fiber) ? p.fiber >= 0.5 : proteinShare < 0.4;
  if (kcal <= 50 && (p.carbs || 0) <= 10 && (p.fat || 0) <= 1.5 && (p.protein || 0) <= 5 && fibrous) return 'veg';
  if (proteinShare >= 0.3) return 'protein';
  if (fatShare >= 0.6) return 'fat';
  if (carbShare >= 0.5) {
    const sugary = Number.isFinite(p.sugar) && (p.carbs || 0) > 0 && p.sugar / p.carbs >= 0.5;
    return sugary && kcal <= 110 && (p.fat || 0) <= 1.5 ? 'fruit' : 'carb';
  }
  return 'mixed';
}

/** A countable household portion ("1 large egg", "1 slice", "1 bar"), if the food has one. */
function unitPortion(food) {
  const p = (food.portions || []).find((x) => /^1\s/.test(x.label) && !/cup|tbsp|tsp|oz\b|serving|container/i.test(x.label) && x.grams >= 5 && x.grams <= 250);
  return p || null;
}

/**
 * Sensible amounts of one food at one meal: { lo, hi, step, optional }.
 * `optional` foods may drop to zero (a fat source is added only if needed).
 */
export function boundsFor(food, role) {
  const kcal = (food.per100 && food.per100.kcal) || 0;
  const unit = unitPortion(food);
  let b;
  if (role === 'protein') b = kcal >= 300 ? { lo: 20, hi: 70, step: 5 } : { lo: 60, hi: 320, step: 5 };
  else if (role === 'carb') b = kcal >= 300 ? { lo: 20, hi: 130, step: 5 } : kcal >= 200 ? { lo: 25, hi: 150, step: 5 } : { lo: 60, hi: 350, step: 5 };
  else if (role === 'fat') b = kcal >= 700 ? { lo: 3, hi: 30, step: 1 } : kcal >= 300 ? { lo: 8, hi: 60, step: 1 } : { lo: 30, hi: 200, step: 5 };
  else if (role === 'veg') b = { lo: 60, hi: 250, step: 10 };
  else if (role === 'fruit') b = { lo: 80, hi: 300, step: 10 };
  else b = { lo: 50, hi: 450, step: 5 };
  if (unit) {
    const step = unit.grams;
    // Countable foods go by the piece, four at most in one meal.
    b = { lo: step, hi: Math.max(step, Math.min(4 * step, Math.floor(b.hi / step) * step)), step };
  }
  return { ...b, optional: role === 'fat' || role === 'veg' || role === 'fruit' };
}

function keyOf(food) {
  return food.id || `name:${String(food.name).toLowerCase()}|${String(food.brand || '').toLowerCase()}`;
}

/**
 * The foods the planner may use, best candidates first.
 *   own:      [{ food, favorite, times, meals: { [mealName]: count } }] — the user's foods
 *   fallback: [food] — everyday foods used only for roles the user's list lacks
 *   rules:    state.prefs.rules
 * Returns [{ key, food, role, bounds, score, meals, own }].
 */
export function buildPool({ own = [], fallback = [], rules = null }) {
  const pool = [];
  const seen = new Set();
  const add = (food, meta) => {
    const key = keyOf(food);
    if (seen.has(key) || !food.per100 || !(food.per100.kcal >= 0)) return;
    if (checkFood(food, rules).banned) return;
    const role = roleOf(food);
    if (role === 'free') return;
    seen.add(key);
    pool.push({ key, food, role, bounds: boundsFor(food, role), score: (meta.favorite ? 6 : 0) + Math.min(6, meta.times || 0) + (meta.own ? 3 : 0), meals: meta.meals || {}, own: !!meta.own });
  };
  for (const o of own) add(o.food, { ...o, own: true });
  // Everyday foods fill what the user's list lacks: a role with fewer than two foods, or no food of
  // that role that suits breakfast (or a main meal). So a list of dinner foods still gets a breakfast.
  const lacks = (role, kind) => !pool.some((p) => p.role === role && (kind === null || affinity(p.food, kind) > 0));
  for (const food of fallback) {
    const role = roleOf(food);
    const thin = pool.filter((p) => p.role === role).length < 2;
    const fillsBreakfast = (role === 'protein' || role === 'carb') && affinity(food, 'breakfast') > 0 && lacks(role, 'breakfast');
    const fillsMain = (role === 'protein' || role === 'carb' || role === 'veg') && affinity(food, 'main') > 0 && lacks(role, 'main');
    if (thin || fillsBreakfast || fillsMain) add(food, { own: false });
  }
  pool.sort((a, b) => b.score - a.score);
  return pool;
}

/** Share of the day each meal gets: snacks count half. */
export function mealShares(mealNames) {
  const w = mealNames.map((m) => (/snack|evening|supper/i.test(m) ? 0.5 : 1));
  const sum = w.reduce((a, b) => a + b, 0) || 1;
  return w.map((x) => x / sum);
}

/** A bonus for fiber-dense foods, used when the week's balance asks for more fiber (engine/balance.js). */
function fiberBonus(food) {
  const p = food.per100 || {};
  if (!Number.isFinite(p.fiber) || !(p.fiber > 0)) return 0;
  const perKcal = p.kcal > 0 ? (p.fiber * 100) / p.kcal : 0;   // g of fiber per 100 kcal
  return Math.min(4, p.fiber / 2 + perKcal);
}

function pick(candidates, mealName, kind, used, seed, mealRulesOk, prefer = null) {
  const fiber = !!(prefer && prefer.fiber);
  const ranked = candidates
    .filter((c) => mealRulesOk(c.food))
    .map((c) => ({ c, s: c.score + (c.meals[mealName] || 0) * 2 + affinity(c.food, kind) - (used.get(c.key) || 0) * 5 + (fiber ? fiberBonus(c.food) : 0) }))
    .sort((a, b) => b.s - a.s);
  if (!ranked.length) return null;
  // The seed rotates among the best few, so "another idea" gives a different meal.
  const top = ranked.slice(0, Math.min(3, ranked.length));
  return top[seed % top.length].c;
}

/**
 * Choose the foods for one meal: a protein food, a carbohydrate food, and
 * vegetables or fruit and a fat source as fits the meal.
 */
function template(pool, mealName, share, used, seed, rules, mealRules, prefer = null) {
  const ok = (food) => !checkFood(food, rules, mealName, mealRules).banned;
  const by = (role) => pool.filter((p) => p.role === role);
  const kind = mealKind(mealName, share);
  const items = [];
  const take = (role, offset = 0) => {
    const c = pick(by(role).filter((x) => !items.some((i) => i.key === x.key)), mealName, kind, used, seed + offset, ok, prefer);
    if (c) { items.push(c); used.set(c.key, (used.get(c.key) || 0) + 1); }
    return c;
  };
  take('protein') || take('mixed');
  if (kind === 'snack') {
    take('fruit') || take('carb');
  } else if (kind === 'breakfast') {
    take('carb') || take('fruit');
    take('fruit', 1);
    take('fat');
  } else {
    take('carb') || take('fruit');
    take('veg');
    if (prefer && prefer.fiber) take('veg', 1);   // a second vegetable when the week asks for more fiber
    take('fat');
  }
  if (!items.length) take('mixed');
  return items;
}

/**
 * Find gram amounts for items so the day lands on `targets`.
 *   items:   [{ per100, lo, hi, step, optional, meal }]
 *   targets: { kcal, protein, fat, carbs } — what is still to be eaten
 *   shares:  { [meal]: share of the remaining targets }
 * Returns an array of grams, rounded to each item's step.
 */
export function solve(items, targets, shares) {
  const n = items.length;
  if (!n) return [];
  const T = {};
  for (const k of MACROS) T[k] = Math.max(1, targets[k] || 0);
  const a = items.map((it) => MACROS.map((k) => ((it.per100[k] || 0) / 100) / T[k])); // normalized coefficients
  const g = items.map((it) => Math.min(it.hi, Math.max(it.optional ? 0 : it.lo, (it.lo + it.hi) / 4)));
  const meals = [...new Set(items.map((it) => it.meal))];
  const mealIdx = items.map((it) => meals.indexOf(it.meal));
  const share = meals.map((m) => Math.max(0.05, shares[m] || 1 / meals.length));

  const residuals = () => {
    const day = MACROS.map((_, k) => items.reduce((s, _it, i) => s + a[i][k] * g[i], 0) - 1);
    const mk = meals.map((_, m) => items.reduce((s, _it, i) => s + (mealIdx[i] === m ? a[i][0] * g[i] : 0), 0) / share[m] - 1);
    const mp = meals.map((_, m) => items.reduce((s, _it, i) => s + (mealIdx[i] === m ? a[i][1] * g[i] : 0), 0) / share[m] - 1);
    return { day, mk, mp };
  };
  const cost = () => {
    const r = residuals();
    let c = 0;
    MACROS.forEach((k, i) => { c += WEIGHT[k] * r.day[i] ** 2; });
    r.mk.forEach((x) => { c += MEAL_PULL.kcal * x ** 2; });
    r.mp.forEach((x) => { c += MEAL_PULL.protein * x ** 2; });
    return c;
  };

  // Coordinate descent: each amount in turn moves to its best value, the others held.
  for (let sweep = 0; sweep < 300; sweep++) {
    let moved = 0;
    const r = residuals();
    for (let i = 0; i < n; i++) {
      const m = mealIdx[i];
      let num = 0;
      let den = 0;
      MACROS.forEach((k, j) => { num += WEIGHT[k] * a[i][j] * r.day[j]; den += WEIGHT[k] * a[i][j] ** 2; });
      const bk = a[i][0] / share[m];
      const bp = a[i][1] / share[m];
      num += MEAL_PULL.kcal * bk * r.mk[m] + MEAL_PULL.protein * bp * r.mp[m];
      den += MEAL_PULL.kcal * bk ** 2 + MEAL_PULL.protein * bp ** 2;
      if (!(den > 0)) continue;
      const lo = items[i].optional ? 0 : items[i].lo;
      const next = Math.min(items[i].hi, Math.max(lo, g[i] - num / den));
      const d = next - g[i];
      if (Math.abs(d) < 1e-9) continue;
      g[i] = next;
      MACROS.forEach((_, j) => { r.day[j] += a[i][j] * d; });
      r.mk[m] += bk * d;
      r.mp[m] += bp * d;
      moved += Math.abs(d);
    }
    if (moved < 0.02) break;
  }

  // Practical amounts: an optional food is either left out or at least its minimum; everything snaps to its step.
  for (let i = 0; i < n; i++) {
    const it = items[i];
    if (it.optional && g[i] < it.lo * 0.5) g[i] = 0;
    else g[i] = Math.min(it.hi, Math.max(it.lo, Math.round(g[i] / it.step) * it.step));
  }
  // Nudge by whole steps while that lowers the error.
  let best = cost();
  for (let pass = 0; pass < 60; pass++) {
    let improved = false;
    for (let i = 0; i < n; i++) {
      const it = items[i];
      for (const dir of [1, -1]) {
        const old = g[i];
        let next = old + dir * it.step;
        if (it.optional && next < it.lo) next = dir < 0 ? 0 : it.lo;
        if (next > it.hi || next < 0 || (!it.optional && next < it.lo) || next === old) continue;
        g[i] = next;
        const c = cost();
        if (c < best - 1e-9) { best = c; improved = true; } else g[i] = old;
      }
    }
    if (!improved) break;
  }
  return g.map((x) => Math.round(x * 10) / 10);
}

function totalsOf(items) {
  const t = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  for (const it of items) {
    const x = amountOf(it.food ? it.food.per100 : it.per100, it.grams);
    for (const k of MACROS) t[k] += x[k] || 0;
  }
  return { kcal: Math.round(t.kcal), protein: Math.round(t.protein), fat: Math.round(t.fat), carbs: Math.round(t.carbs) };
}

/** How an amount reads: "3 × 1 large egg (150 g)" or "140 g". */
export function describeAmount(food, grams) {
  const unit = unitPortion(food);
  if (unit) {
    const n = grams / unit.grams;
    if (Math.abs(n - Math.round(n)) < 0.01 && n >= 1) return { text: `${Math.round(n)} × ${unit.label.replace(/^1\s/, '')}`, qty: Math.round(n), portionLabel: unit.label };
  }
  return { text: `${Math.round(grams)} ${food.liquid ? 'ml' : 'g'}`, qty: null, portionLabel: null };
}

/**
 * Plan the day (or what is left of it).
 *   pool:      buildPool(...)
 *   targets:   { kcal, proteinG, fatG, carbsG }
 *   mealNames: the user's meals, in order
 *   logged:    { [mealName]: [entries] } — meals already eaten are kept as they are
 *   rules, mealRules: dietary rules (per-meal rules decide which food may go where)
 *   seed:      change it for a different set of meals
 *   keep:      { [mealName]: [poolKey] } — foods to keep for a meal (amounts are still re-balanced)
 *
 * Returns { meals: [{ meal, logged, items: [{ key, food, role, grams, amount }], totals }],
 *           totals, remaining, fit: { kcalPct, proteinG, fatG, carbsG }, ok, notes }.
 */
export function planDay({ pool, targets, mealNames, logged = {}, rules = null, mealRules = null, seed = 0, keep = null, reserve = [], prefer = null }) {
  const notes = [];
  const want = { kcal: targets.kcal || 0, protein: targets.proteinG || 0, fat: targets.fatG || 0, carbs: targets.carbsG || 0 };
  const eaten = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  const open = [];
  const meals = mealNames.map((meal) => {
    const entries = logged[meal] || [];
    if (entries.length) {
      const t = totalsOf(entries.map((e) => ({ per100: e.per100, grams: e.grams })));
      for (const k of MACROS) eaten[k] += t[k];
      return { meal, logged: true, items: [], totals: t };
    }
    open.push(meal);
    return { meal, logged: false, items: [], totals: { kcal: 0, protein: 0, fat: 0, carbs: 0 } };
  });
  const remaining = {};
  for (const k of MACROS) remaining[k] = Math.max(0, want[k] - eaten[k]);

  if (!open.length) {
    return finish('Every meal today is already logged.');
  }
  if (!(want.kcal > 0)) return finish('Set your targets first and the planner can build a day for you.');
  if (remaining.kcal < 100) return finish('You have reached today\'s calories. Nothing more needs planning; a normal day tomorrow is all it takes.');
  if (!pool.length) return finish('Add a few foods you like (favorites or custom foods) and the planner will build meals from them.');

  // `reserve`: open meals that keep their share of the day but get no foods (a coach pick for one
  // meal leaves room for the others). The meals planned now get only their own share.
  const allShares = mealShares(mealNames);
  const openShareSum = open.reduce((s, m) => s + allShares[mealNames.indexOf(m)], 0) || 1;
  const reserved = new Set(open.filter((m) => reserve.includes(m)));
  const planning = open.filter((m) => !reserved.has(m));
  if (!planning.length) return finish('Every open meal is being kept free.');
  const planShareSum = planning.reduce((s, m) => s + allShares[mealNames.indexOf(m)], 0);
  const fraction = planShareSum / openShareSum;
  if (reserved.size) for (const k of MACROS) remaining[k] *= fraction;
  const shares = {};
  for (const m of planning) shares[m] = allShares[mealNames.indexOf(m)] / planShareSum;

  const used = new Map();
  const chosen = [];
  planning.forEach((meal) => {
    let picks = null;
    if (keep && keep[meal]) {
      picks = keep[meal].map((key) => pool.find((p) => p.key === key)).filter((p) => p && !checkFood(p.food, rules, meal, mealRules).banned);
      for (const p of picks) used.set(p.key, (used.get(p.key) || 0) + 1);
    }
    if (!picks || !picks.length) picks = template(pool, meal, shares[meal], used, seed, rules, mealRules, prefer);
    for (const p of picks) chosen.push({ ...p, meal });
  });
  // Meals need not carry equal protein (a two-egg breakfast is fine), but the day must be reachable.
  // If the chosen foods, even at their largest sensible amounts, cannot supply the protein, the
  // carbohydrate or the fat still needed, add another food of that kind to the larger meals.
  const capacity = (macro) => chosen.reduce((sum, c) => sum + (c.bounds.hi * (c.food.per100[macro] || 0)) / 100, 0);
  const bySize = [...planning].sort((x, y) => shares[y] - shares[x]);
  const needs = [['protein', ['protein']], ['carbs', ['carb', 'fruit']], ['fat', ['fat']]];
  for (const [macro, roles] of needs) {
    for (let round = 0; round < 2 && capacity(macro) < remaining[macro] * 1.05; round++) {
      for (const meal of bySize) {
        if (capacity(macro) >= remaining[macro] * 1.05) break;
        const inMeal = new Set(chosen.filter((c) => c.meal === meal).map((c) => c.key));
        const kind = mealKind(meal, shares[meal]);
        const extra = pool
          .filter((p) => roles.includes(p.role) && !inMeal.has(p.key) && !checkFood(p.food, rules, meal, mealRules).banned)
          .map((p) => ({ p, gain: (p.bounds.hi * (p.food.per100[macro] || 0)) / 100, fit: p.score + affinity(p.food, kind) }))
          .sort((x, y) => (y.fit - x.fit) || (y.gain - x.gain))[0];
        if (extra) chosen.push({ ...extra.p, meal });
      }
    }
  }
  if (!chosen.length) return finish('None of your foods are allowed at the remaining meals. Check your food rules.');

  // With the fiber preference, vegetables are kept in the meal rather than dropped to zero.
  const keepVeg = !!(prefer && prefer.fiber);
  const grams = solve(chosen.map((c) => ({ per100: c.food.per100, ...c.bounds, optional: c.bounds.optional && !(keepVeg && c.role === 'veg'), meal: c.meal })), remaining, shares);
  chosen.forEach((c, i) => { c.grams = grams[i]; });
  for (const m of meals) {
    if (m.logged) continue;
    m.items = chosen.filter((c) => c.meal === m.meal && c.grams > 0).map((c) => ({ key: c.key, food: c.food, role: c.role, grams: c.grams, amount: describeAmount(c.food, c.grams) }));
    m.totals = totalsOf(m.items);
  }
  if (chosen.some((c) => !c.own && c.grams > 0)) notes.push('Some everyday foods were added because your own list is short. Star foods you like and the plan will use them instead.');
  return finish(null);

  function finish(message) {
    if (message) notes.push(message);
    const totals = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
    for (const m of meals) for (const k of MACROS) totals[k] += m.totals[k];
    // With meals held in reserve, the fit is judged on the part of the day that was planned.
    const aim = {};
    for (const k of MACROS) aim[k] = reserve.length && !message ? eaten[k] + remaining[k] : want[k];
    const fit = {
      kcalPct: aim.kcal > 0 ? Math.round(((totals.kcal - aim.kcal) / aim.kcal) * 1000) / 10 : null,
      proteinG: Math.round(totals.protein - aim.protein),
      fatG: Math.round(totals.fat - aim.fat),
      carbsG: Math.round(totals.carbs - aim.carbs),
    };
    const planned = meals.some((m) => !m.logged && m.items.length);
    // "On target" as the rest of the app means it: calories within 10 %, protein at 90 % or more (rule J10).
    const ok = planned && fit.kcalPct !== null && Math.abs(fit.kcalPct) <= 10 && totals.protein >= 0.9 * aim.protein;
    // "Exact" is the planner's own, tighter bar: calories within 3 %, protein within 3 % of the floor.
    const exact = ok && Math.abs(fit.kcalPct) <= 3 && totals.protein >= 0.97 * aim.protein;
    return { meals, totals, remaining, fit, ok, exact, planned, notes };
  }
}

/**
 * What a day stores of its plan: the chosen foods per meal (a snapshot, so the
 * plan still reads offline and after a food is edited), never the amounts.
 * Amounts are worked out again on every look, from today's targets and what
 * has been logged: that is how the rest of the day re-balances by itself.
 * Shape: { seed, meals: { [meal]: [{ key, role, food }] } }
 */
export function storedPlan(plan, seed, { partial = false, prefer = null } = {}) {
  const meals = {};
  for (const m of plan.meals) {
    if (m.logged || !m.items.length) continue;
    meals[m.meal] = m.items.map((i) => ({
      key: i.key, role: i.role,
      food: { id: i.food.id || null, name: i.food.name, brand: i.food.brand || '', source: i.food.source || 'custom', per100: { ...i.food.per100 }, portions: (i.food.portions || []).map((p) => ({ ...p })), liquid: !!i.food.liquid, ingredients: i.food.ingredients || '', categories: i.food.categories || '' },
    }));
  }
  const out = { seed, meals };
  if (partial) out.partial = true;           // coach picks: unplanned open meals keep their share
  if (prefer) out.prefer = { ...prefer };
  return out;
}

/** Work out a stored plan's amounts for now. Meals logged since are kept as eaten; foods now blocked by a rule drop out. */
export function replan({ stored, targets, mealNames, logged = {}, rules = null, mealRules = null }) {
  const pool = [];
  const keep = {};
  const seen = new Set();
  for (const [meal, items] of Object.entries((stored && stored.meals) || {})) {
    keep[meal] = [];
    for (const it of items || []) {
      if (!it || !it.food || checkFood(it.food, rules).banned) continue;
      keep[meal].push(it.key);
      if (seen.has(it.key)) continue;
      seen.add(it.key);
      const role = it.role || roleOf(it.food);
      pool.push({ key: it.key, food: it.food, role, bounds: boundsFor(it.food, role), score: 0, meals: {}, own: true });
    }
  }
  // Only the meals that were planned are re-planned; a meal the user cleared stays empty.
  // A partial plan (coach picks for single meals) keeps the other open meals' share in reserve.
  const partial = !!(stored && stored.partial);
  const names = partial ? mealNames : mealNames.filter((m) => (logged[m] && logged[m].length) || (keep[m] && keep[m].length));
  const reserve = partial ? mealNames.filter((m) => !(logged[m] && logged[m].length) && !(keep[m] && keep[m].length)) : [];
  const plan = planDay({ pool, targets, mealNames: names, logged, rules, mealRules, seed: (stored && stored.seed) || 0, keep, reserve, prefer: (stored && stored.prefer) || null });
  return plan;
}

/** The foods of a plan by meal, for `keep` when re-planning: { [meal]: [poolKey] }. */
export function keepOf(plan, exceptMeal = null) {
  const keep = {};
  for (const m of plan.meals) {
    if (m.logged || m.meal === exceptMeal || !m.items.length) continue;
    keep[m.meal] = m.items.map((i) => i.key);
  }
  return keep;
}

/** Everyday foods (plain names in the generic table) the planner may borrow when the user's list lacks a role. */
export const FALLBACK_NAMES = [
  'Chicken breast, cooked', 'Egg, whole', 'Greek yogurt, plain, nonfat', 'Salmon, cooked', 'Tuna, canned in water', 'Tofu, firm', 'Lentils, cooked',
  'White rice, cooked', 'Oats, rolled, dry', 'Potato, baked', 'Whole-wheat bread', 'Pasta, cooked', 'Quinoa, cooked', 'Black beans, cooked',
  'Broccoli', 'Spinach', 'Carrots', 'Tomato', 'Bell pepper, red',
  'Banana', 'Apple', 'Blueberries', 'Orange',
  'Olive oil', 'Almonds', 'Avocado', 'Peanut butter',
];
