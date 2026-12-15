// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — units. The app stores SI (kg, cm, ml, g, kcal) and converts
// only where a person reads or types a value.

export const LB_PER_KG = 2.2046226218;
export const CM_PER_IN = 2.54;
export const ML_PER_FLOZ = 29.5735295625; // US fluid ounce
export const G_PER_OZ = 28.349523125;
export const KJ_PER_KCAL = 4.184;

export const kgToLb = (kg) => kg * LB_PER_KG;
export const lbToKg = (lb) => lb / LB_PER_KG;
export const cmToIn = (cm) => cm / CM_PER_IN;
export const inToCm = (inch) => inch * CM_PER_IN;
export const mlToFlOz = (ml) => ml / ML_PER_FLOZ;
export const flOzToMl = (oz) => oz * ML_PER_FLOZ;
export const gToOz = (g) => g / G_PER_OZ;
export const ozToG = (oz) => oz * G_PER_OZ;
export const kcalToKj = (kcal) => kcal * KJ_PER_KCAL;
export const kjToKcal = (kj) => kj / KJ_PER_KCAL;

export function round(n, places = 0) {
  if (!Number.isFinite(n)) return n;
  const f = 10 ** places;
  return Math.round((n + Number.EPSILON) * f) / f;
}

/** Round to a step, e.g. calories to the nearest 10. */
export function roundTo(n, step) {
  if (!Number.isFinite(n) || !step) return n;
  return Math.round(n / step) * step;
}

export function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

/** Body-mass index from SI values; null when either is missing. */
export function bmi(kg, cm) {
  if (!(kg > 0) || !(cm > 0)) return null;
  const m = cm / 100;
  return kg / (m * m);
}

/** Weight (kg) at a given BMI for a height. */
export function kgAtBmi(bmiValue, cm) {
  if (!(bmiValue > 0) || !(cm > 0)) return null;
  const m = cm / 100;
  return bmiValue * m * m;
}

// ---- display ----

/** A weight in the user's unit, as a number. */
export function weightOut(kg, unit = 'kg') {
  if (!Number.isFinite(kg)) return null;
  return unit === 'lb' ? kgToLb(kg) : kg;
}

/** A typed weight in the user's unit, as kg. */
export function weightIn(value, unit = 'kg') {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return unit === 'lb' ? lbToKg(n) : n;
}

export function lengthOut(cm, unit = 'cm') {
  if (!Number.isFinite(cm)) return null;
  return unit === 'in' ? cmToIn(cm) : cm;
}

export function lengthIn(value, unit = 'cm') {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return unit === 'in' ? inToCm(n) : n;
}

/** Height in feet and inches, for the height picker. */
export function cmToFtIn(cm) {
  if (!Number.isFinite(cm)) return null;
  const total = Math.round(cmToIn(cm));
  return { ft: Math.floor(total / 12), in: total % 12 };
}

export function ftInToCm(ft, inch) {
  return inToCm((Number(ft) || 0) * 12 + (Number(inch) || 0));
}

export function volumeOut(ml, unit = 'ml') {
  if (!Number.isFinite(ml)) return null;
  return unit === 'floz' ? mlToFlOz(ml) : ml;
}

export function volumeIn(value, unit = 'ml') {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return unit === 'floz' ? flOzToMl(n) : n;
}

export function energyOut(kcal, unit = 'kcal') {
  if (!Number.isFinite(kcal)) return null;
  return unit === 'kJ' ? kcalToKj(kcal) : kcal;
}

export function energyIn(value, unit = 'kcal') {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return unit === 'kJ' ? kjToKcal(n) : n;
}

/** "182.4 lb", "82.7 kg". */
export function formatWeight(kg, unit = 'kg', places = 1) {
  const v = weightOut(kg, unit);
  return v === null ? '—' : `${round(v, places).toFixed(places)} ${unit}`;
}

/** "1,850 kcal", "7,740 kJ" (kJ rounded to the nearest 10). */
export function formatEnergy(kcal, unit = 'kcal') {
  const v = energyOut(kcal, unit);
  if (v === null) return '—';
  const shown = unit === 'kJ' ? roundTo(v, 10) : Math.round(v);
  return `${shown.toLocaleString('en-US')} ${unit}`;
}

/** "24 fl oz", "710 ml". */
export function formatVolume(ml, unit = 'ml') {
  const v = volumeOut(ml, unit);
  if (v === null) return '—';
  return unit === 'floz' ? `${Math.round(v)} fl oz` : `${roundTo(v, 10)} ml`;
}

/** 5'10" or 178 cm. */
export function formatHeight(cm, unit = 'cm') {
  if (!Number.isFinite(cm)) return '—';
  if (unit === 'in') {
    const v = cmToFtIn(cm);
    return `${v.ft}'${v.in}"`;
  }
  return `${Math.round(cm)} cm`;
}
