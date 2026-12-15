// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the sheets used when adding food: choose an amount, quick
// add, create a food, look up a barcode. Dietary rules are enforced here: a
// blocked food cannot be logged from any path.

import { h, openSheet, field, banner, toast, icon, segmented } from './dom.js';
import { SIZES, numbersShown } from './fmt.js';
import { uid, defaultDay } from '../core/schema.js';
import { hhmm } from '../core/dates.js';
import { makeEntry, quickEntry, amountOf, proteinPer100Kcal } from '../engine/nutrition.js';
import { checkFood, describeReasons, activeMealRules } from '../engine/rules.js';
import { gToOz, ozToG, round } from '../engine/units.js';
import * as fmt from './fmt.js';
import { microsAvailable, microsTable, loadMicros } from '../data/micros.js';
import { foodMicros, referenceFor } from '../engine/micros.js';
import { ageOf } from '../engine/safety.js';

function writableDay(state, date) {
  if (!state.days[date]) state.days[date] = defaultDay();
  return state.days[date];
}

const num = (text) => {
  const n = Number(String(text).replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

function mealSelect(state, value, onChange) {
  const names = [...new Set([...state.prefs.meals.names, value].filter(Boolean))];
  return h('select', { class: 'select', 'aria-label': 'Meal', onChange: (e) => onChange(e.target.value) },
    names.map((m) => h('option', { value: m, selected: m === value }, m)));
}

/** "1 large egg (50 g)"; a label that already states its weight ("1 bar (50 g)") is left alone. */
function optionLabel(choice, unit) {
  if (choice.label === unit || choice.label === 'oz') return choice.label;
  if (/\d\s*(g|ml)\b/i.test(choice.label)) return choice.label;
  return `${choice.label} (${round(choice.grams, 0)} ${unit})`;
}

/** Numbers on for this person right now? (health check, tracking level) */
export function numbersOn(ctx) {
  return numbersShown(ctx.state, ctx.derived ? ctx.derived().safety : null);
}

/** Where a packaged food's numbers come from, in one quiet line (null for the user's own and common foods). */
export function sourceNote(food) {
  const text = food.source === 'fdc' ? 'Numbers from the manufacturer\'s label (USDA Branded Foods). Recipes change: the package in your hand is the final word.'
    : food.source === 'off' ? 'Numbers from Open Food Facts, entered by volunteers. Check them against the package.' : null;
  return text ? h('p', { class: 'small muted', 'data-source': food.source, text }) : null;
}

/** One line of nutrition for a food: "165 kcal · 31 g protein per 100 g". */
export function foodLine(state, food) {
  const p = food.per100;
  return `${fmt.energy(state, p.kcal)} · ${round(p.protein, 1)} g protein per 100 ${food.liquid ? 'ml' : 'g'}`;
}

function isFavorite(state, food) {
  return !!food.id && state.foods.favorites.includes(food.id);
}

/** Keep a copy of a food in "My foods" and mark or unmark it as a favorite. */
export function toggleFavorite(ctx, food) {
  const id = food.id || `custom:${uid()}`;
  let now = false;
  ctx.update((s) => {
    const i = s.foods.favorites.indexOf(id);
    if (i >= 0) { s.foods.favorites.splice(i, 1); return; }
    now = true;
    s.foods.favorites.push(id);
    if (!s.foods.custom.some((f) => f.id === id) && !s.foods.recipes.some((f) => f.id === id)) {
      s.foods.custom.push({
        id, name: food.name, brand: food.brand || '', source: food.source || 'custom', per100: { ...food.per100 },
        portions: (food.portions || []).map((p) => ({ ...p })), liquid: !!food.liquid,
        ingredients: food.ingredients || '', categories: food.categories || '', yieldFactor: food.yieldFactor || null, costPer100: food.costPer100 || null,
      });
    }
  }, { silent: true });
  return now;
}

/**
 * Choose an amount of a food and log it.
 *   opts: { meal, date, onDone }
 */
export function openFoodSheet(ctx, food, { meal, date, onDone = null } = {}) {
  if (!numbersOn(ctx)) return openPlainFoodSheet(ctx, food, { meal, date, onDone });
  const state = ctx.state;
  const unit = food.liquid ? 'ml' : 'g';
  const useOz = state.profile.units.weight === 'lb' && !food.liquid;
  // Amount choices: the food's own portions, then plain weight.
  const choices = [
    ...(food.portions || []).map((p) => ({ label: p.label, grams: p.grams })),
    { label: unit, grams: 1 },
    ...(useOz ? [{ label: 'oz', grams: ozToG(1) }] : []),
  ];
  let choice = 0;
  let qtyText = '1';
  if (food.lastPortion && food.lastQty) {
    const i = choices.findIndex((c) => c.label === food.lastPortion);
    if (i >= 0) { choice = i; qtyText = String(round(food.lastQty, 2)); }
  } else if (Number.isFinite(food.lastGrams)) {
    choice = choices.findIndex((c) => c.label === unit);
    qtyText = String(round(food.lastGrams, 1));
  } else if (!(food.portions || []).length) {
    choice = choices.findIndex((c) => c.label === unit);
    qtyText = '100';
  }
  let mealName = meal || food.lastMeal || state.prefs.meals.names[0];

  const gramsNow = () => {
    const q = num(qtyText);
    return q > 0 ? Math.round(q * choices[choice].grams * 10) / 10 : 0;
  };
  const check = () => checkFood(food, state.prefs.rules, mealName, activeMealRules(state.prefs.mealRules, date));

  const preview = h('div', { class: 'stat-row' });
  const microLine = h('p', { class: 'small muted' });
  const warn = h('div', {});
  // Micronutrients level: the vitamins and minerals this amount gives, as a share of the daily reference. @science V1 V5
  const showMicros = state.prefs.trackingMode === 'micros' && microsAvailable();
  if (showMicros && !microsTable()) loadMicros().then((ok) => { if (ok) paint(); });
  const paint = () => {
    const g = gramsNow();
    const a = amountOf(food.per100, g);
    const cell = (value, label) => h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: value }), h('span', { class: 'stat-label', text: label }));
    preview.replaceChildren(
      cell(fmt.energyNum(state, Math.round(a.kcal)), fmt.energyUnit(state)),
      cell(fmt.grams(a.protein, { fine: true }), 'protein'),
      cell(fmt.grams(a.carbs, { fine: true }), 'carbs'),
      cell(fmt.grams(a.fat, { fine: true }), 'fat'));
    if (showMicros) {
      const ref = referenceFor({ sex: state.profile.sex || null, age: ageOf(state.profile, date || ctx.today()) });
      const top = foodMicros(food.id, g, microsTable()).map((m) => ({ ...m, pct: Math.round((m.amount / ref[m.key]) * 100) }))
        .filter((m) => m.pct >= 10).sort((x, y) => y.pct - x.pct).slice(0, 4);
      microLine.textContent = !microsTable() ? '' : top.length ? `Vitamins and minerals: ${top.map((m) => `${m.label} ${m.pct}%`).join(', ')} of your daily reference.`
        : foodMicros(food.id, 100, microsTable()).length ? 'Little in the way of vitamins and minerals at this amount.' : 'No vitamin data for this food.';
    }
    const c = check();
    warn.replaceChildren();
    if (c.banned) warn.appendChild(banner({ tone: 'danger', title: 'Blocked by your food rules', text: `${describeReasons(c.reasons)}. Change your rules in More → Food rules if this is wrong.` }));
    else if (c.unverified || food.unverified) warn.appendChild(banner({ tone: 'warn', title: 'No ingredient list', text: 'This product has no ingredients on file, so your allergy filter could not check it. Read the label.' }));
    addBtn.disabled = c.banned || !(g > 0);
    amountNote.textContent = choices[choice].label === unit ? '' : `${round(g, 1)} ${unit}`;
  };

  const amountNote = h('span', { class: 'input-unit' });
  const qtyInput = h('input', { class: 'input', type: 'text', inputmode: 'decimal', value: qtyText, 'aria-label': 'Amount', onInput: (e) => { qtyText = e.target.value; paint(); } });
  const portionSelect = h('select', { class: 'select', 'aria-label': 'Unit', onChange: (e) => {
    const next = Number(e.target.value);
    // switching between a portion and plain weight: carry the same amount of food across
    const g = gramsNow();
    choice = next;
    const per = choices[choice].grams;
    if (g > 0) qtyText = String(per === 1 ? round(g, 0) : choices[choice].label === 'oz' ? round(gToOz(g), 1) : round(g / per, 2) || 1);
    qtyInput.value = qtyText;
    paint();
  } }, choices.map((c, i) => h('option', { value: String(i), selected: i === choice }, optionLabel(c, unit))));

  let star = isFavorite(ctx.state, food);
  const starBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': star ? 'Remove from favorites' : 'Add to favorites', 'aria-pressed': String(star),
    onClick: () => {
      star = toggleFavorite(ctx, food);
      starBtn.setAttribute('aria-pressed', String(star));
      starBtn.setAttribute('aria-label', star ? 'Remove from favorites' : 'Add to favorites');
      starBtn.classList.toggle('is-on', star);
      toast(star ? 'Added to favorites.' : 'Removed from favorites.');
    } }, icon('star'));
  if (star) starBtn.classList.add('is-on');

  let addBtn = { disabled: false };
  const sheet = openSheet({
    title: food.name,
    content: h('div', { class: 'stack' },
      h('div', { class: 'row spread' },
        h('p', { class: 'muted grow', text: [food.brand, foodLine(state, food), proteinPer100Kcal(food.per100) >= 8 ? 'high in protein' : null].filter(Boolean).join(' · ') }),
        starBtn),
      warn,
      h('div', { class: 'grid-2' }, field({ label: 'Amount' }, h('div', { class: 'input-row' }, qtyInput, amountNote)), field({ label: 'Unit' }, portionSelect)),
      field({ label: 'Meal' }, mealSelect(state, mealName, (m) => { mealName = m; paint(); })),
      preview,
      showMicros ? microLine : null,
      sourceNote(food)),
    actions: [
      { label: 'Cancel', kind: 'secondary', run: (close) => close() },
      { label: 'Add', kind: 'primary', run: (close) => {
        const g = gramsNow();
        if (!(g > 0) || g > 10000) { toast('Enter an amount.'); return; }
        if (check().banned) { toast('That food is blocked by your rules.'); return; }
        const c = choices[choice];
        const isPortion = c.label !== unit && c.label !== 'oz';
        const entry = makeEntry(food, { id: uid(), grams: g, meal: mealName, at: hhmm(ctx.now()), qty: isPortion ? num(qtyText) : null, portionLabel: isPortion ? c.label : null });
        ctx.update((s) => { writableDay(s, date).entries.push(entry); });
        close();
        toast(`Added to ${mealName.toLowerCase()}.`, { action: { label: 'Undo', run: () => ctx.update((s) => { const d = writableDay(s, date); d.entries = d.entries.filter((e) => e.id !== entry.id); }) } });
        if (onDone) onDone(entry);
      } },
    ],
  });
  addBtn = sheet.el.querySelector('.sheet-actions .btn-primary');
  paint();
  return sheet;
}

