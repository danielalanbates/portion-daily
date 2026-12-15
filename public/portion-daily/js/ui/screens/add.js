// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — Add food. One search box over three sources (your foods,
// common foods kept on the device, packaged foods from USDA label data and Open Food Facts), with
// recents, favorites and saved meals one tap away, plus barcode, quick add
// and create-a-food. Typing never re-renders the screen: only the result list
// is repainted, so the keyboard and caret stay put.

import { h, icon, cardTitle, banner, emptyState, openSheet, field, toast, stepper } from '../dom.js';
import { isDayKey } from '../../core/dates.js';
import { defaultDay, uid } from '../../core/schema.js';
import { recentFoods, rankRecents, mealForTime } from '../../engine/insights.js';
import { minutesNow } from '../../engine/derive.js';
import { filterFoods, checkFood, hasRules, activeMealRules } from '../../engine/rules.js';
import { HAND_PORTIONS } from '../../engine/habits.js';
import { loadGeneric, searchGeneric, searchMine, recentToFood, mergeResults, correctedQuery } from '../../data/foods.js';
import { openFoodSheet, openQuickAdd, openCreateFood, foodLine, numbersOn } from '../food-sheet.js';
import { nameWithMark, verifiedWord } from '../verified.js';
import { openDescribe, photoOffered } from '../describe-sheet.js';
import { cameraAvailable, startScanner } from '../scanner.js';
import * as fmt from '../fmt.js';
import { mealIdeasCard } from '../plan.js';
import { queryWords, coverage } from '../../data/packaged.js';
import { showMealOnReturn } from './today.js';

const TABS = [
  { id: 'recent', label: 'Recent' },
  { id: 'favorites', label: 'Favorites' },
  { id: 'mine', label: 'My foods' },
  { id: 'meals', label: 'Meals' },
];

let ui = { q: '', tab: 'recent', meal: null, date: null, packaged: { q: '', status: 'idle', results: [] }, timer: null };

function writableDay(state, date) {
  if (!state.days[date]) state.days[date] = defaultDay();
  return state.days[date];
}

/**
 * Food was added: go back to the day, at the meal it went into (the owner,
 * Dec 15 2026: "when I press add an item I should be returned back to the meal
 * I was adding an item to"). The toast with Undo travels along. `entry` may
 * name another meal than the screen's when it was changed in the sheet.
 */
function backToMeal(ctx, date, meal) {
  showMealOnReturn(meal);
  ctx.navigate(date === ctx.today() ? '/today' : `/today/${date}`, { replace: true });
}

function foodRow(ctx, food, { meal, date, onDone }) {
  const state = ctx.state;
  const sub = [food.brand, numbersOn(ctx) ? foodLine(state, food) : null].filter(Boolean).join(' · ');
  return h('button', { class: 'list-row', type: 'button', onClick: () => openFoodSheet(ctx, food, { meal, date, onDone }) },
    h('span', { class: 'list-main' },
      nameWithMark(food),
      h('span', { class: 'list-sub', text: sub }),
      food.unverified ? h('span', { class: 'list-sub', text: 'No ingredient list: check the label' }) : null,
      verifiedWord(food)),
    icon('plus', 20));
}

const SECTION_ICONS = { 'Recently logged': 'history', 'Favorites': 'star', 'My foods': 'edit', 'Saved meals': 'copy', 'Your foods': 'edit', 'Common foods': 'leaf', 'Found, but without label numbers': 'edit', 'Packaged foods': 'barcode' };

