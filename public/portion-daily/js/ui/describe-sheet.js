// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — "Describe what you ate" sheet (rule J12 in SCIENCE.md).
//
// The person types a sentence; the app splits it into foods (on the device,
// or with the cloud helper when it is on), matches each one to the app's own
// food database, and shows a list to check. Nothing is logged until they tap
// Log. Calories always come from the database, never from a model.
//
// "Snap a photo" (rule J13) uses the same list: a vision model on our server
// names the foods it sees, the names land in the text box (so a wrong word can
// be fixed and searched again), and each is matched to the database the same way.

import { h, openSheet, field, banner, toast, icon } from './dom.js';
import { uid, defaultDay } from '../core/schema.js';
import { hhmm } from '../core/dates.js';
import { makeEntry, entryTotals } from '../engine/nutrition.js';
import { filterFoods } from '../engine/rules.js';
import { recentFoods } from '../engine/insights.js';
import { MAX_TEXT, STOP_CATEGORIES, parseLocal, cleanItems, amountToGrams, pickFood, sureMatch, searchTermFor, withDefaultAmount, itemsToText } from '../engine/describe.js';
import { queryWords, coverage } from '../data/packaged.js';
import { loadGeneric, searchGeneric, searchMine, genericByNames } from '../data/foods.js';
import { gate } from '../coach/gate.js';
import { applyEffects } from '../coach/chat.js';
import { openFoodSheet, openQuickAdd, openCreateFood, numbersOn } from './food-sheet.js';
import * as fmt from './fmt.js';

const CLOUD_WAIT_MS = 12000;
const PHOTO_WAIT_MS = 25000;
/** Longest side of the photo sent to the server. Enough to tell rice from pasta; small enough to send fast. */
const PHOTO_MAX_PX = 768;

function writableDay(state, date) {
  if (!state.days[date]) state.days[date] = defaultDay();
  return state.days[date];
}

/** May the cloud helper be asked? Same switch and safety checks as the coach (brain.js). */
export function cloudAllowed(state, safety) {
  return !!state.prefs.coach.cloudAI && (!safety || (safety.allow.cloudAI !== false && safety.mode !== 'unscreened'));
}

/** May the photo button show at all? Hidden when the health check turns the cloud off; shown (with a hint) when only the switch is off. */
export function photoOffered(safety) {
  // Shown when the health check is still to do, so the feature can be found;
  // the tap then explains that the check comes first (cloud helpers stay off
  // until it is answered, rule S3). Hidden only where safety turns cloud off.
  return !safety || safety.mode === 'unscreened' || safety.allow.cloudAI !== false;
}

/** Shrink a camera photo to a small JPEG data URL (rule J13). Rejects when the browser cannot read it. */
export async function shrinkPhoto(file, maxPx = PHOTO_MAX_PX) {
  let src;
  let cleanup = () => {};
  try {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' });
    cleanup = () => src.close && src.close();
  } catch (e) {
    const url = URL.createObjectURL(file);
    cleanup = () => URL.revokeObjectURL(url);
    src = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('unreadable'));
      img.src = url;
    });
  }
  try {
    const w0 = src.width || src.naturalWidth;
    const h0 = src.height || src.naturalHeight;
    if (!w0 || !h0) throw new Error('unreadable');
    const scale = Math.min(1, maxPx / Math.max(w0, h0));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w0 * scale));
    canvas.height = Math.max(1, Math.round(h0 * scale));
    canvas.getContext('2d').drawImage(src, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.7);
  } finally {
    cleanup();
  }
}

/** Show calories in the list? Same switch as every other screen (fmt.numbersShown). */
function showsNumbers(state, safety) {
  return fmt.numbersShown(state, safety);
}

/** Match parsed items to foods. Returns rows { item, food, grams, label, guess, hiddenByRules }. */
export function matchItems(state, items, today) {
  const recents = recentFoods(state.days, today, 45, 60);
  const rules = state.prefs.rules;
  return items.map((raw) => {
    const item = withDefaultAmount(raw);
    const term = searchTermFor(item.food);
    const mine = filterFoods(searchMine(state, recents, item.food, 5), rules);
    const generic = filterFoods(term !== item.food ? [...genericByNames([term]), ...searchGeneric(item.food, 4)] : searchGeneric(item.food, 5), rules);
    const food = pickFood(item.food, mine.allowed, generic.allowed);
    if (!food) return { item, food: null, sure: false, hiddenByRules: mine.hidden.length + generic.hidden.length > 0 };
    return { item, food, sure: sureMatch(item.food, food), ...amountToGrams(food, item.amount, item.unit) };
  });
}

/** How much of a described item a packaged product must cover to be offered in its place. */
export const PACKAGED_MIN_COVER = 0.6;

