// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — daily targets: calories, protein, fat, carbohydrate, fiber
// and water. Every number is computed here from docs/portion-daily/SCIENCE.md
// rules (sections C, D, E, F) and carries the rule ids that produced it, so
// the app can always answer "why this number?". Pure functions.

import { ageOn } from '../core/dates.js';
import { bmi as bmiOf, kgAtBmi, clamp, roundTo } from './units.js';
import { RATE, PROTEIN, MACROS, SAFETY, ENERGY } from './constants.js';
import { floorFor, lowTargetAdvisory } from './safety.js';

/** Eating patterns the user can pick. All are equivalent for fat loss at equal calories and protein (rule F4). */
export const DIET_STYLES = [
  { id: 'balanced', label: 'Balanced', hint: 'About 30% of calories from fat; the rest from carbs' },
  { id: 'highProtein', label: 'Higher protein', hint: 'Protein toward the top of your range' },
  { id: 'mediterranean', label: 'Mediterranean', hint: 'More olive oil, nuts and fish; about 35% fat' },
  { id: 'plantBased', label: 'Plant-based', hint: 'Balanced split; pair it with the vegetarian or vegan food filter' },
  { id: 'lowCarb', label: 'Lower carb', hint: '50–130 g of carbs a day' },
  { id: 'keto', label: 'Ketogenic', hint: 'Under 50 g of carbs a day' },
  { id: 'custom', label: 'Custom', hint: 'Choose your own fat share' },
];

/** Phase kinds that ask for an energy deficit, a surplus, or neither. */
export const DEFICIT_PHASES = ['loss', 'miniCut', 'recomp'];
export const SURPLUS_PHASES = ['gain'];

const round1 = (n) => Math.round(n * 10) / 10;

/** Measured body fat at or under 15 % (men) / 25 % (women). Unknown sex uses the stricter figure. @science C1 E3 */
export function isLean(profile) {
  if (!Number.isFinite(profile.bodyFatPct)) return false;
  return profile.bodyFatPct <= (profile.sex === 'female' ? RATE.LEAN_BF_FEMALE : RATE.LEAN_BF_MALE);
}

/** Fat-free mass in kg when body fat is measured, else null. */
export function fatFreeMassKg(profile, kg) {
  if (!Number.isFinite(profile.bodyFatPct) || !(kg > 0)) return null;
  return kg * (1 - profile.bodyFatPct / 100);
}

/**
 * Weight used for per-kg protein and fat values. Up to BMI 25 it is actual
 * weight; above that only a quarter of the excess counts.
 * Example: 175 cm, 120 kg → 76.6 + 0.25 × 43.4 = 87.4 kg.
 * @science E6
 */
export function basisWeight(kg, heightCm) {
  if (!(kg > 0)) return null;
  const w25 = kgAtBmi(PROTEIN.BASIS_BMI, heightCm);
  if (w25 === null || kg <= w25) return kg;
  return w25 + PROTEIN.BASIS_EXCESS_SHARE * (kg - w25);
}

/**
 * Rate of fat loss, % of body weight per week.
 * Returns { pct, min, max, default, because, notes }.
 * `chosen` is the user's pick (goal.ratePctPerWeek) or null. Safety can only
 * narrow the range (S4–S6): never above 1.0, the gentlest pace for a plan
 * unlocked by a clinician statement, 0.5 for hard training without a body-fat measure.
 * @science C1 C4 D10 D11 S6
 */
export function lossRate(profile, kg, safety, chosen = null) {
  const bmi = bmiOf(kg, profile.heightCm);
  const because = ['C1'];
  const notes = [];
  let band;
  if (profile.resistanceTraining && isLean(profile)) band = RATE.LOSS_LEAN_TRAINED;
  else if (bmi !== null && bmi >= 30) band = RATE.LOSS_BMI30;
  else if (bmi !== null && bmi >= 25) band = RATE.LOSS_BMI25;
  else band = RATE.LOSS_BMI20;
  let [def, min, max] = band;

  // Without resistance training more of the loss is muscle: keep it at 0.5 unless BMI ≥ 30.
  if (!profile.resistanceTraining && !(bmi !== null && bmi >= 30) && max > RATE.NO_RT_CAP_PCT) {
    max = RATE.NO_RT_CAP_PCT;
    because.push('C4');
    notes.push({ rule: 'C4', text: 'Without strength training more of the weight lost is muscle, so the fastest rate offered is 0.5% a week. Two strength sessions a week unlock a wider range.' });
  }
  const limits = (safety && safety.limits) || {};
  if (Number.isFinite(limits.maxRatePct) && limits.maxRatePct < max) { max = limits.maxRatePct; because.push('S6'); }
  max = Math.min(max, SAFETY.MAX_PLANNED_RATE_PCT);
  if (max < min) min = max;
  def = clamp(def, min, max);
  let pct = Number.isFinite(chosen) ? clamp(chosen, min, max) : def;
  if (limits.lowestRateOnly) { pct = min; max = min; def = min; because.push('D10'); }
  return { pct, min, max, default: def, because, notes };
}

