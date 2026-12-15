// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
//
// Portion Daily — body check-ins by choice (rules J19, J20). A person may log
// a waist, a measured body fat or a photo check-in, or none of them; nothing
// here is required and nothing here sets a target. Pure functions, no DOM.
//
//   waist ÷ height            the one figure every check-in is reduced to
//   Relative Fat Mass         a body-fat estimate from that ratio and sex
//                             (Woolcott & Bergman 2018), always shown as a range
//   photo check-in            the user marks their own outline on a front and
//                             a side photo; the waist is the ellipse through
//                             the two widths. The photo itself is never an input
//                             to this file: only the marks are.

import { addDays, diffDays, isDayKey } from '../core/dates.js';
import { BODY } from './constants.js';

const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const round = (v, places) => { const k = 10 ** places; return Math.round(v * k) / k; };

/** Waist ÷ height, or null when either is missing or the result cannot be a person. @science J19 */
export function waistToHeight(waistCm, heightCm) {
  if (!fin(waistCm) || !fin(heightCm) || waistCm < BODY.WAIST_MIN_CM || waistCm > BODY.WAIST_MAX_CM || !(heightCm > 90 && heightCm < 250)) return null;
  const r = waistCm / heightCm;
  return r >= BODY.WHTR_MIN && r <= BODY.WHTR_MAX ? round(r, 3) : null;
}

/**
 * Relative Fat Mass: 64 − 20 × (height ÷ waist) + 12 × (1 for women, 0 for men).
 * Returns a body-fat percentage, or null without a sex or outside the span the
 * engine accepts. @science J19
 */
export function relativeFatMass(whtr, sex) {
  if (!fin(whtr) || whtr < BODY.WHTR_MIN || whtr > BODY.WHTR_MAX) return null;
  if (sex !== 'male' && sex !== 'female') return null;
  const pct = 64 - 20 / whtr + (sex === 'female' ? 12 : 0);
  return pct >= BODY.BF_MIN && pct <= BODY.BF_MAX ? round(pct, 1) : null;
}

/** The estimate as a whole-number range, never a single figure. source: 'tape' | 'photo'. @science J19 J20 */
export function bodyFatRange(whtr, sex, source = 'tape') {
  const mid = relativeFatMass(whtr, sex);
  if (mid === null) return null;
  const span = source === 'photo' ? BODY.RFM_RANGE_PHOTO : BODY.RFM_RANGE_TAPE;
  return { low: Math.max(BODY.BF_MIN, Math.round(mid - span)), high: Math.min(BODY.BF_MAX, Math.round(mid + span)) };
}

/** Circumference of an ellipse from its full width and full depth (Ramanujan's first approximation). */
export function ellipseCircumference(width, depth) {
  if (!(width > 0) || !(depth > 0)) return null;
  const a = width / 2;
  const b = depth / 2;
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
}

/**
 * Waist ÷ height from marks on two photos. Each photo carries four marks in
 * the photo's own units (pixels or fractions, it does not matter which):
 *   top, bottom   the top of the head and the floor under the heels
 *   left, right   the two edges of the body at waist level
 * Each width is divided by the body height on the same photo, so the two
 * photos need not be taken from the same distance. Returns
 * { whtr, front, side } or { error: 'height' | 'front' | 'side' | 'ratio' }.
 * @science J20
 */
export function waistFromMarks(front, side) {
  const span = (m) => {
    if (!m || ![m.top, m.bottom, m.left, m.right].every(fin)) return null;
    const height = Math.abs(m.bottom - m.top);
    const width = Math.abs(m.right - m.left);
    return height > 0 && width > 0 ? width / height : null;
  };
  const f = span(front);
  const s = span(side);
  if (f === null || s === null) return { error: 'height' };
  if (f < BODY.FRONT_WIDTH_SPAN[0] || f > BODY.FRONT_WIDTH_SPAN[1]) return { error: 'front' };
  if (s < BODY.SIDE_DEPTH_SPAN[0] || s > BODY.SIDE_DEPTH_SPAN[1]) return { error: 'side' };
  const whtr = ellipseCircumference(f, s);
  if (whtr === null || whtr < BODY.WHTR_MIN || whtr > BODY.WHTR_MAX) return { error: 'ratio' };
  return { whtr: round(whtr, 3), front: round(f, 4), side: round(s, 4) };
}

/**
 * Every check-in, oldest first: the rows of state.body, plus a waist or a body
 * fat that an older diary kept on a weigh-in. One row a day:
 *   { date, waistCm?, bodyFatPct?, photoWhtr? }
 */