/**
 * The food sheet when numbers are off (ED-safe mode, health check not
 * answered, habits or hand-portion level): pick Small, Regular or Large and
 * the meal. Nothing to weigh or count. "Regular" is the food's usual serving
 * (what you had last time, else its first household portion), named in
 * household words when it has one. @science S9 J14
 */
export function plainServing(food) {
  if (Number.isFinite(food.lastGrams) && food.lastGrams > 0) {
    return { grams: food.lastGrams, label: food.lastPortion && food.lastQty === 1 ? food.lastPortion : null, last: true };
  }
  const p = (food.portions || [])[0];
  if (p && p.grams > 0) return { grams: p.grams, label: p.label, last: false };
  return { grams: food.liquid ? 240 : 100, label: null, last: false };
}

export function plainEntry(food, { size = 'regular', meal, at = null, id }) {
  const base = plainServing(food);
  const f = (SIZES.find((s) => s.value === size) || SIZES[1]).factor;
  const entry = makeEntry(food, { id, grams: Math.round(base.grams * f * 10) / 10, meal, at, portionLabel: base.label, qty: base.label ? f : null });
  entry.size = size;
  entry.baseGrams = base.grams;
  return entry;
}

function openPlainFoodSheet(ctx, food, { meal, date, onDone = null } = {}) {
  const state = ctx.state;
  let size = 'regular';
  let mealName = meal || food.lastMeal || state.prefs.meals.names[0];
  const base = plainServing(food);
  const check = () => checkFood(food, state.prefs.rules, mealName, activeMealRules(state.prefs.mealRules, date));
  const warn = h('div', {});
  let addBtn = { disabled: false };
  const paint = () => {
    const c = check();
    warn.replaceChildren();
    if (c.banned) warn.appendChild(banner({ tone: 'danger', title: 'Blocked by your food rules', text: `${describeReasons(c.reasons)}. Change your rules in More → Food rules if this is wrong.` }));
    else if (c.unverified || food.unverified) warn.appendChild(banner({ tone: 'warn', title: 'No ingredient list', text: 'This product has no ingredients on file, so your allergy filter could not check it. Read the label.' }));
    addBtn.disabled = c.banned;
  };
  const hint = base.last ? 'Regular is what you had last time.' : base.label ? `Regular is about ${base.label.replace(/^1\s+/, 'one ')}.` : 'Regular is a usual serving.';
  const sheet = openSheet({
    title: food.name,
    content: h('div', { class: 'stack' },
      food.brand ? h('p', { class: 'muted', text: food.brand }) : null,
      warn,
      h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'How much?' }),
        segmented({ label: 'How much', options: SIZES.map((s) => ({ label: s.label, value: s.value })), value: size, onChange: (v) => { size = v; } }),
        h('p', { class: 'field-hint', text: `${hint} A rough guess is fine.` })),
      field({ label: 'Meal' }, mealSelect(state, mealName, (m) => { mealName = m; paint(); }))),
    actions: [
      { label: 'Cancel', kind: 'secondary', run: (close) => close() },
      { label: 'Add', kind: 'primary', run: (close) => {
        if (check().banned) { toast('That food is blocked by your rules.'); return; }
        const entry = plainEntry(food, { id: uid(), size, meal: mealName, at: hhmm(ctx.now()) });
        ctx.update((s) => { writableDay(s, date).entries.push(entry); });
        close();
        toast(`Added to ${mealName.toLowerCase()}.`, { action: { label: 'Undo', run: () => ctx.update((s) => { const d = writableDay(s, date); d.entries = d.entries.filter((e) => e.id !== entry.id); }) } });
        if (onDone) onDone(entry);
      } },
    ],
  });
  addBtn = sheet.el.querySelector('.sheet-actions .btn-primary');
  paint();
  return sheet;
}