/**
 * Rate of gain for a muscle-gain phase, % of body weight per week.
 * @science C5
 */
export function gainRate(profile, chosen = null) {
  const advanced = (profile.trainingYears || 0) >= RATE.ADVANCED_YEARS;
  const [def, min, max] = advanced ? RATE.GAIN_ADVANCED : RATE.GAIN_NOVICE;
  const pct = Number.isFinite(chosen) ? clamp(chosen, min, max) : def;
  return { pct, min, max, default: def, advanced, because: ['C5'], notes: [] };
}

/**
 * May this user be offered body recomposition (fat loss and muscle gain together)?
 * @science C6
 */
export function recompEligible(profile, kg) {
  const bmi = bmiOf(kg, profile.heightCm);
  const novice = profile.resistanceTraining ? (profile.trainingYears || 0) < RATE.RECOMP_NOVICE_YEARS : true;
  const bf = profile.bodyFatPct;
  const higherFat = (bmi !== null && bmi >= RATE.RECOMP_BMI)
    || (Number.isFinite(bf) && bf >= (profile.sex === 'female' ? RATE.RECOMP_BF_FEMALE : RATE.RECOMP_BF_MALE));
  return { eligible: novice || higherFat, novice, higherFat };
}

/**
 * Daily protein.
 * Returns { g, perKg, basisKg, min, max, default, basis: 'weight' | 'ffm', because, notes }.
 *   phaseKind: 'loss' | 'miniCut' | 'recomp' | 'gain' | 'maintenance' | 'dietBreak' | 'habits'
 *   inDeficit: whether the calorie target really is a deficit (safety may have removed it)
 *   chosenPerKg: the user's pick (plan.custom.proteinPerKg) or null
 * @science E1 E2 E3 E4 E5 E6 E8 E9 D9 C6
 */
export function proteinTarget({ profile, kg, today, phaseKind, inDeficit, safety, chosenPerKg = null, dietStyle = 'balanced' }) {
  const basisKg = basisWeight(kg, profile.heightCm);
  if (basisKg === null) return null;
  const age = ageOn(profile, today);
  const conditions = new Set((profile.screen && profile.screen.conditions) || []);
  const limits = (safety && safety.limits) || {};
  const allow = (safety && safety.allow) || {};
  const ffm = fatFreeMassKg(profile, kg);
  const trained = !!profile.resistanceTraining;
  const because = ['E6'];
  const notes = [];
  let band;
  let basis = 'weight';
  let fixed = false;

  if (Number.isFinite(limits.proteinPerKg)) {
    band = [limits.proteinPerKg, limits.proteinPerKg, limits.proteinPerKg];
    fixed = true;
    because.push('D9');
  } else if (conditions.has('glp1')) {
    band = PROTEIN.GLP1; because.push('E8');
  } else if (age !== null && age >= SAFETY.OLDER_AGE) {
    const active = trained || inDeficit || ['moderate', 'very', 'athlete'].includes(profile.activity);
    band = active ? PROTEIN.OLDER_ACTIVE : PROTEIN.OLDER; because.push('E5');
  } else if (phaseKind === 'recomp') {
    band = PROTEIN.RECOMP; because.push('C6');
  } else if (inDeficit && trained && isLean(profile) && ffm !== null && !Number.isFinite(limits.proteinMaxPerKg)) {
    band = PROTEIN.DEFICIT_LEAN_FFM; basis = 'ffm'; because.push('E3');
  } else if (inDeficit && trained) {
    band = PROTEIN.DEFICIT_TRAINED; because.push('E3');
  } else if (inDeficit) {
    band = PROTEIN.DEFICIT; because.push('E2');
  } else if (trained) {
    band = PROTEIN.TRAINED; because.push('E4');
  } else {
    band = PROTEIN.GENERAL; because.push('E1');
  }
  const [def, min, max] = band;
  const perUnit = basis === 'ffm' ? ffm : basisKg;

  let per = def;
  if (!fixed) {
    if (Number.isFinite(chosenPerKg)) per = clamp(chosenPerKg, min, max);
    else if (dietStyle === 'highProtein' && allow.highProtein !== false) per = round1((def + max) / 2);
  }
  let g = per * perUnit;

  if (!fixed) {
    // GLP-1: not under 80 g a day, unless 80 g would be more than 1.6 g/kg.
    if (conditions.has('glp1')) g = Math.max(g, Math.min(PROTEIN.GLP1_MIN_G, PROTEIN.GLP1[2] * basisKg));
    // With fat-free mass measured the target is also at least 1.5 g per kg of it.
    if (ffm !== null && basis === 'weight' && PROTEIN.MIN_PER_KG_FFM * ffm > g && !Number.isFinite(limits.proteinMaxPerKg)) {
      g = Math.min(PROTEIN.MIN_PER_KG_FFM * ffm, max * basisKg);
    }
    // Hard cap: 2.4 g/kg basis weight, or 3.1 g/kg fat-free mass for lean trained dieters.
    const cap = basis === 'ffm' ? PROTEIN.CAP_PER_KG_FFM * ffm : PROTEIN.CAP_PER_KG * basisKg;
    if (g > cap) { g = cap; because.push('E9'); }
  }
  // S12: a ceiling for flagged users (1.6), for 65 and over (1.5) and in kidney disease (1.3); never under 0.8 g/kg.
  let ceiling = null;
  if (Number.isFinite(limits.proteinMaxPerKg)) {
    ceiling = limits.proteinMaxPerKg * basisKg;
    if (g > ceiling) { g = ceiling; because.push('S12'); }
  }
  g = Math.max(g, PROTEIN.GENERAL[1] * basisKg);

  const grams = Math.max(0, roundTo(g, 5));
  if (basisKg < kg - 0.5) notes.push({ rule: 'E6', text: 'Protein is set from an adjusted weight, not your full body weight, because extra body fat does not raise protein needs much.' });
  return {
    g: grams, perKg: round1(grams / basisKg), basisKg: round1(basisKg),
    min: Math.min(roundTo(min * perUnit, 5), ceiling === null ? Infinity : roundTo(ceiling, 5)),
    max: Math.min(roundTo(max * perUnit, 5), ceiling === null ? Infinity : roundTo(ceiling, 5)),
    default: Math.min(roundTo(def * perUnit, 5), ceiling === null ? Infinity : roundTo(ceiling, 5)),
    basis, fixed, because, notes,
  };
}

