// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — the shape of the week. By default every day has the same
// target. The user may choose one of two other shapes; the engine never
// suggests either, and makes no claim that an uneven week works better:
//
//   flex    (rule I1)  one to three higher days of the user's choosing; the
//                      other days are lowered so the week's total is unchanged.
//   refeed  (rule G5)  two consecutive days at, or toward, maintenance with the
//                      extra energy as carbohydrate; resistance-trained users in
//                      a loss phase only.
//
// Limits, applied to every single day (S5):
//   - at most 15% of the week's energy is moved (I1);
//   - no day is below the calorie floor (D1, D11), and no day is further below
//     energy use than the S5 limits allow (a share of energy use, 1,000 kcal,
//     the fat-mass limit, and any tighter limit the safety check sets). The
//     pace the user chose is a weekly average by definition, so it is the one
//     S5 term that is not applied day by day;
//   - in a loss phase no day is above energy use (I1);
//   - off in every no-deficit state, in ED-safe mode, under 18, during a pause,
//     a diet break or a holiday, and whenever numbers are not shown (S4).
// Pure functions.

import { roundTo } from './units.js';

export const WEEK = {
  MOVE_MAX_SHARE: 0.15,   // I1  share of weekly energy that may be moved between days
  HIGH_DAYS_MAX: 3,       // I1  D: more than three "higher" days is simply a different target
  REFEED_DAYS: 2,         // G5  two consecutive days
  MIN_STEP_KCAL: 50,      // a smaller difference is not worth showing as a different day
  CHOICES_KCAL: [100, 150, 200, 250, 300, 400, 500],
};

const DEFICIT = ['loss', 'miniCut', 'recomp'];
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The two days of a refeed, from its first day (0 = Sunday … 6 = Saturday). */
export function refeedDays(first) {
  const a = ((Number(first) % 7) + 7) % 7;
  return [a, (a + 1) % 7];
}

/** A stored shape made tidy: { enabled, kind, highDays (unique, 0–6, at most three; exactly two in a row for a refeed), highDeltaKcal }. */
export function tidyShape(cycling) {
  const c = cycling || {};
  const kind = c.kind === 'refeed' ? 'refeed' : 'flex';
  let days = [...new Set((Array.isArray(c.highDays) ? c.highDays : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))];
  if (kind === 'refeed') days = days.length ? refeedDays(days[0]) : refeedDays(6);
  else days = days.slice(0, WEEK.HIGH_DAYS_MAX);
  const delta = Number.isFinite(c.highDeltaKcal) && c.highDeltaKcal > 0 ? Math.min(1000, Math.round(c.highDeltaKcal)) : 0;
  return { enabled: !!c.enabled, kind, highDays: days, highDeltaKcal: delta };
}

/**
 * May this user shape the week at all? Returns null when they may, or a short reason code:
 *   'numbersOff' | 'noDeficit' | 'notOffered' | 'needsTraining' | 'notInLoss' | 'notNow'
 * @science I1 G5 S4
 */
export function shapeOff({ safety, phaseKind, profile = {}, kind = 'flex', mode = 'auto', holiday = false }) {
  if (!safety || !safety.allow) return 'numbersOff';
  if (mode === 'none' || safety.allow.targets === false || safety.allow.manualTargets === false) return 'numbersOff';
  if (['edSafe', 'minor', 'unscreened'].includes(safety.mode)) return 'numbersOff';
  if (safety.allow.deficit === false) return 'noDeficit';
  if (holiday || phaseKind === 'dietBreak' || phaseKind === 'habits') return 'notNow';
  if (kind === 'refeed') {
    if (safety.allow.refeeds === false || safety.caution) return 'notOffered';
    if (!profile.resistanceTraining) return 'needsTraining';
    if (!['loss', 'miniCut'].includes(phaseKind)) return 'notInLoss';
    return null;
  }
  if (safety.allow.flexWeek === false) return 'notOffered';
  return null;
}

/** Why a shape is not on offer, in words (shown under More → Goal and pace). */
export const SHAPE_OFF_TEXT = {
  numbersOff: 'The app is not showing daily numbers for you, so every day is the same.',
  noDeficit: 'The app is not running a deficit for you at the moment, so every day has the same target.',
  notOffered: 'This is not offered with your health details. Every day has the same target.',
  needsTraining: 'Refeed days are for people who do regular strength training in a loss phase. You can say so under More → Profile.',
  notInLoss: 'Refeed days belong to a loss phase. Outside one, every day is already at or above the energy you use.',
  notNow: 'Every day is the same during a break, a holiday or a habits-only plan. Your choice is kept for afterwards.',
};

/**
 * Work out the week from the targets in force.
 *   cycling        state.plan.cycling
 *   targets        the targets in force ({ kcal, proteinG, fatG, carbsG, ... }); kcal is the weekly average
 *   tdeeKcal       estimated energy use, or null
 *   floorKcal      the calorie floor (D1, D11, and S9a's higher minimum when it applies)
 *   maxDeficitKcal the largest gap below energy use any single day may have (S5, without the pace term), or null
 *   phaseKind, safety, profile, mode ('auto' | 'manual' | 'none'), holiday
 * Returns null when the week is even (off, not allowed, or nothing could be moved), else
 *   { kind, highDays, upKcal, downKcal, highKcal, lowKcal, wantedKcal, limitedBy }
 * limitedBy: null | 'share' | 'floor' | 'cap' | 'energyUse'  — what held the higher days below what was asked.
 * @science I1 G5 S5 D1
 */