/** Log calories (and macros) without choosing a food. Since 2026-12-15 (rule
 * J18) the sheet estimates them by itself from "What was it?": as soon as the
 * words are typed (or arrive from a search), the numbers fill in, with a line
 * per food saying where each came from. A number the person typed is never
 * overwritten, and Add with empty fields waits for the estimate first.
 */
export function openQuickAdd(ctx, { meal, date, onDone = null, name = '' } = {}) {
  if (!numbersOn(ctx)) return openPlainQuickAdd(ctx, { meal, date, onDone, name });
  const state = ctx.state;
  const v = { name: String(name || ''), kcal: '', protein: '', carbs: '', fat: '' };
  const touched = new Set();
  const boxes = {};
  let mealName = meal || state.prefs.meals.names[0];
  const problem = h('p', { class: 'field-error', role: 'alert', hidden: true });
  const say = (msg) => { problem.textContent = msg; problem.hidden = false; };
  const unit = fmt.energyUnit(state);
  const toUnit = (kcal) => (unit === 'kJ' ? kcal * 4.184 : kcal);
  let sheetRef = null;
  let closed = false;
  // The estimate: the latest run, the words it was for, and its result.
  let seq = 0;
  let timer = null;
  let pending = null;
  let est = null;
  let estFor = '';
  const status = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const breakdown = h('div', { class: 'list' });
  const words = () => v.name.replace(/\s+/g, ' ').trim();

  const input = (key, placeholder, mode = 'decimal') => {
    const el = h('input', { class: 'input', type: 'text', inputmode: mode, placeholder, value: v[key], onInput: (e) => {
      v[key] = e.target.value;
      problem.hidden = true;
      if (key === 'name') { scheduleEstimate(); return; }
      noNumbers.hidden = true;
      if (e.target.value.trim() === '') touched.delete(key); else touched.add(key);
    } });
    boxes[key] = el;
    return el;
  };

  // Put the estimate in every field the person has not typed in.
  function fill(r) {
    const vals = { kcal: Math.round(toUnit(r.kcal)), protein: r.protein, carbs: r.carbs, fat: r.fat };
    for (const k of Object.keys(vals)) {
      if (touched.has(k)) continue;
      v[k] = r.kcal > 0 ? String(vals[k]) : '';
      if (boxes[k]) boxes[k].value = v[k];
    }
  }

  function paintEstimate(r) {
    if (r.blocked) {
      status.textContent = '';
      breakdown.replaceChildren(banner({ tone: 'info', text: r.blocked }));
      return;
    }
    status.textContent = r.parts.length
      ? `${r.line} Change any number you know.`
      : (r.line || 'No estimate for that. Type the numbers, or add it by name only.');
    const fromText = { table: 'food table', packaged: 'packaged food', ai: 'AI estimate', guess: 'closest match' };
    breakdown.replaceChildren(...r.parts.map((p) => h('div', { class: 'list-row' },
      h('span', { class: 'list-main' },
        h('span', { class: 'list-title', text: [p.amount, p.name].filter(Boolean).join(' ') }),
        h('span', { class: 'list-sub', text: `${fmt.energy(state, p.kcal)} · ${Math.round(p.protein)} g protein · ${fromText[p.from]}${p.food && p.from !== 'ai' ? `: ${p.food}` : ''}` })))));
  }

  function runEstimate() {
    clearTimeout(timer);
    const text = words();
    if (text.length < 3) { status.textContent = ''; breakdown.replaceChildren(); return Promise.resolve(null); }
    if (est && estFor === text) return Promise.resolve(est);
    if (pending && estFor === text) return pending;
    const mine = ++seq;
    estFor = text;
    status.textContent = 'Estimating calories and macros…';
    pending = import('./quick-estimate.js')
      .then((m) => m.estimateQuick(ctx, text))
      .catch(() => null)
      .then((r) => {
        if (mine !== seq || closed) return null;
        pending = null;
        est = r || { kcal: 0, protein: 0, carbs: 0, fat: 0, parts: [], missing: [], line: '' };
        if (!est.blocked) fill(est);
        paintEstimate(est);
        return est;
      });
    return pending;
  }
  // Typing: estimate once the words settle for a moment.
  function scheduleEstimate() {
    clearTimeout(timer);
    est = null;
    timer = setTimeout(runEstimate, 900);
  }

  // Shown when the estimate found nothing and the fields are empty.
  const byNameOnly = () => {
    const clean = words();
    const entry = quickEntry({ id: uid(), name: clean, kcal: 0, meal: mealName, at: hhmm(ctx.now()) });
    entry.size = 'regular';
    entry.byName = true;
    ctx.update((s) => { writableDay(s, date).entries.push(entry); });
    if (sheetRef && typeof sheetRef.close === 'function') sheetRef.close();
    toast(`Added ${clean} to ${mealName.toLowerCase()} with no calories.`, { action: { label: 'Undo', run: () => ctx.update((s) => { const d = writableDay(s, date); d.entries = d.entries.filter((e) => e.id !== entry.id); }) } });
    if (onDone) onDone(entry);
  };
  const pickFoods = () => {
    const text = words();
    if (sheetRef && typeof sheetRef.close === 'function') sheetRef.close();
    import('./describe-sheet.js').then((m) => m.openDescribe(ctx, { meal: mealName, date, text }));
  };
  const noNumbers = h('div', { class: 'stack', hidden: true, role: 'alert' },
    h('p', { class: 'field-error', text: 'No estimate for that, and no calories typed. Pick the foods one by one, or keep it by name only (it counts as 0 calories until you edit it).' }),
    h('div', { class: 'row btn-row' },
      h('button', { class: 'btn btn-primary grow', type: 'button', onClick: pickFoods }, icon('search', 18), 'Pick foods'),
      h('button', { class: 'btn btn-secondary grow', type: 'button', onClick: byNameOnly }, 'Add by name only')));

  function addNow(close) {
    const n = (k) => (v[k].trim() === '' ? 0 : num(String(v[k]).replace(/,/g, '')));
    const vals = { kcal: n('kcal'), protein: n('protein'), carbs: n('carbs'), fat: n('fat') };
    if (Object.values(vals).some((x) => !(x >= 0) || x > 40000)) { say('Use plain numbers, like 450.'); return; }
    if (!(vals.kcal > 0) && !(vals.protein + vals.carbs + vals.fat > 0)) {
      if (!words()) { say('Type what it was, or add calories or protein.'); return; }
      noNumbers.hidden = false;
      problem.hidden = true;
      return;
    }
    const kcal = unit === 'kJ' ? vals.kcal / 4.184 : vals.kcal;
    const entry = quickEntry({ id: uid(), name: words() || 'Quick add', kcal, protein: vals.protein, carbs: vals.carbs, fat: vals.fat, meal: mealName, at: hhmm(ctx.now()) });
    if (est && est.parts && est.parts.length && touched.size === 0) entry.source = 'estimate';
    ctx.update((s) => { writableDay(s, date).entries.push(entry); });
    close();
    toast(`Added to ${mealName.toLowerCase()}.`, { action: { label: 'Undo', run: () => ctx.update((s) => { const d = writableDay(s, date); d.entries = d.entries.filter((e) => e.id !== entry.id); }) } });
    if (onDone) onDone(entry);
  }

  const estimateBtn = h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: () => { est = null; if (words().length < 3) { say('Type what it was first.'); return; } runEstimate(); } }, icon('sparkle', 18), 'Estimate');
  sheetRef = openSheet({
    title: 'Quick add',
    onClose: () => { closed = true; clearTimeout(timer); },
    content: h('div', {},
      h('p', { class: 'muted', text: 'Say what you had and the numbers fill in by themselves. Type any number you know from a label to use it instead.' }),
      field({ label: 'What was it?' }, input('name', 'Chipotle chicken burrito bowl', 'text')),
      estimateBtn,
      status,
      breakdown,
      h('div', { class: 'grid-2' },
        field({ label: `Calories (${unit})` }, input('kcal', '550')),
        field({ label: 'Protein (g)' }, input('protein', '30')),
        field({ label: 'Carbs (g)' }, input('carbs', '')),
        field({ label: 'Fat (g)' }, input('fat', ''))),
      field({ label: 'Meal' }, mealSelect(state, mealName, (m) => { mealName = m; })),
      problem,
      noNumbers),
    actions: [
      { label: 'Cancel', kind: 'secondary', run: (close) => close() },
      { label: 'Add', kind: 'primary', run: (close) => {
        const empty = ['kcal', 'protein', 'carbs', 'fat'].every((k) => v[k].trim() === '');
        // Empty fields and words typed: finish the estimate first, then add with it.
        if (empty && words().length >= 3 && !(est && estFor === words())) {
          status.textContent = 'Estimating calories and macros…';
          runEstimate().then(() => { if (!closed) addNow(close); });
          return;
        }
        addNow(close);
      } },
    ],
  });
  if (words().length >= 3) runEstimate();
}