/**
 * Rows without a sure match (a brand, a product name, a word the common-food
 * table lacks) are looked up in the packaged-food database. A product that
 * covers most of the words replaces the guess; otherwise the row is left with
 * no food, so the person logs it as typed instead of logging a wrong food.
 * Never throws: with no connection the rows come back without a guess.
 */
export async function improveWithPackaged(ctx, rows, { timeout = 9000 } = {}) {
  const rules = ctx.state.prefs.rules;
  const todo = rows.filter((r) => !r.sure).slice(0, 6);
  await Promise.all(todo.map(async (r) => {
    let best = null;
    let bare = null;
    try {
      const list = filterFoods(await ctx.api.searchPackaged(r.item.food, 1, { timeout }), rules).allowed;
      const q = queryWords(r.item.food);
      const top = list[0];
      if (top && coverage(top, q) >= PACKAGED_MIN_COVER) best = top;
      // The exact product found without label numbers beats a near miss with
      // numbers: the non-dairy Phish Food pint is not the dairy one (Dec 14 2026).
      const found = (ctx.api.packagedNoLabel ? ctx.api.packagedNoLabel(r.item.food) : [])[0];
      if (found && (found.cover || 0) >= PACKAGED_MIN_COVER && (!best || (found.cover || 0) > coverage(best, q))) { bare = found; best = null; }
    } catch (e) { /* offline: no packaged guess */ }
    if (best) Object.assign(r, { food: best, packaged: true, sure: false, ...amountToGrams(best, r.item.amount, r.item.unit) });
    else if (r.food || bare) Object.assign(r, { food: null, unsure: true });
    if (bare) r.noLabel = bare;
  }));
  return rows;
}

/**
 * Open the sheet.
 *   opts: { meal, date }
 */
