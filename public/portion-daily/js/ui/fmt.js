// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — how numbers are shown, in the user's own units. Screens
// never convert by hand; they call these with SI values from the state.

import { energyOut, weightOut, volumeOut, roundTo, round, formatHeight } from '../engine/units.js';
import { parseDay } from '../core/dates.js';

export const energyUnit = (state) => state.profile.units.energy || 'kcal';
export const weightUnit = (state) => state.profile.units.weight || 'kg';
export const volumeUnit = (state) => state.profile.units.volume || 'ml';

/** "1,850" (kcal) or "7,740" (kJ, rounded to 10). No unit. */
export function energyNum(state, kcal) {
  if (!Number.isFinite(kcal)) return '—';
  const unit = energyUnit(state);
  const v = energyOut(kcal, unit);
  return (unit === 'kJ' ? roundTo(v, 10) : Math.round(v)).toLocaleString('en-US');
}

/**
 * Does the diary show and ask for numbers? Only when tracking calories,
 * macros or micronutrients AND the health check allows them. Off in
 * ED-safe mode (S9), for under-18s, while the age is unknown (S3), when the
 * user hides them (S9b), and in the habits and hand-portion levels. Extra
 * care (S9a, including a skipped health check) keeps them on. When off, every add path
 * logs by name with a plain size, and nothing asks for grams or calories.
 */
export function numbersShown(state, safety) {
  if (!['calories', 'macros', 'micros'].includes(state.prefs.trackingMode)) return false;
  if (!safety) return true;
  return safety.allow.manualTargets !== false && safety.mode !== 'edSafe' && safety.mode !== 'minor';
}

/** Plain sizes used when numbers are off: a share of the food's usual serving. */
export const SIZES = [
  { value: 'small', label: 'Small', factor: 0.5 },
  { value: 'regular', label: 'Regular', factor: 1 },
  { value: 'large', label: 'Large', factor: 1.5 },
];

/** How an entry reads when numbers are off: "Regular · 1 cup", "2 × large egg", "Large" or "". No grams. */
export function plainAmount(entry) {
  const size = SIZES.find((s) => s.value === entry.size);
  if (size) return size.label;
  if (!entry.portionLabel) return '';
  if (/\d\s*(g|kg|mg|ml|l)\b/i.test(String(entry.portionLabel))) return '';
  return entry.qty ? `${round(entry.qty, 2)} × ${String(entry.portionLabel).replace(/^1\s+/, '')}` : String(entry.portionLabel);
}

/** "1,850 kcal" */
export function energy(state, kcal) {
  return Number.isFinite(kcal) ? `${energyNum(state, kcal)} ${energyUnit(state)}` : '—';
}

/** "45 g" — whole grams; one decimal under 10 g when asked. */
export function grams(n, { fine = false } = {}) {
  if (!Number.isFinite(n)) return '—';
  return `${fine && n < 10 ? round(n, 1) : Math.round(n)} g`;
}

/** "182.4 lb" */
export function weight(state, kg, places = 1) {
  if (!Number.isFinite(kg)) return '—';
  const unit = weightUnit(state);
  return `${round(weightOut(kg, unit), places).toFixed(places)} ${unit}`;
}

/** A signed weight change: "−1.2 lb", "+0.4 kg", "0.0 lb". */
export function weightDelta(state, kg, places = 1) {
  if (!Number.isFinite(kg)) return '—';
  const unit = weightUnit(state);
  const v = round(weightOut(kg, unit), places);
  const sign = v > 0 ? '+' : v < 0 ? '−' : '';
  return `${sign}${Math.abs(v).toFixed(places)} ${unit}`;
}

/** "24 fl oz" or "710 ml" */
export function volume(state, ml) {
  if (!Number.isFinite(ml)) return '—';
  const unit = volumeUnit(state);
  return unit === 'floz' ? `${Math.round(volumeOut(ml, unit))} fl oz` : `${roundTo(ml, 10).toLocaleString('en-US')} ml`;
}

export function height(state, cm) {
  return formatHeight(cm, state.profile.units.height);
}

/** "Fri, Dec 4" — or "Today", "Yesterday", "Tomorrow" relative to `today`. */
export function dayLabel(key, today, { long = false } = {}) {
  if (key === today) return 'Today';
  const d = parseDay(key);
  const t = parseDay(today);
  const diff = Math.round((d - t) / 86400000);
  if (diff === -1) return 'Yesterday';
  if (diff === 1) return 'Tomorrow';
  return d.toLocaleDateString(undefined, long ? { weekday: 'long', month: 'long', day: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' });
}

export function dayLong(key) {
  return parseDay(key).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

/** An entry's amount: "2 × large egg" (a leading "1 " in the portion name is dropped) or "150 g". */
export function amount(entry) {
  const unit = entry.liquid ? 'ml' : 'g';
  if (entry.quick) return 'quick add';
  if (entry.portionLabel && entry.qty) return `${round(entry.qty, 2)} × ${String(entry.portionLabel).replace(/^1\s+/, '')}`;
  return `${round(entry.grams, 1)} ${unit}`;
}

/** Plural helper: plural(2, 'palm', 'palms') → "2 palms". */
export function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}