/**
 * Daily calories for a phase.
 *   tdeeKcal:  the current estimate of expenditure (energy.js)
 *   phaseKind: see proteinTarget
 *   rate:      lossRate()/gainRate() result for this phase, or null
 *   rho:       kcal per kg of weight change (energy.energyDensity)
 * Returns { kcal, kcalMin, deltaKcal, wantedDeltaKcal, capped, floor: { kcal, applied, rules },
 *           expectedRatePct, effectiveKind, because, notes }.
 * `effectiveKind` is the phase actually applied after the safety gate
 * ('maintenance' when a deficit or surplus is not allowed).
 * @science C2 C5 C6 D1 D4 D8 D11
 */
/**
 * The largest deficit the rules allow this user (kcal a day): the lowest of a
 * share of energy use (25 %, or 30 % at BMI 30 and over), 1,000 kcal, the
 * fat-mass limit when body fat is measured, and any tighter limit set by the
 * safety verdict. Used for the engine's own targets and for hand-entered ones.
 * @science C2 S5
 */
export function deficitCap({ tdeeKcal, kg, profile, limits = {} }) {
  const bmi = bmiOf(kg, profile.heightCm);
  const share = bmi !== null && bmi >= 30 ? RATE.DEFICIT_CAP_SHARE_BMI30 : RATE.DEFICIT_CAP_SHARE;
  const caps = [share * tdeeKcal, RATE.DEFICIT_CAP_KCAL];
  if (Number.isFinite(profile.bodyFatPct)) caps.push(RATE.FAT_MASS_CAP_KCAL_PER_KG * kg * (profile.bodyFatPct / 100));
  if (Number.isFinite(limits.deficitCapKcal)) caps.push(limits.deficitCapKcal);
  if (Number.isFinite(limits.deficitCapShare)) caps.push(limits.deficitCapShare * tdeeKcal);
  return Math.max(0, Math.min(...caps));
}