/** The "can't find it?" card under every search: log the typed words by Quick add, Describe or Create. */
function notFoundCard(ctx, q, { nothing, meal, date, target, done }) {
  const numbers = numbersOn(ctx);
  const label = q.length > 28 ? `${q.slice(0, 27)}…` : q;
  return h('section', { class: 'card stack' },
    h('p', { class: 'list-title', text: nothing ? `Nothing found for "${q}"` : 'Can\'t find it?' }),
    h('p', { class: 'muted small', text: numbers ? 'Log it now with your best guess, let the coach estimate it from your words, or save it as your own food.' : 'Log it by name and size. No measuring needed.' }),
    h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: () => openQuickAdd(ctx, { meal, date, name: q, onDone: done }) }, icon('bolt', 18), `Quick add "${label}"`),
    numbers ? h('div', { class: 'row btn-row' },
      h('button', { class: 'btn btn-secondary grow', type: 'button', onClick: () => openDescribe(ctx, { meal, date, text: q, onDone: (list, m) => done({ meal: m }) }) }, icon('sparkle', 18), 'Estimate it'),
      h('button', { class: 'btn btn-secondary grow', type: 'button', onClick: () => openCreateFood(ctx, { prefill: { name: q }, onSaved: (f) => openFoodSheet(ctx, f, target()) }) }, icon('edit', 18), 'Create food')) : null);
}

function section(title, rows, note = null) {
  if (!rows.length && !note) return null;
  return h('section', { class: 'card' },
    cardTitle(title, SECTION_ICONS[title]),
    rows.length ? h('div', { class: 'list' }, rows) : null,
    note ? h('p', { class: 'muted small', text: note }) : null);
}

function barcodeSheet(ctx, { meal, date, onDone = null }) {
  const state = ctx.state;
  let scanner = null;
  const status = h('p', { class: 'muted', 'aria-live': 'polite' });
  const view = h('div', { class: 'scanner-view' });
  const input = h('input', { class: 'input', type: 'text', inputmode: 'numeric', placeholder: '0 12345 67890 5', 'aria-label': 'Barcode number', autocomplete: 'off' });

  const lookup = async (code) => {
    const digits = String(code).replace(/\D/g, '');
    if (digits.length < 6 || digits.length > 14) { status.textContent = 'A barcode has 8 to 14 digits.'; return; }
    status.textContent = `Looking up ${digits}…`;
    let food = null;
    try {
      food = await ctx.api.lookupBarcode(digits);
    } catch (e) {
      status.textContent = numbersOn(ctx) ? 'No connection. You can create the food by hand instead.' : 'No connection. Use Quick add to log it by name instead.';
      return;
    }
    if (!food) {
      status.textContent = 'That product is not in the food databases yet.';
      sheet.close();
      if (!numbersOn(ctx)) { openQuickAdd(ctx, { meal, date, onDone }); toast('Product not found. Say what it was instead.'); return; }
      openCreateFood(ctx, { prefill: { code: digits }, onSaved: (f) => openFoodSheet(ctx, f, { meal, date, onDone }) });
      toast('Product not found. Add it from the label.');
      return;
    }
    const check = checkFood(food, state.prefs.rules, meal, activeMealRules(state.prefs.mealRules, date));
    sheet.close();
    openFoodSheet(ctx, check.unverified ? { ...food, unverified: true } : food, { meal, date, onDone });
  };

  const sheet = openSheet({
    title: 'Scan a barcode',
    onClose: () => { if (scanner) scanner.stop(); },
    content: h('div', { class: 'stack' },
      view,
      cameraAvailable()
        ? h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: async (e) => {
            e.currentTarget.disabled = true;
            status.textContent = 'Point the camera at the barcode.';
            try {
              scanner = await startScanner(view, (code) => { scanner = null; lookup(code); });
            } catch (err) {
              status.textContent = 'The camera is not available here. Type the number under the barcode instead.';
            }
          } }, icon('camera', 18), 'Use the camera')
        : null,
      field({ label: 'Or type the number under the barcode' }, input),
      h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: () => lookup(input.value) }, 'Look up'),
      status),
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lookup(input.value); } });
}