export function openDescribe(ctx, { meal, date, photo = false, text: startText = '', onDone = null } = {}) {
  const state = ctx.state;
  const mealName = meal || state.prefs.meals.names[0];
  const day = date || ctx.today();
  let text = String(startText || '').slice(0, MAX_TEXT);
  let rows = [];
  let busy = false;

  const box = h('textarea', {
    class: 'textarea', rows: '3', maxlength: String(MAX_TEXT),
    placeholder: '2 eggs, a slice of toast and a cup of coffee with milk',
    'aria-label': 'What did you eat?',
    onInput: (e) => { text = e.target.value; },
  });
  box.value = text;
  const note = h('div', {});
  const list = h('div', { class: 'list' });
  const logBtn = h('button', { class: 'btn btn-primary btn-block', type: 'button', hidden: true, onClick: () => logAll() });
  const findBtn = h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: () => find() }, icon('sparkle', 18), 'Find foods');

  const d = ctx.derived();
  const numbers = showsNumbers(state, d.safety);
  const cloud = cloudAllowed(state, d.safety);
  const offerPhoto = photoOffered(d.safety);

  const preview = h('div', {});
  const picker = h('input', {
    type: 'file', accept: 'image/*', capture: 'environment', hidden: true, 'aria-hidden': 'true', tabindex: '-1',
    onChange: (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) readPhoto(f); },
  });
  const photoBtn = offerPhoto ? h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: () => pickPhoto() }, icon('camera', 18), 'Snap a photo instead') : null;

  function pickPhoto() {
    if (busy) return;
    if (d.safety && d.safety.mode === 'unscreened') {
      note.replaceChildren(banner({ tone: 'info', text: 'Reading photos turns on after the short health check. Answer it in More → Health check, or type what you ate.' }));
      return;
    }
    if (!cloud) {
      note.replaceChildren(banner({ tone: 'info', text: 'Reading photos uses the cloud helper, which is off. Turn it on in More → Coach, or type what you ate.' }));
      return;
    }
    picker.click();
  }

  async function readPhoto(file) {
    if (busy) return;
    busy = true;
    findBtn.disabled = true;
    if (photoBtn) { photoBtn.disabled = true; photoBtn.lastChild.textContent = 'Reading the photo…'; }
    note.replaceChildren();
    rows = [];
    paint();
    try {
      let image;
      try {
        image = await shrinkPhoto(file);
      } catch (e) {
        note.replaceChildren(banner({ tone: 'info', text: 'I could not open that picture. Try another photo, or type what you ate.' }));
        return;
      }
      preview.replaceChildren(h('img', { src: image, alt: 'Your meal photo', style: { width: '100%', maxHeight: '14rem', objectFit: 'cover', borderRadius: '0.75rem' } }));
      const [res] = await Promise.all([
        ctx.api.photoCloud(state.meta.deviceId, image, PHOTO_WAIT_MS).catch(() => null),
        loadGeneric(),
      ]);
      const items = cleanItems(res && res.items);
      if (!items.length) {
        const limit = res && (res.reason === 'device-limit' || res.reason === 'daily-limit');
        const empty = res && Array.isArray(res.items);
        note.replaceChildren(banner({ tone: 'info', text: limit
          ? 'That is all the photo reading for today. Type what you ate and I will find it.'
          : empty ? 'I could not see any food in that photo. Try a closer shot, or type what you ate.'
            : 'I could not read the photo just now. Type what you ate and I will find it.' }));
        return;
      }
      text = itemsToText(items);
      box.value = text;
      rows = matchItems(ctx.state, items, ctx.today());
      await lookUpUnsure();
      note.replaceChildren(h('p', { class: 'muted small', text: numbers ? 'Read from your photo. Amounts are guesses: tap a food to fix it, × to drop it, or edit the words above and tap Find foods.' : 'Read from your photo. Tap a food to change it, × to drop it, or edit the words above and tap Find foods.' }));
    } finally {
      busy = false;
      findBtn.disabled = false;
      if (photoBtn) { photoBtn.disabled = false; photoBtn.lastChild.textContent = 'Snap a photo instead'; }
    }
  }

  // Brand and product names: show the rows at once, then fill in packaged matches.
  async function lookUpUnsure() {
    const unsure = rows.filter((r) => !r.sure);
    if (unsure.length && ctx.api && ctx.api.searchPackaged) {
      for (const r of unsure) { r.looking = true; r.guessFood = r.food; r.food = null; }
      paint();
      await improveWithPackaged(ctx, rows);
      for (const r of unsure) delete r.looking;
    }
    paint();
  }

  function paint() {
    list.replaceChildren(...rows.map((r, i) => row(r, i)));
    const ready = rows.filter((r) => r.food);
    logBtn.hidden = !ready.length;
    logBtn.textContent = `Log ${ready.length} ${ready.length === 1 ? 'food' : 'foods'} to ${mealName.toLowerCase()}`;
  }

  function row(r, i) {
    const remove = h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Remove ${r.food ? r.food.name : r.item.food}`, onClick: () => { rows.splice(i, 1); paint(); } }, icon('close', 18));
    // Log the words as typed (Quick add, name prefilled) when no food fits.
    const asTyped = (label) => h('button', {
      class: 'btn btn-ghost btn-small', type: 'button', style: { alignSelf: 'flex-start' },
      onClick: () => openQuickAdd(ctx, { meal: mealName, date: day, name: r.item.food, onDone: () => { const k = rows.indexOf(r); if (k >= 0) rows.splice(k, 1); paint(); } }),
    }, label);
    if (!r.food) {
      return h('div', { class: 'list-row' },
        h('span', { class: 'list-main' },
          h('span', { class: 'list-title', text: r.item.food }),
          h('span', { class: 'list-sub', text: r.hiddenByRules ? 'Hidden by your food rules.' : r.looking ? 'Looking for it in packaged foods…'
            : r.noLabel ? `Found ${[r.noLabel.name, r.noLabel.brand].filter(Boolean).join(' · ')}, but without label numbers.` : 'No sure match.' }),
          r.hiddenByRules || r.looking ? null : h('span', { class: 'row', style: { gap: '0.25rem', flexWrap: 'wrap' } },
            // Add it from the label once (Create food, prefilled); it is then one of their foods.
            r.noLabel && numbersOn(ctx) ? h('button', {
              class: 'btn btn-small', type: 'button',
              onClick: () => openCreateFood(ctx, {
                prefill: { name: r.noLabel.name, brand: r.noLabel.brand, code: r.noLabel.code },
                onSaved: (f) => { Object.assign(r, { food: f, sure: true, noLabel: null, ...amountToGrams(f, r.item.amount, r.item.unit) }); paint(); },
              }),
            }, 'Add from label') : null,
            asTyped(`Log "${r.item.food}" as typed`),
            // The search screen, filled in, shows every match and the
            // products found without label numbers.
            h('button', {
              class: 'btn btn-ghost btn-small', type: 'button',
              onClick: () => { closeSheet(); ctx.navigate(`/add?meal=${encodeURIComponent(mealName)}&q=${encodeURIComponent(r.item.food.slice(0, 80))}`); },
            }, 'Search for it'))),
        remove);
    }
    const kcal = numbers ? entryTotals({ per100: r.food.per100, grams: r.grams }).kcal : null;
    const label = numbers || !/\d\s*(g|ml|oz)\b/i.test(r.label || '') ? r.label : null;
    const detail = [label, numbers ? fmt.energy(state, kcal) : null].filter(Boolean).join(' · ');
    const open = h('button', {
      class: 'list-row', type: 'button', style: { borderBottom: '0' }, 'aria-label': `Change ${r.food.name}`,
      onClick: () => openFoodSheet(ctx, r.food, { meal: mealName, date: day, onDone: () => { rows.splice(rows.indexOf(r), 1); paint(); } }),
    },
      h('span', { class: 'list-main' },
        h('span', { class: 'list-title', text: r.food.name }),
        h('span', { class: 'list-sub', text: detail }),
        r.packaged ? h('span', { class: 'list-sub', text: `Packaged food${r.food.brand ? ` · ${r.food.brand}` : ''}. Tap to check it.` }) : null,
        r.guess && numbers ? h('span', { class: 'list-sub', style: { color: 'var(--warn)' }, text: 'Check the amount: tap to change it.' }) : null));
    // A packaged pick can be the wrong product: offer the full list of
    // matches (the search screen, filled in) or logging the words as typed.
    const others = h('button', {
      class: 'btn btn-ghost btn-small', type: 'button',
      onClick: () => { closeSheet(); ctx.navigate(`/add?meal=${encodeURIComponent(mealName)}&q=${encodeURIComponent(r.item.food.slice(0, 80))}`); },
    }, 'Other matches');
    if (r.packaged) {
      return h('div', { class: 'stack', style: { gap: '0' } }, h('div', { class: 'list-row' }, open, remove),
        h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap' } }, others, asTyped('Log as typed')));
    }
    return h('div', { class: 'list-row' }, open, remove);
  }

  async function find() {
    if (busy) return;
    const clean = text.replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
    note.replaceChildren();
    if (!clean) { toast('Type what you ate first.'); return; }

    // The coach's safety gate reads the words first, exactly as in the chat.
    const g = gate(clean);
    if (g.blocked && STOP_CATEGORIES.has(g.category)) {
      if (g.effects.length) ctx.update((s) => { applyEffects(s, g.effects, ctx.today()); }, { reason: 'describe-safety' });
      rows = [];
      paint();
      note.replaceChildren(banner({ tone: 'info', text: g.text }));
      return;
    }

    busy = true;
    findBtn.disabled = true;
    findBtn.lastChild.textContent = 'Finding…';
    try {
      await loadGeneric();
      let items = parseLocal(clean);
      let usedCloud = false;
      if (cloud && ctx.api && ctx.api.describeCloud) {
        try {
          const res = await ctx.api.describeCloud(state.meta.deviceId, clean, CLOUD_WAIT_MS);
          const got = cleanItems(res && res.items);
          if (got.length) { items = got; usedCloud = true; }
        } catch (e) { /* the on-device list stands */ }
      }
      rows = matchItems(ctx.state, items, ctx.today());
      await lookUpUnsure();
      if (!items.length) note.replaceChildren(banner({ tone: 'info', text: 'I could not find any foods in that. Try a list like "2 eggs, 1 cup rice, an apple".' }));
      else note.replaceChildren(h('p', { class: 'muted small', text: `${usedCloud ? 'Split by the cloud helper. ' : ''}${numbers ? 'Check each amount. ' : ''}Tap a food to change it, or × to drop it.` }));
    } finally {
      busy = false;
      findBtn.disabled = false;
      findBtn.lastChild.textContent = 'Find foods';
    }
  }

  let closeSheet = () => {};
  function logAll() {
    const ready = rows.filter((r) => r.food);
    if (!ready.length) return;
    const at = hhmm(ctx.now());
    const entries = ready.map((r) => makeEntry(r.food, { id: uid(), grams: r.grams, meal: mealName, at, portionLabel: r.label }));
    const ids = new Set(entries.map((e) => e.id));
    ctx.update((s) => { writableDay(s, day).entries.push(...entries); });
    closeSheet();
    toast(`Logged ${entries.length} ${entries.length === 1 ? 'food' : 'foods'} to ${mealName.toLowerCase()}.`, {
      action: { label: 'Undo', run: () => ctx.update((s) => { const dd = writableDay(s, day); dd.entries = dd.entries.filter((e) => !ids.has(e.id)); }) },
    });
    if (onDone) onDone(entries, mealName);
  }

  const privacy = cloud
    ? 'Your words are read on this device. The cloud helper is on (More → Coach), so the text, or a small copy of a photo you take, is also sent to our server to find the foods, then thrown away.'
    : 'Your words are read on this device only.';

  const sheet = openSheet({
    title: 'Describe what you ate',
    content: h('div', { class: 'stack' },
      field({ label: `What did you eat for ${mealName.toLowerCase()}?`, hint: privacy }, box),
      findBtn,
      photoBtn,
      picker,
      preview,
      note,
      list,
      logBtn),
    actions: [{ label: 'Close', kind: 'secondary', run: (close) => close() }],
  });
  closeSheet = () => { if (sheet && typeof sheet.close === 'function') sheet.close(); };
  paint();
  // Opened from the Add screen's Photo button: go straight to the camera (same tap, so the browser allows it).
  if (photo) pickPhoto();
  // Opened from a search with words already typed: look them up straight away.
  else if (text.trim()) find();
  return sheet;
}