export function calorieTarget({ tdeeKcal, phaseKind, rate, rho = ENERGY.RHO_LOSS, kg, profile, safety, plannedExerciseKcal = 0, kcalOverride = null }) {
  if (!(tdeeKcal > 0)) return null;
  const allow = (safety && safety.allow) || {};
  const limits = (safety && safety.limits) || {};
  const conditions = new Set((profile.screen && profile.screen.conditions) || []);
  const because = [];
  const notes = [];
  let floor = floorFor(profile, kg, { plannedExerciseKcal });
  // S9a — the extra-care floor sits above the D1 floor.
  if (Number.isFinite(limits.floorKcal) && limits.floorKcal > floor.kcal) floor = { kcal: limits.floorKcal, rules: [...floor.rules, 'S9a'] };
  const bmi = bmiOf(kg, profile.heightCm);

  let kind = phaseKind;
  if (DEFICIT_PHASES.includes(kind) && allow.deficit === false) kind = 'maintenance';
  if (SURPLUS_PHASES.includes(kind) && allow.surplus === false) kind = 'maintenance';
  if (kind === 'gain' && !profile.resistanceTraining) {
    kind = 'maintenance';
    notes.push({ rule: 'C5', text: 'Extra calories build muscle only alongside strength training. Until you train, the app holds you at maintenance.' });
  }
  // C5: no surplus at BMI 30 or over unless measured body fat is under the recomposition thresholds.
  if (kind === 'gain' && bmi !== null && bmi >= 30) {
    const bf = profile.bodyFatPct;
    const leanEnough = Number.isFinite(bf) && bf < (profile.sex === 'female' ? RATE.RECOMP_BF_FEMALE : RATE.RECOMP_BF_MALE);
    if (!leanEnough) {
      kind = 'maintenance';
      notes.push({ rule: 'C5', text: 'At your current body size a calorie surplus mostly adds fat. Strength training at maintenance builds muscle from here; the app holds you there.' });
    }
  }
  if (kind === 'recomp' && !recompEligible(profile, kg).eligible) {
    notes.push({ rule: 'C6', text: 'Losing fat and gaining muscle at once works best for people new to lifting or carrying more body fat. A loss phase or a gain phase will serve you better.' });
  }

  let wanted = 0;      // signed kcal/day relative to TDEE (negative = deficit)
  let delta = 0;
  let capped = null;
  let maxDeficit = 0;  // the largest deficit the rules allow this user today
  if (kind === 'loss' || kind === 'miniCut') {
    const pct = rate ? rate.pct : RATE.LOSS_BMI20[0];
    wanted = -(pct * kg * rho) / 700;
    const share = bmi !== null && bmi >= 30 ? RATE.DEFICIT_CAP_SHARE_BMI30 : RATE.DEFICIT_CAP_SHARE;
    const caps = [['share', share * tdeeKcal], ['kcal', RATE.DEFICIT_CAP_KCAL]];
    if (Number.isFinite(profile.bodyFatPct)) caps.push(['fatMass', RATE.FAT_MASS_CAP_KCAL_PER_KG * kg * (profile.bodyFatPct / 100)]);
    if (Number.isFinite(limits.deficitCapKcal)) caps.push(['clinician', limits.deficitCapKcal]);          // S5: 65 and over, and statement-unlocked plans
    if (Number.isFinite(limits.deficitCapShare)) caps.push(['training', limits.deficitCapShare * tdeeKcal]); // S5: hard training, no body-fat measure
    let deficit = -wanted;
    maxDeficit = Math.min(...caps.map((c) => c[1]));
    for (const [name, value] of caps) if (deficit > value) { deficit = value; capped = name; }
    delta = -deficit;
    because.push('C2');
  } else if (kind === 'recomp') {
    wanted = -Math.min(RATE.RECOMP_DEFICIT_SHARE * tdeeKcal, RATE.RECOMP_DEFICIT_CAP_KCAL, Number.isFinite(limits.deficitCapKcal) ? limits.deficitCapKcal : Infinity);
    delta = wanted;
    maxDeficit = Math.min(0.2 * tdeeKcal, RATE.RECOMP_DEFICIT_CAP_KCAL, Number.isFinite(limits.deficitCapKcal) ? limits.deficitCapKcal : Infinity);
    because.push('C6');
  } else if (kind === 'gain') {
    // The starting surplus is a share of TDEE; the weekly review then steers to the chosen rate.
    const share = rate && rate.advanced ? RATE.SURPLUS_SHARE_MIN : RATE.SURPLUS_SHARE;
    wanted = Math.min(share * tdeeKcal, RATE.SURPLUS_CAP_KCAL);
    delta = wanted;
    because.push('C5');
  } else {
    because.push(kind === 'dietBreak' ? 'G' : 'A7');
  }
  if (limits.maintenanceBonusKcal > 0 && kind !== 'gain') { delta += limits.maintenanceBonusKcal; because.push('D4'); }

  let kcal = tdeeKcal + delta;
  // A figure committed at the start of the phase or at a weekly review is held until the next
  // review (rules H1, H4), but only inside what the rules allow today: safety is re-applied every day.
  if (Number.isFinite(kcalOverride) && kind === phaseKind && !(limits.maintenanceBonusKcal > 0)) {
    if (kind === 'loss' || kind === 'miniCut' || kind === 'recomp') kcal = Math.min(tdeeKcal, Math.max(kcalOverride, tdeeKcal - maxDeficit));
    else if (kind === 'gain') kcal = Math.max(tdeeKcal, Math.min(kcalOverride, tdeeKcal + RATE.SURPLUS_CAP_KCAL));
    else {
      // In a state where no deficit may run, a held figure can never sit below energy use.
      const low = safety && safety.allow && safety.allow.deficit === false ? tdeeKcal : tdeeKcal * 0.85;
      kcal = Math.max(low, Math.min(kcalOverride, tdeeKcal * 1.15));
    }
    because.push('H4');
  }
  let floorApplied = false;
  if (kcal < floor.kcal) {
    kcal = floor.kcal;
    floorApplied = true;
    because.push(...floor.rules);
    notes.push({ rule: 'D1', text: `The plan would call for less than ${floor.kcal} kcal a day, and the app never sets a target below that. Your loss will be a little slower, and safer.` });
  }
  kcal = roundTo(kcal, 10);
  const realDelta = kcal - tdeeKcal;
  const expectedRatePct = kg > 0 ? Math.round(((realDelta * 700) / (kg * (realDelta > 0 ? ENERGY.RHO_GAIN : rho))) * 100) / 100 : null;
  if (capped === 'clinician' && safety && safety.mode === 'guarded') {
    notes.push({ rule: 'S9a', text: `Extra care is on, so the daily cut stays at ${limits.deficitCapKcal} kcal below what you use and the loss runs slower than the pace you picked. Answering the 2-minute health check in More → Health check lifts this when it shows no concerns.` });
  } else if (capped) notes.push({ rule: 'C2', text: 'The deficit is capped so the plan stays sustainable; the expected rate is a little under the one you chose.' });
  const advisory = (kind === 'loss' || kind === 'miniCut' || kind === 'recomp') ? lowTargetAdvisory(profile.sex, kcal) : null;
  if (advisory) notes.push({ rule: 'D1', text: advisory });

  // GLP-1 "minimums" mode: maintenance is the reference, the floor is the minimum to eat.
  const kcalMin = conditions.has('glp1') ? floor.kcal : null;
  if (kcalMin !== null) because.push('D8');

  return {
    kcal, kcalMin, deltaKcal: Math.round(realDelta), wantedDeltaKcal: Math.round(wanted), capped,
    floor: { kcal: floor.kcal, applied: floorApplied, rules: floor.rules },
    expectedRatePct, effectiveKind: kind, because, notes,
  };
}