function addSavedMeal(ctx, saved, { meal, date, onDone = null }) {
  const state = ctx.state;
  const ok = [];
  let blocked = 0;
  for (const item of saved.items) {
    const check = checkFood({ name: item.name, brand: item.brand, ingredients: '', categories: '', source: item.source }, state.prefs.rules, meal, activeMealRules(state.prefs.mealRules, date));
    if (check.banned) blocked += 1; else ok.push(item);
  }
  if (!ok.length) { toast('Every item in that meal is blocked by your food rules.'); return; }
  const ids = [];
  ctx.update((s) => {
    const day = writableDay(s, date);
    for (const item of ok) { const id = uid(); ids.push(id); day.entries.push({ ...item, id, meal, at: null }); }
  });
  toast(`Added ${ok.length} ${ok.length === 1 ? 'item' : 'items'} to ${meal.toLowerCase()}${blocked ? `; ${blocked} blocked by your rules` : ''}.`, {
    action: { label: 'Undo', run: () => ctx.update((s) => { const day = writableDay(s, date); day.entries = day.entries.filter((e) => !ids.includes(e.id)); }) },
  });
  if (onDone) onDone({ meal });
}

function portionsCard(ctx, date) {
  const state = ctx.state;
  const day = state.days[date] || defaultDay();
  return h('section', { class: 'card stack' },
    cardTitle('Log by hand portions', 'hand'),
    HAND_PORTIONS.map((p) => h('div', { class: 'row spread' },
      h('div', { class: 'grow' }, h('p', { class: 'list-title', text: p.label }), h('p', { class: 'list-sub', text: p.hint })),
      stepper({ label: `${p.label} portions`, value: day.portions[p.key], min: 0, max: 30, onChange: (v) => ctx.update((s) => { writableDay(s, date).portions[p.key] = v; }, { reason: 'quiet' }) }))));
}