/**
 * Quick add when numbers are off: what it was, a plain size and the meal.
 * No calories, grams or macros are asked for or stored from a guess; the
 * entry is kept by name (energy 0), so it counts for regular eating without
 * adding a made-up number. @science S9
 */
function openPlainQuickAdd(ctx, { meal, date, onDone = null, name = '' } = {}) {
  const state = ctx.state;
  let text = name;
  let size = 'regular';
  let mealName = meal || state.prefs.meals.names[0];
  const problem = h('p', { class: 'field-error', role: 'alert', hidden: true });
  const box = h('input', { class: 'input', type: 'text', value: text, placeholder: 'Burrito bowl from the taco place', autocomplete: 'off', onInput: (e) => { text = e.target.value; problem.hidden = true; } });
  const sheet = openSheet({
    title: 'Quick add',
    content: h('div', { class: 'stack' },
      h('p', { class: 'muted', text: 'Just say what you had. No measuring.' }),
      field({ label: 'What was it?' }, box),
      h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'How much?' }),
        segmented({ label: 'How much', options: SIZES.map((s) => ({ label: s.label, value: s.value })), value: size, onChange: (v) => { size = v; } })),
      field({ label: 'Meal' }, mealSelect(state, mealName, (m) => { mealName = m; })),
      problem),
    actions: [
      { label: 'Cancel', kind: 'secondary', run: (close) => close() },
      { label: 'Add', kind: 'primary', run: (close) => {
        const clean = text.replace(/\s+/g, ' ').trim();
        if (clean.length < 2) { problem.textContent = 'Say what it was, in a word or two.'; problem.hidden = false; return; }
        const c = checkFood({ name: clean, brand: '', ingredients: '', categories: '' }, state.prefs.rules, mealName, activeMealRules(state.prefs.mealRules, date));
        if (c.banned) { problem.textContent = `That is on your food rules list: ${describeReasons(c.reasons)}.`; problem.hidden = false; return; }
        const entry = quickEntry({ id: uid(), name: clean, kcal: 0, meal: mealName, at: hhmm(ctx.now()) });
        entry.size = size;
        ctx.update((s) => { writableDay(s, date).entries.push(entry); });
        close();
        toast(`Added to ${mealName.toLowerCase()}.`, { action: { label: 'Undo', run: () => ctx.update((s) => { const d = writableDay(s, date); d.entries = d.entries.filter((e) => e.id !== entry.id); }) } });
        if (onDone) onDone(entry);
      } },
    ],
  });
  setTimeout(() => { try { box.focus(); } catch (e) { /* ignore */ } }, 50);
  return sheet;
}