/**
 * Split the calories left after protein between fat and carbohydrate.
 * Returns { fatG, carbsG, pattern, fatShare, because, notes }.
 * @science F1 F2 F3 F4 F5 D7
 */
export function macroSplit({ kcal, proteinG, basisKg, profile, inDeficit, diet, safety, chosenFatPct = null }) {
  const allow = (safety && safety.allow) || {};
  const because = ['F1'];
  const notes = [];
  let pattern = (diet && diet.style) || 'balanced';
  if ((pattern === 'lowCarb' || pattern === 'keto') && allow.lowCarb === false) {
    pattern = 'balanced';
    because.push('D7');
    notes.push({ rule: 'D7', text: 'A low-carbohydrate plan is not offered with your health details, so the app uses a balanced split.' });
  }
  const trainedDeficit = !!profile.resistanceTraining && inDeficit;
  const shareMin = trainedDeficit ? MACROS.FAT_SHARE_MIN_TRAINED_DEFICIT : MACROS.FAT_SHARE_MIN;
  const fatFloorG = Math.max((shareMin * kcal) / 9, MACROS.FAT_MIN_PER_KG * basisKg);
  const afterProtein = Math.max(0, kcal - proteinG * 4);

  let fatG;
  let carbsG;
  if (pattern === 'keto') {
    carbsG = Math.min(MACROS.KETO_MAX_G, (MACROS.KETO_MAX_SHARE * kcal) / 4);
    fatG = Math.max(fatFloorG, (afterProtein - carbsG * 4) / 9);
    because.push('F5');
    notes.push({ rule: 'F5', text: 'On a ketogenic pattern the scale drops fast in week one from water, not fat, and LDL cholesterol can rise; worth a check with your doctor if you stay on it.' });
  } else if (pattern === 'lowCarb') {
    const mid = (MACROS.LOW_CARB_G[0] + MACROS.LOW_CARB_G[1]) / 2;
    carbsG = clamp(Math.min(mid, (afterProtein - fatFloorG * 9) / 4), 0, MACROS.LOW_CARB_G[1]);
    fatG = Math.max(fatFloorG, (afterProtein - carbsG * 4) / 9);
    because.push('F5');
  } else {
    let share = pattern === 'mediterranean' ? MACROS.FAT_SHARE_MAX : MACROS.FAT_SHARE;
    if (pattern === 'custom' && Number.isFinite(chosenFatPct)) share = clamp(chosenFatPct / 100, shareMin, MACROS.FAT_SHARE_MAX);
    else if (diet && Number.isFinite(diet.fatPct)) share = clamp(diet.fatPct / 100, shareMin, MACROS.FAT_SHARE_MAX);
    fatG = Math.max(fatFloorG, (share * kcal) / 9);
    fatG = Math.min(fatG, afterProtein / 9);
    carbsG = (afterProtein - fatG * 9) / 4;
    // Keep carbohydrate at 130 g when the budget allows, by trimming fat toward its floor.
    if (carbsG < MACROS.CARB_SOFT_MIN_G && fatG > fatFloorG) {
      const want = Math.min(MACROS.CARB_SOFT_MIN_G, (afterProtein - fatFloorG * 9) / 4);
      if (want > carbsG) { carbsG = want; fatG = (afterProtein - carbsG * 4) / 9; because.push('F3'); }
    }
    if (carbsG < MACROS.CARB_SOFT_MIN_G) notes.push({ rule: 'F3', text: 'At this calorie level carbs come in under 130 g a day once protein and the minimum fat are covered. That is workable; favor fruit, vegetables and whole grains for the carbs you do eat.' });
    because.push('F2');
  }
  // Round to 5 g. The side the pattern defines is rounded first and the other takes the remainder,
  // so a ketogenic day never rounds its carbohydrate above the limit.
  let fat;
  let carbs;
  if (pattern === 'keto' || pattern === 'lowCarb') {
    carbs = Math.max(0, Math.floor(carbsG / 5) * 5);
    fat = Math.max(0, roundTo((kcal - proteinG * 4 - carbs * 4) / 9, 5));
  } else {
    fat = Math.max(0, roundTo(fatG, 5));
    carbs = Math.max(0, roundTo((kcal - proteinG * 4 - fat * 9) / 4, 5));
  }
  return { fatG: fat, carbsG: carbs, pattern, fatShare: kcal > 0 ? Math.round(((fat * 9) / kcal) * 100) / 100 : 0, because, notes };
}

