// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — the estimate behind Quick add (SCIENCE.md rule J18).
//
// From "what was it?" to four numbers, best effort:
//   - the cloud helper (when it is on) splits the words into foods and gives
//     its own estimate for each (Worker /estimate, API 2.5.0+);
//   - the device splits the words too (parseLocal), so the estimate still
//     works offline or before the Worker is updated;
//   - each food is matched to the app's own table, and to the packaged-food
//     database when the table has no sure match;
//   - per food, numbers come from: a sure table match or a packaged product,
//     else the AI estimate, else the table's closest match (marked), else none.
// Never throws: any failure leaves fewer parts, not an error.

import { loadGeneric } from '../data/foods.js';
import { parseLocal, STOP_CATEGORIES, MAX_TEXT } from '../engine/describe.js';
import { cleanEstimate, sumParts, sourceLine } from '../engine/estimate.js';
import { amountOf } from '../engine/nutrition.js';
import { gate } from '../coach/gate.js';
import { cloudAllowed, matchItems, improveWithPackaged } from './describe-sheet.js';

/** How long the cloud estimate may take. The model thinks first, so allow a while. */
export const ESTIMATE_WAIT_MS = 20000;

/** "1 serving", "2 cup", "150 g" for the breakdown. */
function amountText(item) {
  if (!item) return '';
  const unit = item.unit === 'each' ? '' : item.unit === 'floz' ? 'fl oz' : item.unit;
  return [item.amount, unit].filter((x) => x !== '' && x != null).join(' ');
}

/**
 * Estimate a Quick add from words.
 *   returns { blocked: text } when the safety gate stops the words, else
 *   { kcal, protein, carbs, fat, parts: [{ name, amount, kcal, protein, carbs, fat, from }],
 *     missing: [names], line, usedCloud }
 *   from is 'table', 'packaged', 'ai' or 'guess'.
 */
export async function estimateQuick(ctx, text, { timeout = ESTIMATE_WAIT_MS } = {}) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);
  const empty = { kcal: 0, protein: 0, carbs: 0, fat: 0, parts: [], missing: [], line: '', usedCloud: false };
  if (clean.length < 2) return empty;
  const g = gate(clean);
  if (g.blocked && STOP_CATEGORIES.has(g.category)) return { blocked: g.text };

  const state = ctx.state;
  let safety = null;
  try { safety = ctx.derived().safety; } catch (e) { /* no derived state in some tests */ }
  const cloud = cloudAllowed(state, safety) && ctx.api && typeof ctx.api.estimateCloud === 'function';
  const cloudCall = cloud
    ? ctx.api.estimateCloud(state.meta.deviceId, clean, timeout).catch(() => null)
    : Promise.resolve(null);

  try { await loadGeneric(); } catch (e) { /* the common-food table is precached; offline this still works */ }
  const local = parseLocal(clean);
  const res = await cloudCall;
  if (res && res.blocked) return { blocked: String(res.text || '') };
  const ai = res && !res.fallback ? cleanEstimate(res) : { items: [] };
  const usedCloud = ai.items.length > 0;
  const items = usedCloud ? ai.items : local;
  if (!items.length) return { ...empty, missing: [clean], line: sourceLine({ missing: [clean] }) };

  const rows = matchItems(state, items, ctx.today());
  for (const r of rows) if (!r.sure && r.food) r.closest = { food: r.food, grams: r.grams, label: r.label };
  try { await improveWithPackaged(ctx, rows, { timeout: Math.min(9000, timeout) }); } catch (e) { /* no packaged guesses */ }

  const parts = [];
  const missing = [];
  const counts = { table: 0, packaged: 0, ai: 0, guess: 0 };
  for (const r of rows) {
    const name = r.item.food;
    const amount = amountText(r.item);
    const it = r.item;
    if (r.food && (r.sure || r.packaged)) {
      const t = amountOf(r.food.per100, r.grams);
      parts.push({ name, amount, food: r.food.name, kcal: t.kcal, protein: t.protein, carbs: t.carbs, fat: t.fat, from: r.packaged ? 'packaged' : 'table' });
      counts[r.packaged ? 'packaged' : 'table'] += 1;
    } else if (it.kcal > 0) {
      parts.push({ name, amount, kcal: it.kcal, protein: it.protein || 0, carbs: it.carbs || 0, fat: it.fat || 0, from: 'ai' });
      counts.ai += 1;
    } else if (r.closest) {
      const t = amountOf(r.closest.food.per100, r.closest.grams);
      parts.push({ name, amount, food: r.closest.food.name, kcal: t.kcal, protein: t.protein, carbs: t.carbs, fat: t.fat, from: 'guess' });
      counts.guess += 1;
    } else {
      missing.push(name);
    }
  }
  const sum = sumParts(parts);
  return { ...sum, parts, missing, usedCloud, line: sourceLine({ ...counts, missing }) };
}