/**
 * Create (or edit) a custom food. Values can be typed per 100 g or per
 * serving; a serving also becomes the food's default portion.
 *   opts: { food (to edit), prefill: { name, brand, code }, onSaved(food) }
 */
export function openCreateFood(ctx, { food = null, prefill = {}, onSaved = null } = {}) {
  const state = ctx.state;
  const v = {
    name: food ? food.name : prefill.name || '', brand: food ? food.brand : prefill.brand || '',
    basis: 'serving', servingLabel: food && food.portions[0] ? food.portions[0].label : '1 serving', servingGrams: food && food.portions[0] ? String(food.portions[0].grams) : '',
    kcal: '', protein: '', carbs: '', fat: '', fiber: '', liquid: food ? food.liquid : false,
  };
  if (food) {
    v.basis = '100';
    for (const k of ['kcal', 'protein', 'carbs', 'fat', 'fiber']) v[k] = Number.isFinite(food.per100[k]) ? String(food.per100[k]) : '';
  }
  const problem = h('p', { class: 'field-error', role: 'alert', hidden: true });
  const servingRow = h('div', { class: 'grid-2' });
  const text = (key, placeholder, mode = 'decimal') => h('input', { class: 'input', type: 'text', inputmode: mode, value: v[key], placeholder, onInput: (e) => { v[key] = e.target.value; } });
  const paintServing = () => {
    servingRow.replaceChildren(...(v.basis === 'serving'
      ? [field({ label: 'Serving name' }, text('servingLabel', '1 bar', 'text')), field({ label: `Serving weight (${v.liquid ? 'ml' : 'g'})` }, text('servingGrams', '45'))]
      : []));
  };
  paintServing();
  const unit = fmt.energyUnit(state);
  openSheet({
    title: food ? 'Edit food' : 'Create a food',
    content: h('div', {},
      field({ label: 'Name' }, text('name', 'Homemade granola', 'text')),
      field({ label: 'Brand (optional)' }, text('brand', '', 'text')),
      h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'Values are for' }),
        segmented({ label: 'Values are for', options: [{ label: 'One serving', value: 'serving' }, { label: '100 g / ml', value: '100' }], value: v.basis, onChange: (b) => { v.basis = b; paintServing(); } })),
      servingRow,
      h('div', { class: 'grid-2' },
        field({ label: `Calories (${unit})` }, text('kcal', '')),
        field({ label: 'Protein (g)' }, text('protein', '')),
        field({ label: 'Carbs (g)' }, text('carbs', '')),
        field({ label: 'Fat (g)' }, text('fat', '')),
        field({ label: 'Fiber (g), optional' }, text('fiber', ''))),
      problem),
    actions: [
      { label: 'Cancel', kind: 'secondary', run: (close) => close() },
      { label: 'Save', kind: 'primary', run: (close) => {
        const fail = (m) => { problem.textContent = m; problem.hidden = false; };
        const name = v.name.trim();
        if (name.length < 2) return fail('Give the food a name.');
        const vals = {};
        for (const k of ['kcal', 'protein', 'carbs', 'fat']) {
          const x = num(v[k]);
          if (!(x >= 0)) return fail('Fill in calories, protein, carbs and fat (0 is fine).');
          vals[k] = x;
        }
        if (unit === 'kJ') vals.kcal /= 4.184;
        const fiber = v.fiber.trim() === '' ? null : num(v.fiber);
        if (fiber !== null && !(fiber >= 0)) return fail('Fiber must be a number.');
        let factor = 1;
        const portions = [];
        if (v.basis === 'serving') {
          const g = num(v.servingGrams);
          if (!(g > 0 && g <= 5000)) return fail('Enter the weight of one serving.');
          factor = 100 / g;
          portions.push({ label: v.servingLabel.trim() || '1 serving', grams: g });
        }
        const per100 = { kcal: Math.round(vals.kcal * factor), protein: round(vals.protein * factor, 1), fat: round(vals.fat * factor, 1), carbs: round(vals.carbs * factor, 1) };
        if (fiber !== null) per100.fiber = round(fiber * factor, 1);
        if (per100.protein + per100.fat + per100.carbs > 105 || per100.kcal > 950) return fail('Those values add up to more than 100 g per 100 g. Check the serving weight.');
        const next = {
          id: food ? food.id : (prefill.code ? `off:${prefill.code}` : `custom:${uid()}`), name: name.slice(0, 120), brand: v.brand.trim().slice(0, 60), source: 'custom',
          per100, portions: portions.length ? portions : (food ? food.portions : []), liquid: !!v.liquid, ingredients: food ? food.ingredients : '', categories: food ? food.categories : '',
          yieldFactor: food ? food.yieldFactor : null, costPer100: food ? food.costPer100 : null,
        };
        const c = checkFood(next, state.prefs.rules);
        if (c.banned) return fail(`Blocked by your food rules: ${describeReasons(c.reasons)}.`);
        ctx.update((s) => {
          const i = s.foods.custom.findIndex((f) => f.id === next.id);
          if (i >= 0) s.foods.custom[i] = next; else s.foods.custom.push(next);
        });
        close();
        toast('Food saved.');
        if (onSaved) onSaved(next);
        return undefined;
      } },
    ],
  });
}