export function weekShape({ cycling, targets, tdeeKcal = null, floorKcal = 0, maxDeficitKcal = null, phaseKind, safety, profile, mode = 'auto', holiday = false }) {
  const c = tidyShape(cycling);
  if (!c.enabled || !targets || !(targets.kcal > 0)) return null;
  if (shapeOff({ safety, phaseKind, profile, kind: c.kind, mode, holiday })) return null;
  const base = targets.kcal;
  const H = c.highDays.length;
  if (H < 1 || H > WEEK.HIGH_DAYS_MAX) return null;
  const L = 7 - H;
  const inDeficit = DEFICIT.includes(phaseKind);
  const knowUse = tdeeKcal > 0;
  // A refeed aims at energy use; a flex week at the amount the user picked.
  const wanted = c.kind === 'refeed' ? (knowUse ? Math.max(0, tdeeKcal - base) : 0) : c.highDeltaKcal;
  if (!(wanted >= WEEK.MIN_STEP_KCAL)) return null;

  let lowMin = floorKcal || 0;
  let lowLimit = 'floor';
  if (inDeficit && knowUse && Number.isFinite(maxDeficitKcal)) {
    const capped = tdeeKcal - maxDeficitKcal;
    if (capped > lowMin) { lowMin = capped; lowLimit = 'cap'; }
  }
  const limits = [
    [null, wanted],
    ['share', (WEEK.MOVE_MAX_SHARE * 7 * base) / H],
    [lowLimit, (Math.max(0, base - lowMin) * L) / H],
  ];
  if (inDeficit && knowUse) limits.push(['energyUse', Math.max(0, tdeeKcal - base)]);
  let up = Infinity;
  let limitedBy = null;
  for (const [name, value] of limits) if (value < up) { up = value; limitedBy = name; }
  up = Math.floor(up / 10) * 10;
  if (up < WEEK.MIN_STEP_KCAL) return null;
  // The other days carry what the higher days take, so the week adds up to seven times the target.
  let low = roundTo(base - (H * up) / L, 10);
  if (low < lowMin) low = Math.ceil(lowMin / 10) * 10;   // rounding never takes a day under its minimum
  const high = roundTo(base + up, 10);
  return { kind: c.kind, highDays: c.highDays, upKcal: high - base, downKcal: base - low, highKcal: high, lowKcal: low, wantedKcal: Math.round(wanted), limitedBy: up < Math.floor(wanted / 10) * 10 ? limitedBy : null };
}

/** Is this weekday (0 = Sunday) one of the higher days? */
export const isHighDay = (shape, weekday) => !!shape && shape.highDays.includes(weekday);

/** The energy target on a weekday under a shape (or the plain target without one). */
export function kcalOn(targets, shape, weekday) {
  if (!shape) return targets.kcal;
  return isHighDay(shape, weekday) ? shape.highKcal : shape.lowKcal;
}

/**
 * The full targets for one weekday. Protein is a floor and never moves. In a
 * refeed the difference is carbohydrate (G5); in a flex week it is shared
 * between fat and carbohydrate in proportion, as the balance does.
 * @science G5 I1 E7
 */
export function shapedTargets(targets, shape, weekday) {
  if (!shape || !targets || !(targets.kcal > 0)) return targets;
  const kcal = kcalOn(targets, shape, weekday);
  const delta = kcal - targets.kcal;
  const out = { ...targets, kcal };
  if (!delta) return out;
  const fat = Number.isFinite(targets.fatG) ? targets.fatG : null;
  const carbs = Number.isFinite(targets.carbsG) ? targets.carbsG : null;
  if (carbs === null && fat === null) return out;
  if (shape.kind === 'refeed' && carbs !== null) {
    let c = carbs + delta / 4;
    let f = fat;
    if (c < 0 && fat !== null) { f = Math.max(0, fat + (c * 4) / 9); c = 0; }   // carbohydrate ran out on a low day: fat takes the rest
    out.carbsG = Math.max(0, roundTo(c, 5));
    if (f !== null) out.fatG = Math.max(0, roundTo(f, 5));
    return out;
  }
  const fk = fat !== null ? fat * 9 : 0;
  const ck = carbs !== null ? carbs * 4 : 0;
  if (fk + ck <= 0) return out;
  if (fat !== null) out.fatG = Math.max(0, roundTo(fat + (delta * (fk / (fk + ck))) / 9, 5));
  if (carbs !== null) out.carbsG = Math.max(0, roundTo(carbs + (delta * (ck / (fk + ck))) / 4, 5));
  return out;
}

/** The seven days as rows for the screen: [{ weekday, name, kcal, high }], Monday first. */
export function weekRows(targets, shape) {
  return [1, 2, 3, 4, 5, 6, 0].map((wd) => ({ weekday: wd, name: WEEKDAY_NAMES[wd], kcal: kcalOn(targets, shape, wd), high: isHighDay(shape, wd) }));
}
