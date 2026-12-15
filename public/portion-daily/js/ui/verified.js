// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — the verified mark on a food, and offering a food of your own
// to everyone (SCIENCE.md rules Q1–Q8). What counts as verified is decided in
// engine/verify.js; this file only draws it.

import { h, icon, openSheet, banner, toast } from './dom.js';
import { checkmark, gtin, PROBLEM_TEXT } from '../engine/verify.js';

// The server's limit for one photo (workers/portion-daily/src/photo.js MAX_IMAGE_CHARS), less a margin.
const MAX_PHOTO_CHARS = 680000;

/** Is this food (or diary entry) verified? */
export const isVerified = (food) => checkmark(food).verified;

/**
 * The small check after a food's name, or null for a food that is not
 * verified. It is a picture only: a row says the word with `verifiedWord`,
 * at its end, so a screen reader hears the food's name first.
 */
export function verifiedMark(food, size = 16) {
  if (!isVerified(food)) return null;
  return h('span', { class: 'verified', title: 'Verified', 'aria-hidden': 'true' }, icon('check', size));
}

/** "Verified" for a screen reader, or null. Put it last in a row. */
export function verifiedWord(food) {
  return isVerified(food) ? h('span', { class: 'sr-only', text: 'Verified' }) : null;
}

/** A food's name with its mark, for a list row. */
export function nameWithMark(food, cls = 'list-title') {
  const mark = verifiedMark(food);
  return h('span', { class: [cls, mark ? 'has-mark' : ''] }, h('span', { class: 'name-text', text: food.name }), mark);
}

/** The barcode of a food that has one (an own food made from a scan keeps it in its id). */
export function barcodeOf(food) {
  const raw = (food && food.code) || (/^off:\d+$/.test(String((food && food.id) || '')) ? String(food.id).slice(4) : '');
  return gtin(raw) ? String(raw).replace(/\D/g, '') : null;
}

/** May this food be offered to everyone? An own or volunteer-entered packaged food with a real barcode. */
export function canShare(food) {
  return !!food && ['custom', 'off'].includes(food.source) && !!barcodeOf(food);
}

/**
 * The line under a food that says whether its numbers are verified and by
 * what, with a way to get an unverified packaged food checked.
 */
export function verifiedNote(ctx, food, { onChecked = null } = {}) {
  const c = checkmark(food);
  const shared = food.shared && food.shared.state;
  const line = h('p', { class: ['small', c.verified ? 'verified-note' : 'muted'], 'data-source': food.source || '', 'data-verified': String(c.verified) },
    c.verified ? icon('check', 16) : null,
    h('span', { text: shared === 'pending' ? 'Offered to everyone and waiting to be checked. Until then only you see it.' : shared === 'rejected' ? `Not added for everyone: ${food.shared.reason || 'the numbers could not be confirmed.'}` : c.text }));
  if (c.verified || !canShare(food) || !ctx.api || !ctx.api.submitFood || shared === 'pending') return line;
  return h('div', { class: 'stack' }, line,
    h('button', { class: 'link-btn small', type: 'button', onClick: () => openShareFood(ctx, food, { onChecked }) },
      food.source === 'off' ? 'Check it against your package' : 'Offer it to everyone'));
}

/** Keep where an offered food stands on the person's own copy, when they have one. */
function remember(ctx, food, shared, checkedFood = null) {
  const code = barcodeOf(food);
  ctx.update((s) => {
    const i = s.foods.custom.findIndex((f) => barcodeOf(f) === code && f.source !== 'usda' && f.source !== 'fdc');
    if (i < 0) return;
    if (checkedFood) s.foods.custom[i] = { ...s.foods.custom[i], per100: { ...checkedFood.per100 }, source: 'checked', check: checkedFood.check, shared: undefined };
    else s.foods.custom[i] = { ...s.foods.custom[i], shared };
  }, { silent: true });
}

/**
 * Offer a packaged food to everyone. The person confirms the numbers are
 * the ones on their package and may add a photo of the nutrition label, which
 * lets the check finish at once; without one a reviewer checks it later.
 */