function render(ctx, params, query) {
  const state = ctx.state;
  const today = ctx.today();
  const date = isDayKey(query.date) ? query.date : today;
  const names = state.prefs.meals.names;
  if (ui.date !== date || !ui.meal || query.meal !== ui.queryMeal) {
    ui.meal = names.includes(query.meal) ? query.meal : mealForTime(names, state.prefs.meals.times, minutesNow(ctx.now()));
    ui.queryMeal = query.meal;
    ui.date = date;
  }
  if (!names.includes(ui.meal)) ui.meal = names[0];
  // The coach links here with a search already filled in (#/add?q=banana).
  if (typeof query.q === 'string' && query.q && query.q !== ui.queryQ) ui.q = query.q.slice(0, 80);
  ui.queryQ = query.q || null;
  // Every way of adding from this screen ends back on the day, at the meal.
  const done = (entry) => backToMeal(ctx, date, (entry && entry.meal) || ui.meal);
  const target = () => ({ meal: ui.meal, date, onDone: done });
  const recents = recentFoods(state.days, today, 45, 60);
  const rules = state.prefs.rules;
  const results = h('div', { class: 'stack', id: 'add-results' });

  const paint = () => {
    const q = ui.q.trim();
    const nodes = [];
    if (!q) {
      // The coach's ready meals for the chosen meal come first (ui/plan.js).
      nodes.push(mealIdeasCard(ctx, date, ui.meal, done));
      const tabs = h('div', { class: 'chat-suggest', role: 'tablist', 'aria-label': 'Food lists' }, TABS.map((t) => h('button', {
        class: 'chip-btn', type: 'button', role: 'tab', 'aria-selected': String(ui.tab === t.id), 'aria-pressed': String(ui.tab === t.id),
        onClick: () => { ui.tab = t.id; paint(); },
      }, t.label)));
      nodes.push(tabs);
      if (ui.tab === 'recent') {
        // Most likely first: what you usually have at this meal and this time of day (rankRecents).
        const ranked = rankRecents(recents, { meal: ui.meal, minutes: minutesNow(ctx.now()), today });
        const { allowed } = filterFoods(ranked.map(recentToFood), rules);
        nodes.push(allowed.length
          ? section(`Likely for ${ui.meal.toLowerCase()}`, allowed.slice(0, 30).map((f) => foodRow(ctx, f, target())))
          : h('section', { class: 'card' }, emptyState({ iconName: 'history', title: 'Nothing logged yet', text: numbersOn(ctx) ? 'Search above, describe or snap what you ate, scan a barcode or use quick add. Foods you log show up here for one-tap logging.' : 'Search above, describe what you ate, or use quick add to log it by name. Foods you log show up here for one-tap logging.' })));
      } else if (ui.tab === 'favorites') {
        const fav = new Set(state.foods.favorites);
        const { allowed } = filterFoods([...state.foods.custom, ...state.foods.recipes].filter((f) => fav.has(f.id)), rules);
        nodes.push(allowed.length
          ? section('Favorites', allowed.map((f) => foodRow(ctx, f, target())))
          : h('section', { class: 'card' }, emptyState({ iconName: 'star', title: 'No favorites yet', text: 'Tap the star on any food to keep it here.' })));
      } else if (ui.tab === 'mine') {
        const { allowed, hidden } = filterFoods([...state.foods.custom, ...state.foods.recipes], rules);
        nodes.push(allowed.length
          ? section('My foods', allowed.map((f) => foodRow(ctx, f, target())), hidden ? `${hidden} hidden by your food rules.` : null)
          : h('section', { class: 'card' }, emptyState({ iconName: 'utensils', title: 'No foods of your own yet', text: numbersOn(ctx) ? 'Create a food from a label or a recipe and it will be here.' : 'Foods you star show up under Favorites.', action: numbersOn(ctx) ? { label: 'Create a food', run: () => openCreateFood(ctx, { onSaved: () => { ui.tab = 'mine'; ctx.refresh({ force: true }); } }) } : null })));
      } else {
        const meals = state.foods.savedMeals;
        nodes.push(meals.length
          ? section('Saved meals', meals.map((m) => h('button', { class: 'list-row', type: 'button', onClick: () => addSavedMeal(ctx, m, target()) },
              h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: m.name }), h('span', { class: 'list-sub', text: m.items.map((i) => i.name).join(', ') })),
              icon('plus', 20))))
          : h('section', { class: 'card' }, emptyState({ iconName: 'copy', title: 'No saved meals yet', text: 'On the Today screen, open a meal\'s menu and choose "Save as a meal".' })));
      }
    } else {
      const mine = filterFoods(searchMine(state, recents, q), rules);
      const generic = filterFoods(searchGeneric(q, 20), rules);
      const packagedReady = ui.packaged.q === q && ui.packaged.status === 'done';
      const packaged = packagedReady ? filterFoods(ui.packaged.results, rules) : { allowed: [], hidden: 0 };
      const mineIds = new Set(mine.allowed.map((f) => f.id).filter(Boolean));
      const common = generic.allowed.filter((f) => !mineIds.has(f.id));
      const brand = mergeResults(packaged.allowed).filter((f) => !mineIds.has(f.id));
      const hidden = mine.hidden + generic.hidden + packaged.hidden;
      nodes.push(section('Your foods', mine.allowed.slice(0, 8).map((f) => foodRow(ctx, f, target()))));
      // A brand search ("Ben & Jerry's phish food") matches only part of any
      // common food, so when a packaged product covers more of the typed
      // words, packaged foods go first.
      const qWords = queryWords(q);
      const best = (list, words = qWords) => list.slice(0, 5).reduce((m, f) => Math.max(m, coverage(f, words)), 0);
      // A typo ("bananna") is fixed for common foods; say which words were used.
      // When a common food then covers every fixed word, the common foods go
      // first: packaged names that share the typo ("Bananna Peppers") are not
      // what was meant. A brand word is not a typo, though: "jerry" was
      // "fixed" to "berry" (Dec 14 2026), so when the common foods cover the
      // fixed words only in part, the packaged foods that cover the words as
      // typed still go first.
      const fixed = common.length ? correctedQuery(q) : null;
      const commonBest = best(common, fixed ? queryWords(fixed) : qWords);
      const fixTrusted = !!fixed && commonBest >= 0.99;
      // While packaged foods load, a common list that covers the words only in
      // part ("Uncle Bens" rice for a Ben & Jerry's pint) waits below them.
      const packagedPending = q.length >= 3 && !packagedReady && !['offline', 'down'].includes(ui.packaged.status);
      const packagedFirst = !fixTrusted && (brand.length > 0 ? best(brand) > commonBest : packagedPending && commonBest < 0.99);
      const commonNode = section('Common foods', common.slice(0, 12).map((f) => foodRow(ctx, f, target())), fixTrusted ? `Showing common foods for "${fixed}".` : null);
      if (!packagedFirst) nodes.push(commonNode);
      let note = null;
      if (q.length < 3) note = 'Type three letters or more to search packaged foods.';
      else if (ui.packaged.q !== q || ui.packaged.status === 'loading') note = 'Searching packaged foods…';
      else if (ui.packaged.status === 'offline') note = 'Packaged-food search needs a connection. Your own foods and common foods work offline.';
      else if (ui.packaged.status === 'down') note = 'The packaged-food database is not answering right now. Press Search on the keyboard to try again, or use Quick add below.';
      else if (!brand.length) note = 'No packaged foods matched.';
      // The exact product can be in the database with no label numbers (the
      // non-dairy Phish Food pint, Dec 2026): offer to add it from the label.
      // It goes above the packaged list when it matches the typed words better.
      const known = new Set([...brand, ...mine.allowed].map((f) => f.code || String(f.id || '').replace(/^off:/, '')).filter(Boolean));
      const bare = packagedReady ? ctx.api.packagedNoLabel(q).filter((b) => !b.code || !known.has(b.code)) : [];
      const bareFirst = bare.length > 0 && (bare[0].cover || 0) > best(brand);
      const packagedNode = section('Packaged foods', brand.slice(0, 20).map((f) => foodRow(ctx, f, target())), note);
      if (!bareFirst) nodes.push(packagedNode);
      if (bare.length) {
        nodes.push(section('Found, but without label numbers', bare.map((b) => h('button', {
          class: 'list-row', type: 'button', 'aria-label': `Add ${b.name} from the label`,
          onClick: () => (numbersOn(ctx)
            ? openCreateFood(ctx, { prefill: { name: b.name, brand: b.brand, code: b.code }, onSaved: (f) => openFoodSheet(ctx, f, target()) })
            : openQuickAdd(ctx, { name: b.name, meal: ui.meal, date, onDone: done })),
        },
        h('span', { class: 'list-main' },
          h('span', { class: 'list-title', text: b.name }),
          h('span', { class: 'list-sub', text: [b.brand, numbersOn(ctx) ? 'Add the numbers from the label once' : 'Tap to log it'].filter(Boolean).join(' · ') })),
        icon('edit', 20)))));
      }
      if (bareFirst) nodes.push(packagedNode);
      if (packagedFirst) nodes.push(commonNode);
      if (hidden) nodes.push(h('p', { class: 'muted small center', text: `${hidden} ${hidden === 1 ? 'result' : 'results'} hidden by your food rules.` }));
      // Whatever the search found, the typed words can always be logged in one tap.
      const nothing = !mine.allowed.length && !common.length && !brand.length && (packagedReady || ['offline', 'down'].includes(ui.packaged.status));
      nodes.push(notFoundCard(ctx, q, { nothing, meal: ui.meal, date, target, done }));
    }
    results.replaceChildren(...nodes.filter(Boolean));
  };

  const searchPackaged = (q) => {
    if (q.length < 3) return;
    ui.packaged = { q, status: 'loading', results: [] };
    ctx.api.searchPackaged(q).then((list) => {
      // Nothing for the words as typed: try once more with a typo fixed
      // ("starbuks latte" -> starbucks latte).
      const fixed = list.length ? null : correctedQuery(q);
      return fixed && fixed !== q ? ctx.api.searchPackaged(fixed).catch(() => list) : list;
    }).then((list) => {
      if (ui.q.trim() !== q) return;
      ui.packaged = { q, status: 'done', results: list };
      paint();
    }).catch((e) => {
      if (ui.q.trim() !== q) return;
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      ui.packaged = { q, status: offline ? 'offline' : 'down', results: [] };
      paint();
    });
  };

  const input = h('input', {
    class: 'input', type: 'search', id: 'food-search', value: ui.q, placeholder: 'Search foods', autocomplete: 'off', enterkeyhint: 'search', 'aria-label': 'Search foods',
    onInput: (e) => {
      ui.q = e.target.value;
      paint();
      clearTimeout(ui.timer);
      const q = ui.q.trim();
      ui.timer = setTimeout(() => searchPackaged(q), 450);
    },
    onKeydown: (e) => { if (e.key === 'Enter') { clearTimeout(ui.timer); searchPackaged(ui.q.trim()); e.target.blur(); } },
  });

  // The common-foods table loads once, in the background; repaint when it lands.
  loadGeneric().then((ok) => { if (ok && document.contains(results)) paint(); });
  // A search filled in by a link (the coach, or Describe's "Other matches")
  // starts the packaged-food search too, not only typing does.
  if (ui.q.trim().length >= 3 && ui.packaged.q !== ui.q.trim()) searchPackaged(ui.q.trim());
  paint();

  const mealPicker = h('select', { class: 'select', 'aria-label': 'Meal to add to', onChange: (e) => { ui.meal = e.target.value; paint(); } },
    names.map((m) => h('option', { value: m, selected: m === ui.meal }, m)));

  return h('div', { class: 'stack', dataset: { screen: 'add' } },
    h('div', { class: 'row' },
      h('div', { class: 'grow' }, mealPicker),
      date !== today ? h('span', { class: 'badge badge-muted', text: fmt.dayLabel(date, today) }) : null),
    h('div', { class: 'search' }, icon('search', 18), input),
    h('div', { class: 'row btn-row' },
      h('button', { class: 'btn btn-secondary grow', type: 'button', onClick: () => openDescribe(ctx, { meal: ui.meal, date, onDone: (list, m) => done({ meal: m }) }) }, icon('sparkle', 18), 'Describe'),
      photoOffered(ctx.derived().safety) ? h('button', { class: 'btn btn-secondary grow', type: 'button', onClick: () => openDescribe(ctx, { meal: ui.meal, date, photo: true, onDone: (list, m) => done({ meal: m }) }) }, icon('camera', 18), 'Photo') : null,
      h('button', { class: 'btn btn-secondary grow', type: 'button', onClick: () => barcodeSheet(ctx, { meal: ui.meal, date, onDone: done }) }, icon('barcode', 18), 'Scan'),
      h('button', { class: 'btn btn-secondary grow', type: 'button', onClick: () => openQuickAdd(ctx, { meal: ui.meal, date, onDone: done }) }, icon('bolt', 18), 'Quick add'),
      // Creating a food means typing its label values, so it is offered only while numbers are on.
      numbersOn(ctx) ? h('button', { class: 'btn btn-secondary grow', type: 'button', onClick: () => openCreateFood(ctx, { onSaved: (f) => openFoodSheet(ctx, f, target()) }) }, icon('edit', 18), 'Create') : null),
    hasRules(rules, state.prefs.mealRules) ? banner({ tone: 'info', text: 'Your food rules are on. They lower the chance of logging a food you avoid, but they cannot see cross-contamination or a missing ingredient list. If you have an allergy, always read the label.' }) : null,
    state.prefs.trackingMode === 'portions' ? portionsCard(ctx, date) : null,
    results);
}

export function register(define) {
  // Leaving the screen ends the search: coming back starts from recents, not from an old query.
  define('/add', { title: 'Add food', tab: 'add', render, leave: () => { clearTimeout(ui.timer); ui.q = ''; ui.queryQ = null; ui.packaged = { q: '', status: 'idle', results: [] }; } });
}