/** Fiber: 14 g per 1,000 kcal, never under 25 g. @science F7 */
export function fiberTarget(kcal) {
  if (!(kcal > 0)) return MACROS.FIBER_MIN_G;
  return Math.max(MACROS.FIBER_MIN_G, Math.round((MACROS.FIBER_PER_1000_KCAL * kcal) / 1000));
}

/** Optional drink goal in ml. Not a requirement: thirst is an adequate guide. @science F12 */
export function waterTarget(profile, chosenMl = null) {
  const [lo, hi] = MACROS.WATER_RANGE_ML;
  if (Number.isFinite(chosenMl)) return clamp(roundTo(chosenMl, 50), lo, hi);
  if (profile.sex === 'female') return MACROS.WATER_FEMALE_ML;
  if (profile.sex === 'male') return MACROS.WATER_MALE_ML;
  return MACROS.WATER_UNSPECIFIED_ML;
}

/**
 * Upper limits shown for the optional trackers.
 * Returns { sodiumMg, sodiumGoalMg, addedSugarG, addedSugarStrictG, satFatG, satFatStrictG }.
 * @science F8 F9 F10
 */
export function qualityLimits(kcal) {
  const k = kcal > 0 ? kcal : 2000;
  return {
    sodiumMg: MACROS.SODIUM_FLAG_MG,
    sodiumGoalMg: MACROS.SODIUM_WHO_MG,
    addedSugarG: Math.round((MACROS.ADDED_SUGAR_SHARE * k) / 4),
    addedSugarStrictG: Math.round((MACROS.ADDED_SUGAR_SHARE_STRICT * k) / 4),
    satFatG: Math.round((MACROS.SAT_FAT_SHARE * k) / 9),
    satFatStrictG: Math.round((MACROS.SAT_FAT_SHARE_STRICT * k) / 9),
  };
}

/** Protein suggested per eating occasion, and how many occasions. A suggestion only; the day total is the target. @science E7 */
export function proteinPerMeal(profile, basisKg, proteinG, phaseKind) {
  const meals = phaseKind === 'gain' || (profile.resistanceTraining && isLean(profile)) ? PROTEIN.MEALS_TRAINED : PROTEIN.MEALS_MIN;
  const dose = roundTo(PROTEIN.MEAL_DOSE_PER_KG * basisKg, 5);
  return { meals, doseG: Math.min(dose, roundTo(proteinG / meals + 2.4, 5)) || dose };
}