export function bodyRows(state) {
  const byDay = new Map();
  for (const w of (state && state.weights) || []) {
    if (!w || !isDayKey(w.date)) continue;
    const row = {};
    if (fin(w.waistCm)) row.waistCm = w.waistCm;
    if (fin(w.bodyFatPct)) row.bodyFatPct = w.bodyFatPct;
    if (Object.keys(row).length) byDay.set(w.date, { date: w.date, ...row });
  }
  for (const b of (state && state.body) || []) {
    if (!b || !isDayKey(b.date)) continue;
    byDay.set(b.date, { ...(byDay.get(b.date) || {}), ...b });
  }
  return [...byDay.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Add or change one day's check-in in place (fields given as null are removed); an empty row is dropped. */
export function putCheckin(state, date, fields) {
  if (!Array.isArray(state.body)) state.body = [];
  const old = state.body.find((b) => b.date === date) || { date };
  const row = { ...old };
  for (const [k, v] of Object.entries(fields)) { if (v === null || v === undefined) delete row[k]; else row[k] = v; }
  state.body = state.body.filter((b) => b.date !== date);
  if (Object.keys(row).length > 1) state.body.push(row);
  state.body.sort((a, b) => (a.date < b.date ? -1 : 1));
  return state.body;
}

/**
 * Which way the waist has gone, from two check-ins of the same kind at least
 * four weeks apart. A tape is compared with a tape and a photo with a photo:
 * the two methods differ by more than a month's change. Returns null with
 * fewer than two such check-ins, else
 *   { key: 'down' | 'same' | 'up', kind, from, to, days, deltaCm?, deltaWhtr? }
 * @science J19 J20
 */
export function waistDirection(rows, kind) {
  const field = kind === 'photo' ? 'photoWhtr' : 'waistCm';
  const own = rows.filter((r) => fin(r[field]));
  if (own.length < 2) return null;
  const last = own[own.length - 1];
  const base = [...own].reverse().find((r) => diffDays(r.date, last.date) >= BODY.DIRECTION_MIN_DAYS);
  if (!base) return null;
  const delta = last[field] - base[field];
  const noise = kind === 'photo' ? BODY.WHTR_NOISE_PHOTO : BODY.WAIST_NOISE_CM;
  const key = Math.abs(delta) < noise ? 'same' : delta < 0 ? 'down' : 'up';
  const out = { key, kind, from: base.date, to: last.date, days: diffDays(base.date, last.date) };
  if (kind === 'photo') out.deltaWhtr = round(delta, 3); else out.deltaCm = round(delta, 1);
  return out;
}

/** Percent change of the tape waist since `since` (gain phases, rule G9), or null. Photos are too coarse for this. */
export function waistChangePct(rows, since, today) {
  const tape = rows.filter((r) => fin(r.waistCm) && r.date <= today);
  if (tape.length < 2 || !isDayKey(since)) return null;
  const last = tape[tape.length - 1];
  // The reading that stands for the start of the phase: the last one on or before it, else the first within two weeks after.
  const before = [...tape].reverse().find((r) => r.date <= since);
  const base = before || tape.find((r) => r.date > since && diffDays(since, r.date) <= 14);
  if (!base || base.date === last.date || diffDays(base.date, last.date) < BODY.DIRECTION_MIN_DAYS) return null;
  return round(((last.waistCm - base.waistCm) / base.waistCm) * 100, 1);
}

/** The first day a new photo check-in opens: three weeks after the last one. Null when one may be taken today. @science J20 */
export function nextPhotoDay(rows, today) {
  const last = [...rows].reverse().find((r) => fin(r.photoWhtr) && r.date <= today);
  if (!last) return null;
  const next = addDays(last.date, BODY.PHOTO_GAP_DAYS);
  return next > today ? next : null;
}

/**
 * What the Progress card shows. `allow` is safety.allow (rule S24); `prefs` is
 * prefs.body. Everything a rule turns off comes back null or false, so the
 * screen has nothing to hide by itself.
 */
export function bodySummary(state, today, allow = {}) {
  const prefs = (state.prefs && state.prefs.body) || {};
  const on = allow.bodyCheckins !== false;
  const rows = on ? bodyRows(state).filter((r) => r.date <= today) : [];
  const height = state.profile ? state.profile.heightCm : null;
  const sex = state.profile ? state.profile.sex : null;
  const lastOf = (f) => [...rows].reverse().find((r) => fin(r[f])) || null;
  const tape = lastOf('waistCm');
  const photo = allow.bodyPhoto !== false ? lastOf('photoWhtr') : null;
  const measured = lastOf('bodyFatPct');
  // The newer of the two kinds leads; on the same day the tape does.
  const lead = tape && (!photo || tape.date >= photo.date) ? 'tape' : photo ? 'photo' : null;
  const whtr = lead === 'tape' ? waistToHeight(tape.waistCm, height) : lead === 'photo' ? photo.photoWhtr : null;
  const estimate = allow.bodyEstimate !== false && whtr !== null ? bodyFatRange(whtr, sex, lead) : null;
  return {
    on,
    tracks: { waist: on && !!prefs.waist, bodyFat: on && !!prefs.bodyFat, photo: on && allow.bodyPhoto !== false && !!prefs.photo },
    rows,
    lead,
    waist: tape ? { date: tape.date, cm: tape.waistCm } : null,
    photo: photo ? { date: photo.date, whtr: photo.photoWhtr } : null,
    whtr,
    underLine: whtr === null ? null : whtr < BODY.WHTR_LINE,
    estimate,
    needs: whtr !== null && allow.bodyEstimate !== false && !estimate ? 'sex' : lead === 'tape' && whtr === null ? 'height' : null,
    measured: measured ? { date: measured.date, pct: measured.bodyFatPct } : null,
    direction: lead ? waistDirection(rows, lead) : null,
    nextPhoto: allow.bodyPhoto !== false ? nextPhotoDay(rows, today) : null,
  };
}