export function openShareFood(ctx, food, { onChecked = null } = {}) {
  const p = food.per100;
  let photo = null;
  let busy = false;
  const status = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const result = h('div', {});
  const file = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, 'aria-label': 'Photo of the nutrition label', onChange: async (e) => {
    const picked = e.target.files && e.target.files[0];
    if (!picked) return;
    status.textContent = 'Getting the photo ready…';
    try {
      const { shrinkPhoto } = await import('./describe-sheet.js');
      // Small print needs more pixels than a plate of food; the server takes up to about 500 KB.
      photo = null;
      for (const px of [1280, 1024, 768]) {
        const data = await shrinkPhoto(picked, px);
        if (data.length <= MAX_PHOTO_CHARS) { photo = data; break; }
      }
      if (!photo) throw new Error('too large');
      status.textContent = 'Label photo added. It is read once to check the numbers and is not kept.';
    } catch (err) {
      photo = null;
      status.textContent = 'That photo could not be read. You can send the food without one.';
    }
  } });
  const row = (label, value) => h('div', { class: 'row spread' }, h('span', { class: 'muted', text: label }), h('span', { class: 'num', text: value }));
  const send = async (close) => {
    if (busy) return;
    busy = true;
    status.textContent = photo ? 'Checking the numbers against the label…' : 'Sending…';
    let out;
    try {
      out = await ctx.api.submitFood(ctx.state.meta.deviceId, { ...food, code: barcodeOf(food) }, photo);
    } catch (e) {
      busy = false;
      status.textContent = e && e.status === 429 ? 'That is the limit for today. Try again tomorrow.' : 'No connection to the server. Nothing was sent; try again later.';
      return;
    }
    busy = false;
    status.textContent = '';
    const on = ctx.today();
    if (out.state === 'approved') {
      remember(ctx, food, null, out.food || null);
      close();
      toast('Verified. Everyone can find it now.');
      if (onChecked && out.food) onChecked(out.food);
      return;
    }
    if (out.state === 'pending') {
      remember(ctx, food, { state: 'pending', reason: '', on });
      close();
      toast('Sent. It will show for everyone once it has been checked.');
      return;
    }
    const why = out.reason || (out.problems || []).map((c) => PROBLEM_TEXT[c] || c).join(' ') || 'The numbers could not be confirmed.';
    remember(ctx, food, { state: 'rejected', reason: why, on });
    result.replaceChildren(banner({ tone: 'warn', title: 'Not added', text: `${why} You can still use it yourself.` }));
  };
  return openSheet({
    title: 'Offer this food to everyone',
    content: h('div', { class: 'stack' },
      h('p', { class: 'muted', text: 'Other people will be able to find this product by name or barcode, with a verified mark. Nothing is added until the numbers have been checked against the label.' }),
      h('section', { class: 'card stack' },
        h('p', { class: 'list-title', text: [food.brand, food.name].filter(Boolean).join(' · ') }),
        row('Barcode', barcodeOf(food) || ''),
        row(`Per 100 ${food.liquid ? 'ml' : 'g'}`, `${Math.round(p.kcal)} kcal`),
        row('Protein · carbs · fat', `${p.protein} g · ${p.carbs} g · ${p.fat} g`)),
      h('p', { class: 'small', text: 'Are these the numbers on your package? If not, edit the food first.' }),
      h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: () => file.click() }, icon('camera', 18), 'Add a photo of the nutrition label'),
      file,
      h('p', { class: 'muted small', text: 'A photo lets the check finish while you wait. Without one, a reviewer checks it later. What is sent: the name, brand, barcode and numbers, and the photo if you add one. Nothing about you or your diary. Once verified, these product facts are shared freely with everyone.' }),
      status,
      result),
    actions: [
      { label: 'Cancel', kind: 'secondary', run: (close) => close() },
      { label: 'Send for checking', kind: 'primary', run: (close) => { send(close); } },
    ],
  });
}

/**
 * Ask the server what became of the foods this device offered, and update
 * the person's own copies. Quiet: no network, an old server or nothing
 * offered all mean "no change". Returns how many changed.
 */
export async function refreshShared(ctx) {
  const waiting = ctx.state.foods.custom.filter((f) => f.shared && f.shared.state === 'pending');
  if (!waiting.length || !ctx.api || !ctx.api.mySubmissions) return 0;
  let items;
  try { items = await ctx.api.mySubmissions(ctx.state.meta.deviceId); } catch (e) { return 0; }
  let changed = 0;
  for (const food of waiting) {
    const code = barcodeOf(food);
    const mine = items.find((it) => gtin(it.code) && gtin(it.code) === gtin(code));
    if (!mine || mine.state === 'pending') continue;
    if (mine.state === 'approved') {
      const checked = await ctx.api.lookupChecked(code);
      if (checked) { remember(ctx, food, null, checked); changed += 1; }
    } else {
      remember(ctx, food, { state: 'rejected', reason: mine.reason || '', on: mine.on || '' });
      changed += 1;
    }
  }
  return changed;
}