/**
 * Everything for today, from the whole state.
 *   state, today
 *   kg:        trend weight (or latest reading)
 *   tdeeKcal:  current expenditure estimate
 *   phaseKind: the phase in force (state.plan.phase.kind), or derived from the goal
 *   safety:    safety.evaluate(state, today, kg)
 *   rho:       energy density for this phase
 *
 * Returns {
 *   mode: 'auto' | 'manual' | 'none',     // 'none' = no numeric targets (ED-safe mode, or not enough profile data)
 *   targets: { kcal, kcalMin, proteinG, fatG, carbsG, fiberG, waterMl, proteinIsFloor },
 *   rate, energy, protein, split, limits, perMeal,
 *   effectiveKind, because: { kcal: [], proteinG: [], fatG: [], carbsG: [], fiberG: [], waterMl: [] },
 *   notes: [{ rule, text }], missing: ['weight' | 'height' | 'birthYear' | 'tdee']
 * }
 * @science C D E F
 */
export function computeTargets({ state, today, kg, tdeeKcal, phaseKind, safety, rho = ENERGY.RHO_LOSS, plannedExerciseKcal = 0, kcalOverride = null }) {
  const profile = state.profile;
  const plan = state.plan || {};
  const custom = plan.custom || {};
  const diet = (state.prefs && state.prefs.diet) || { style: 'balanced' };
  const allow = (safety && safety.allow) || {};
  const empty = { kcal: null, kcalMin: null, proteinG: null, fatG: null, carbsG: null, fiberG: null, waterMl: allow.waterGoal === false ? null : waterTarget(profile, custom.waterMl), proteinIsFloor: true };
  const none = (notes, missing = []) => ({
    mode: 'none', targets: empty, rate: null, energy: null, protein: null, split: null, limits: qualityLimits(null), perMeal: null,
    effectiveKind: 'maintenance', because: { kcal: [], proteinG: [], fatG: [], carbsG: [], fiberG: [], waterMl: ['F12'] }, notes, missing,
  });

  const why = safety && safety.reasons.length ? safety.reasons.map((r) => ({ rule: r.rule, text: r.message })) : [];
  // No numbers at all for this person (under 18, ED-safe mode): not even hand-entered ones.
  if (allow.manualTargets === false) return none(why.length ? why : [{ rule: 'S4', text: 'Targets are switched off. The food diary still works.' }]);

  // Manual plan: the user's own numbers (or their clinician's). The calorie floor always applies.
  if (plan.mode === 'manual' && plan.manualTargets && Number.isFinite(plan.manualTargets.kcal)) {
    const m = plan.manualTargets;
    let floor = floorFor(profile, kg || 0, { plannedExerciseKcal });
    const guardFloor = safety && safety.limits ? safety.limits.floorKcal : null;
    if (Number.isFinite(guardFloor) && guardFloor > floor.kcal) floor = { kcal: guardFloor, rules: [...floor.rules, 'S9a'] };
    const notes = [];
    let kcal = m.kcal;
    // S4, S5: a hand-entered number does not get around the rules. Where no deficit may run it is
    // held at energy use (unless a care team set it, in a state where that is how targets are
    // meant to arrive); otherwise it is held inside the same deficit limits as the app's own.
    const md = allow.manualDeficit === undefined ? (allow.deficit === false ? false : 'self') : allow.manualDeficit;
    const mayGoUnder = md === 'self' || (md === 'clinician' && !!plan.manualClinician);
    if (!mayGoUnder) {
      if (!(tdeeKcal > 0)) return none(why.length ? why : [{ rule: 'S4', text: 'The app cannot check a target against your energy use yet, so it shows none.' }]);
      if (kcal < tdeeKcal) {
        kcal = tdeeKcal;
        notes.push({ rule: 'S4', text: md === 'clinician'
          ? 'The app is not running a deficit for you, so your own target is held at your estimated energy use. If your care team gave you these numbers, say so below and they will be used.'
          : 'The app is not running a deficit for you at the moment, so your own target is held at your estimated energy use.' });
      }
    } else if (md === 'self' && tdeeKcal > 0 && kg > 0) {
      const lowest = tdeeKcal - deficitCap({ tdeeKcal, kg, profile, limits: (safety && safety.limits) || {} });
      if (kcal < lowest) {
        kcal = lowest;
        notes.push({ rule: 'S5', text: `Your own target is held at ${roundTo(lowest, 10)} kcal: a larger gap below your energy use takes muscle with the fat, and the app does not go beyond its limit.` });
      }
    }
    if (kcal < floor.kcal) {
      kcal = floor.kcal;
      notes.push({ rule: 'D1', text: `The app does not use a target under ${floor.kcal} kcal a day. Lower intakes are for programs supervised by a clinician.` });
    }
    // S12: hand-entered protein above the ceiling for this user stands only when a clinician set it.
    const limits = (safety && safety.limits) || {};
    const basis = basisWeight(kg, profile.heightCm);
    let proteinG = Number.isFinite(m.proteinG) ? m.proteinG : null;
    if (proteinG !== null && basis && Number.isFinite(limits.proteinMaxPerKg) && proteinG > limits.proteinMaxPerKg * basis + 2.5) {
      if (plan.manualClinician) {
        notes.push({ rule: 'S12', text: 'Your protein target is above what the app would set with your health details. It is kept because you recorded that a clinician set these numbers.' });
      } else {
        proteinG = roundTo(limits.proteinMaxPerKg * basis, 5);
        notes.push({ rule: 'S12', text: `With your health details the app keeps protein at or under ${proteinG} g a day. If a clinician gave you a higher figure, say so in More → Targets and it will be used.` });
      }
    }
    const targets = {
      kcal: roundTo(kcal, 10), kcalMin: null,
      proteinG,
      fatG: Number.isFinite(m.fatG) ? m.fatG : null,
      carbsG: Number.isFinite(m.carbsG) ? m.carbsG : null,
      fiberG: Number.isFinite(m.fiberG) ? m.fiberG : fiberTarget(kcal),
      waterMl: allow.waterGoal === false ? null : waterTarget(profile, Number.isFinite(m.waterMl) ? m.waterMl : custom.waterMl),
      proteinIsFloor: m.proteinIsFloor !== false,
    };
    return {
      mode: 'manual', targets, rate: null, energy: null, protein: null, split: null, limits: qualityLimits(targets.kcal), perMeal: null,
      effectiveKind: phaseKind || 'maintenance',
      because: { kcal: ['manual', 'D1'], proteinG: ['manual'], fatG: ['manual'], carbsG: ['manual'], fiberG: ['F7'], waterMl: ['F12'] }, notes, missing: [],
    };
  }

  // No engine targets (not screened yet, pregnancy, very low weight, after surgery, on dialysis …).
  if (allow.targets === false || allow.autoTargets === false) {
    return none(why.length ? why : [{ rule: 'S4', text: 'The app does not generate targets for you. Enter the targets from your care team in More → Targets.' }]);
  }
  const missing = [];
  if (!(kg > 0)) missing.push('weight');
  if (!(profile.heightCm > 0)) missing.push('height');
  if (!Number.isFinite(profile.birthYear)) missing.push('birthYear');
  if (!(tdeeKcal > 0)) missing.push('tdee');
  if (!(kg > 0) || !(tdeeKcal > 0)) return none([{ rule: 'A', text: 'Add your weight, height and year of birth so the app can work out your targets.' }], missing);

  const kind = phaseKind || 'maintenance';
  const wantsDeficit = DEFICIT_PHASES.includes(kind);
  let rate = null;
  if (kind === 'loss' || kind === 'miniCut') rate = lossRate(profile, kg, safety, state.goal ? state.goal.ratePctPerWeek : null);
  else if (kind === 'gain') rate = gainRate(profile, state.goal ? state.goal.ratePctPerWeek : null);

  const energy = calorieTarget({ tdeeKcal, phaseKind: kind, rate, rho, kg, profile, safety, plannedExerciseKcal, kcalOverride });
  const inDeficit = wantsDeficit && energy.deltaKcal < 0;
  const protein = proteinTarget({ profile, kg, today, phaseKind: energy.effectiveKind, inDeficit, safety, chosenPerKg: custom.proteinPerKg, dietStyle: diet.style });
  const split = macroSplit({ kcal: energy.kcal, proteinG: protein.g, basisKg: protein.basisKg, profile, inDeficit, diet, safety, chosenFatPct: custom.fatPct });
  const fiberG = fiberTarget(energy.kcal);
  const waterMl = allow.waterGoal === false ? null : waterTarget(profile, custom.waterMl);

  const notes = [
    ...(safety ? safety.reasons.map((r) => ({ rule: r.rule, text: r.message })) : []),
    ...(rate ? rate.notes : []), ...energy.notes, ...protein.notes, ...split.notes,
  ];
  return {
    mode: 'auto',
    targets: { kcal: energy.kcal, kcalMin: energy.kcalMin, proteinG: protein.g, fatG: split.fatG, carbsG: split.carbsG, fiberG, waterMl, proteinIsFloor: true },
    rate, energy, protein, split, limits: qualityLimits(energy.kcal),
    perMeal: proteinPerMeal(profile, protein.basisKg, protein.g, energy.effectiveKind),
    effectiveKind: energy.effectiveKind,
    because: {
      kcal: [...new Set([...(rate ? rate.because : []), ...energy.because])],
      proteinG: protein.because, fatG: split.because, carbsG: split.because, fiberG: ['F7'], waterMl: ['F12'],
    },
    notes, missing,
  };
}
