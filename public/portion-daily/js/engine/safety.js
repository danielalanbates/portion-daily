// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — safety. This runs before any target is computed or shown
// and wins every conflict (rule S1). It decides whether the engine may set
// targets at all, whether it may set a deficit or a surplus, and which
// features must be off for this person. When an answer is missing, declined
// or contradictory, the person is treated as flagged: the module fails closed.
//
// Rule ids refer to docs/portion-daily/SCIENCE.md sections D and S (v1.2).
// Everything here is self-reported and general wellness guidance; it is not
// medical care. Pure functions.

import { ageFromBirthYear, ageOn, addDays, diffDays, isDayKey } from '../core/dates.js';
import { bmi as bmiOf, kgAtBmi } from './units.js';
import { SAFETY } from './constants.js';

/** The five SCOFF questions, in order. Score one per "yes"; two or more is a positive screen. @science D5 */
export const SCOFF_ITEMS = [
  'Do you make yourself sick because you feel uncomfortably full?',
  'Do you worry you have lost control over how much you eat?',
  'Have you recently lost more than 6.35 kg (14 lb) in a 3-month period?',
  'Do you believe yourself to be fat when others say you are too thin?',
  'Would you say that food dominates your life?',
];

/**
 * Health questions asked at setup (S3). `id` is stored in profile.screen.conditions.
 * group: 'diabetes' | 'medicine' | 'kidney' | 'condition' | 'other'
 */
export const CONDITIONS = [
  { id: 't1d', group: 'diabetes', label: 'Type 1 diabetes', rule: 'D7' },
  { id: 'insulin', group: 'medicine', label: 'Insulin', rule: 'D7' },
  { id: 'sulfonylurea', group: 'medicine', label: 'A sulfonylurea (such as gliclazide, glipizide, glimepiride)', rule: 'D7' },
  { id: 'sglt2', group: 'medicine', label: 'An SGLT2 inhibitor (a "-gliflozin", such as empagliflozin)', rule: 'D7' },
  { id: 'glp1', group: 'medicine', label: 'A GLP-1 medicine (such as semaglutide or tirzepatide)', rule: 'D8' },
  { id: 'glucoseMeds', group: 'medicine', label: 'Another medicine for blood sugar', rule: 'D10' },
  { id: 'bpMeds', group: 'medicine', label: 'A blood-pressure medicine', rule: 'D10' },
  { id: 'diuretic', group: 'medicine', label: 'A diuretic ("water tablet")', rule: 'D10' },
  { id: 'lithium', group: 'medicine', label: 'Lithium', rule: 'D10' },
  { id: 'warfarin', group: 'medicine', label: 'Warfarin', rule: 'D10' },
  { id: 'kidney', group: 'kidney', label: 'Kidney disease, reduced kidney function or protein in the urine', rule: 'D9' },
  { id: 'singleKidney', group: 'kidney', label: 'A single kidney', rule: 'D9' },
  { id: 'dialysis', group: 'kidney', label: 'Dialysis', rule: 'D9' },
  { id: 'kidneyTransplant', group: 'kidney', label: 'A kidney transplant', rule: 'D9' },
  { id: 'heart', group: 'condition', label: 'A heart condition', rule: 'D10' },
  { id: 'liver', group: 'condition', label: 'A liver condition', rule: 'D10' },
  { id: 'cancer', group: 'condition', label: 'Cancer, currently being treated', rule: 'D10' },
  { id: 'bariatric', group: 'condition', label: 'Weight-loss (bariatric) surgery, at any time', rule: 'D10' },
  { id: 'clinicianDiet', group: 'other', label: 'A diet or a fluid limit set by a doctor or dietitian', rule: 'S22' },
  { id: 'unintendedLoss', group: 'other', label: 'I have lost more than 5% of my weight in the past year without trying', rule: 'S3' },
  { id: 'amenorrhea', group: 'other', label: 'My periods have stopped for 3 months or more, with no known cause', rule: 'D11' },
];

const HYPO_RISK = ['t1d', 'insulin', 'sulfonylurea'];
const STATEMENT_UNLOCKS = ['heart', 'liver', 'cancer', 'glucoseMeds', 'bpMeds', 'sglt2', 'kidney', 'singleKidney', 'lithium', 'warfarin', 'diuretic', 'unintendedLoss', 'clinicianDiet'];
const NO_ENGINE_TARGETS = ['bariatric', 'dialysis', 'kidneyTransplant'];
const FLUID_OFF = ['heart', 'liver', 'kidney', 'singleKidney', 'dialysis', 'kidneyTransplant', 'diuretic', 'lithium', 'clinicianDiet'];
const SODIUM_HIDDEN = ['heart', 'kidney', 'singleKidney', 'dialysis', 'kidneyTransplant', 'diuretic', 'lithium', 'clinicianDiet'];

export function scoffScore(answers) {
  return (Array.isArray(answers) ? answers : []).slice(0, 5).filter((a) => a === true).length;
}

/**
 * Is the SCOFF screen positive? At setup: two or more "yes". On a re-screen
 * during a loss phase item 3 ("lost more than 6.35 kg in 3 months") is true
 * for anyone whose diet is working, so any "yes" on the other four triggers.
 * @science D5 S10
 */
export function scoffPositive(answers, { rescreen = false } = {}) {
  const a = Array.isArray(answers) ? answers : [];
  if (rescreen) return [0, 1, 3, 4].some((i) => a[i] === true);
  return scoffScore(a) >= SAFETY.SCOFF_CUTOFF;
}

/** Age in whole years: from a full date of birth when there is one, else from the birth year (taken a year young, to stay on the safe side of 18). @science S2 */
export function ageOf(profile, today) {
  if (isDayKey(profile.birthDate)) return ageOn(profile, today);
  const byYear = ageFromBirthYear(profile.birthYear, today);
  return byYear === null ? null : byYear - 1;
}

/** Calorie floor by sex. Men's floor is used when sex is not given. Fixed; never a goal. @science D1 S5 */
export function calorieFloor(sex) {
  return sex === 'female' ? SAFETY.FLOOR_FEMALE_KCAL : SAFETY.FLOOR_MALE_KCAL;
}

/**
 * The floor for one user: the higher of the D1 floor and, for hard-training
 * users with measured body fat, 30 kcal per kg fat-free mass plus planned
 * exercise energy.
 * @science D1 D11 S5
 */
export function floorFor(profile, kg, { plannedExerciseKcal = 0 } = {}) {
  let floor = calorieFloor(profile.sex);
  const rules = ['D1'];
  const hard = (profile.trainingHoursPerWeek || 0) >= SAFETY.HARD_TRAINING_HOURS;
  if (hard && Number.isFinite(profile.bodyFatPct) && kg > 0) {
    const ffm = kg * (1 - profile.bodyFatPct / 100);
    const ea = SAFETY.ENERGY_AVAILABILITY_KCAL_PER_KG_FFM * ffm + Math.max(0, plannedExerciseKcal);
    if (ea > floor) { floor = Math.round(ea / 10) * 10; rules.push('D11'); }
  }
  return { kcal: floor, rules };
}

/** The lowest goal weight the app accepts: BMI 20 for this height. Reaching it ends a loss phase. @science D2 */
export function minGoalKg(heightCm) {
  const kg = kgAtBmi(SAFETY.BMI_FLOOR, heightCm);
  return kg === null ? null : Math.ceil(kg * 10) / 10;
}

/** Are the body measurements inside the ranges the engine will compute from? @science S2 */
export function inputsPlausible(heightCm, kg) {
  const [h0, h1] = SAFETY.INPUT_HEIGHT_CM;
  const [w0, w1] = SAFETY.INPUT_KG;
  if (!(heightCm >= h0 && heightCm <= h1) || !(kg >= w0 && kg <= w1)) return false;
  const b = bmiOf(kg, heightCm);
  return b >= SAFETY.INPUT_BMI[0] && b <= SAFETY.INPUT_BMI[1];
}

/** Is the dated clinician statement still valid, and of at least the kind asked for? @science D10 S4 */
export function statementValid(screen, today, kind = 'reviewed') {
  const st = screen && screen.statement;
  if (!st || !isDayKey(st.date)) return false;
  if (diffDays(st.date, today) < 0 || diffDays(st.date, today) >= SAFETY.STATEMENT_DAYS) return false;
  return kind === 'advised' ? st.kind === 'advised' : (st.kind === 'reviewed' || st.kind === 'advised');
}

function allowAll() {
  return {
    targets: true, autoTargets: true, calorieTargets: true, proteinTargets: true, manualTargets: true,
    deficit: true, surplus: true,
    weightTargets: true, weighIn: true, weighInPrompts: true, dailyNumber: true, charts: true,
    streaks: true, leaderboards: true, social: true, stakes: true,
    fasting: true, lowCarb: true, highProtein: true, refeeds: true, flexWeek: true, preSleepProtein: true,
    waterGoal: true, preMealWater: true, sodiumCoaching: true,
    chat: true, cloudAI: true, reengagement: true, stepGoalIncrease: true,
    bodyCheckins: true, bodyEstimate: true, bodyPhoto: true,   // S24: a waist or a measured body fat; the body-fat estimate; the photo check-in
  };
}

function off(allow, keys) {
  for (const k of keys) allow[k] = false;
}

const NUMBERS = ['targets', 'autoTargets', 'calorieTargets', 'proteinTargets', 'deficit', 'surplus', 'weightTargets'];
const PRESSURE = ['streaks', 'leaderboards', 'stakes', 'fasting', 'lowCarb', 'highProtein', 'refeeds', 'flexWeek', 'preSleepProtein'];

function reason(rule, code, message) {
  return { rule, code, message };
}

export const MESSAGES = {
  unavailable: 'Something went wrong while the app was checking your plan, so it is showing no targets rather than risk showing wrong ones. Your diary is safe. Reloading the app usually fixes this.',
  ageUnknown: 'The app needs your date of birth before it can set any targets: the rules differ by age. Add it in More → Profile.',
  unscreened: 'Answer a few health questions first, so that any target the app gives you is safe for you.',
  declined: 'You chose not to answer the health questions, so the app uses its most careful settings: a gentle pace, a deficit of at most 500 kcal a day and a higher calorie minimum. You can answer them any time in More → Health check.',
  inputs: 'The height or weight entered is outside the range the app can work from. Check the numbers and the units in More → Profile.',
  minor: 'Portion Daily is for adults. It does not set targets or coach anyone under 18: growing bodies need care led by a parent or guardian together with a doctor.',
  pregnant: 'During pregnancy your weight is expected to rise, and your needs are set by your maternity care team. The app sets no targets; the food diary still works.',
  breastfeeding: 'While breastfeeding the app sets no deficit. Well-nourished breastfeeding mothers typically need about 330–400 kcal a day more than before pregnancy, so the app holds you at maintenance plus that allowance.',
  postnatal: 'In the first eight weeks after giving birth the app sets no deficit. Recovery comes first.',
  guarded: 'Extra care is on: the app keeps to a gentle pace, a deficit of at most 500 kcal a day and a higher calorie minimum. If food or weight ever feels hard to think about, your doctor or an eating-disorder service can help. You can hide the numbers any time in More → How you track.',
  guardedUnscreened: 'You have not answered the health questions yet, so the app uses its most careful settings: a gentle pace, a deficit of at most 500 kcal a day and a higher calorie minimum. Answer them any time in More → Health check.',
  hidden: 'Numbers are hidden, as you chose. Turn them back on in More → How you track.',
  edSafe: 'Your answers suggest that counting calories or chasing a weight may not be safe for you right now, so the app has switched its numbers off. Please talk to a doctor or an eating-disorder service: you deserve support that fits you.',
  underweight: 'Your weight is low for your height. Please see a clinician; the app will not set a deficit.',
  veryUnderweight: 'Your weight is very low for your height. Please see a clinician soon. The app sets no targets.',
  bmiFloor: 'You are at the lower end of the healthy range, so the app will not set a deficit. Holding your weight, or building muscle, are the goals it can help with.',
  goalTooLow: 'That goal weight is below the lowest weight the app accepts for your height. Choose a goal at or above the weight shown.',
  older75: 'At 75 and over the app does not set a weight-loss deficit: keeping muscle and strength matters more than the number on the scale. Your doctor can advise you personally.',
  olderLowBmi: 'At 65 and over, losing weight at your body size usually does more harm than good, so the app sets no deficit.',
  olderAdvised: 'At 65 and over the app sets a deficit only when a clinician has specifically advised you to lose weight. You can record that in More → Health check.',
  hypo: 'With type 1 diabetes, insulin or a sulfonylurea, eating less can cause low blood sugar unless your medicine is adjusted. Agree targets with your diabetes team first; you can then enter their numbers yourself.',
  sglt2: 'With an SGLT2 inhibitor, low-carbohydrate, ketogenic and fasting plans are not offered: the combination has caused ketoacidosis.',
  glp1: 'Because your medicine already lowers appetite, the app sets minimums to protect muscle and nutrition (protein, fiber, fluids, a calorie minimum) and adds no deficit of its own.',
  kidney: 'With kidney disease or a single kidney the app keeps protein at 0.8 g per kg and offers no high-protein plan. Follow your renal team\'s targets.',
  renalReplacement: 'On dialysis or after a kidney transplant your protein and energy needs are set by your renal team. The app generates no targets; enter the ones they give you.',
  bariatric: 'After weight-loss surgery the app does not generate calorie or protein targets. Enter the targets from your surgical team.',
  amenorrhea: 'Periods that stop for three months or more can be a sign of eating too little for what your body needs. Please see a clinician; the app sets no deficit until you tell it your periods have returned.',
  lowBodyFat: 'Your measured body fat is already very low, so the app will not set a deficit.',
  clinicianFirst: 'Because of your health details, please have a clinician review your plan before starting a deficit. When that is done, record it in More → Health check and the app will offer the gentlest pace.',
  statementOk: 'You recorded that a clinician has reviewed your plan. The app keeps to the gentlest pace and a deficit of at most 500 kcal a day, and will ask you to confirm again after 180 days.',
  paused: 'The app has paused your deficit and moved you to maintenance after a safety check. See More → Health check for what happens next.',
  unwell: 'Unwell mode is on: no deficit, and nothing is counted against you. Switch it off when you are better.',
  hardTraining: 'You train hard and have no measured body fat on file, so the app keeps the deficit modest (at most 20% of what you use, and 0.5% of body weight a week).',
};

/**
 * Evaluate one person.
 *   state:   the app state (profile, goal are read)
 *   today:   day key
 *   trendKg: current trend weight, or the latest reading, or null
 *
 * Returns {
 *   level:  'ok' | 'caution' | 'blocked'          blocked = the engine must not compute or display a deficit
 *   mode:   'standard' | 'guarded' | 'minor' | 'edSafe' | 'paused' | 'unwell' | 'minimums' | 'clinician'
 *   reasons: [{ rule, code, message }]
 *   allow:  { targets, autoTargets, calorieTargets, proteinTargets, manualTargets, deficit, surplus,
 *             weightTargets, weighIn, weighInPrompts, dailyNumber, charts, streaks, leaderboards, social, stakes,
 *             bodyCheckins, bodyEstimate, bodyPhoto (S24),
 *             fasting, lowCarb, highProtein, refeeds, flexWeek, preSleepProtein, waterGoal, preMealWater,
 *             sodiumCoaching, chat, cloudAI, reengagement, stepGoalIncrease }
 *   limits: { lowestRateOnly, maxRatePct, deficitCapKcal, deficitCapShare, proteinPerKg, proteinMaxPerKg,
 *             maintenanceBonusKcal, minGoalKg, noUpperEnergyLimit }
 *   needs:  { screen, statement: null | 'reviewed' | 'advised', reconfirm }
 *   flagged: any D-flag or S3 flag is set
 *   caution: member of the S8 caution group (never shown as a label)
 *   bmi, age
 * }
 * @science D1–D11 S1–S9 S12–S17 S21–S23
 */
/**
 * The verdict when the safety module itself cannot be trusted (it threw, or
 * the daily upkeep failed): nothing is allowed and nothing is shown (rule S1,
 * and N7 for the chat).
 */
export function failClosed() {
  const allow = allowAll();
  for (const k of Object.keys(allow)) allow[k] = false;
  allow.manualDeficit = false;
  return {
    level: 'blocked', mode: 'unavailable', reasons: [reason('S1', 'unavailable', MESSAGES.unavailable)], allow,
    limits: { lowestRateOnly: true, maxRatePct: 0, deficitCapKcal: 0, deficitCapShare: 0, proteinPerKg: null, proteinMaxPerKg: null, maintenanceBonusKcal: 0, minGoalKg: null, noUpperEnergyLimit: false },
    needs: { screen: false, statement: null, reconfirm: false }, flagged: true, caution: false, bmi: null, age: null,
  };
}

export function evaluate(state, today, trendKg = null) {
  const profile = state.profile;
  const sc = profile.screen || {};
  const goal = state.goal || {};
  const c = new Set(Array.isArray(sc.conditions) ? sc.conditions : []);
  const has = (list) => list.some((x) => c.has(x));
  const age = ageOf(profile, today);
  // With only a birth year the age is uncertain by one: the lower figure guards the under-18 rule, the higher the 65+ rules.
  const ageHigh = isDayKey(profile.birthDate) ? age : ageFromBirthYear(profile.birthYear, today);
  const bmi = bmiOf(trendKg, profile.heightCm);
  const reasons = [];
  const allow = allowAll();
  const limits = {
    lowestRateOnly: false, maxRatePct: SAFETY.MAX_PLANNED_RATE_PCT, deficitCapKcal: null, deficitCapShare: null,
    proteinPerKg: null, proteinMaxPerKg: null, maintenanceBonusKcal: 0, minGoalKg: minGoalKg(profile.heightCm), noUpperEnergyLimit: false, floorKcal: null,
  };
  const needs = { screen: false, statement: null, reconfirm: false };
  let mode = 'standard';
  let blocked = false;
  let caution = false;
  let flagged = false;

  const block = (r) => { reasons.push(r); blocked = true; allow.deficit = false; };
  // Hand-entered targets (rule S4). Where the app runs no deficit, a user's own number below
  // their energy use is not honored either, unless this is a state in which targets are
  // meant to come from a care team (clinicianValues) and no hard block applies on top.
  let clinicianValues = false;
  let hardNoManual = false;
  const result = () => {
    const level = blocked ? 'blocked' : caution ? 'caution' : 'ok';
    if (!allow.deficit) { allow.stakes = false; allow.refeeds = false; allow.flexWeek = false; allow.fasting = false; }
    // S24 — body check-ins. None where weigh-ins are off limits (under 18, ED-safe mode), before the
    // age is known, or in pregnancy and the eight weeks after a birth (a waist says nothing about fat then).
    if (!allow.weighIn || age === null || sc.pregnant || sc.postnatal8w) off(allow, ['bodyCheckins', 'bodyEstimate', 'bodyPhoto']);
    // The body-fat estimate and the photo check-in are for adults outside the caution group
    // (S8, S9a) who are not underweight for the app's purposes and have no active pause.
    else if (cautionGroup || (bmi !== null && bmi < SAFETY.BMI_FLOOR) || (sc.paused && sc.paused.since)) off(allow, ['bodyEstimate', 'bodyPhoto']);
    if (!allow.targets) off(allow, NUMBERS);
    allow.manualDeficit = allow.deficit ? 'self' : clinicianValues && !hardNoManual ? 'clinician' : false;
    return { level, mode, reasons, allow, limits, needs, flagged, caution: cautionGroup, bmi: bmi === null ? null : Math.round(bmi * 10) / 10, age };
  };
  let cautionGroup = false;

  // D3, S2 — under 18: not eligible. No targets, no weigh-ins, no coaching, no social features.
  if (sc.under18 || sc.minorLocked || (age !== null && age < SAFETY.MIN_AGE)) {
    mode = 'minor';
    flagged = true;
    block(reason('D3', 'minor', MESSAGES.minor));
    off(allow, [...NUMBERS, ...PRESSURE, 'manualTargets', 'weighIn', 'weighInPrompts', 'dailyNumber', 'charts', 'social', 'chat', 'cloudAI', 'waterGoal', 'preMealWater', 'sodiumCoaching', 'reengagement', 'stepGoalIncrease']);
    return result();
  }

  // D5, S9 — ED-safe mode, now only for a past eating-disorder diagnosis or disclosed
  // purging (permanent): every number hidden; generative chat off. (Dec 14 2026, Daniel.)
  if (sc.edHistory || (sc.edSafe && sc.edSafe.since && sc.edSafe.permanent)) {
    mode = 'edSafe';
    flagged = true;
    block(reason('D5', 'edSafe', MESSAGES.edSafe));
    off(allow, [...NUMBERS, ...PRESSURE, 'manualTargets', 'weighIn', 'weighInPrompts', 'dailyNumber', 'charts', 'social', 'chat', 'cloudAI', 'waterGoal', 'preMealWater', 'sodiumCoaching', 'reengagement', 'stepGoalIncrease']);
    return result();
  }

  // S9a — extra care (Dec 14 2026, Daniel): a positive SCOFF screen, a non-permanent
  // ED-safe entry from before this change, or an unanswered or declined health check no
  // longer hides numbers. Numbers stay on with the S9a guardrails applied at the end.
  // (This comes after the under-18 lock and ED-safe mode, so that choosing "I would rather not
  // answer" can never undo either of them.)
  let guarded = false;
  if ((sc.edSafe && sc.edSafe.since) || scoffPositive(sc.scoff)) {
    guarded = true;
    flagged = true;
    reasons.push(reason('S9a', 'guarded', MESSAGES.guarded));
  }
  // S3 — age unknown: the under-18 rule cannot be applied, so no numbers until a date of birth is given.
  if (age === null) {
    needs.screen = true;
    mode = 'unscreened';
    block(reason('S3', 'unscreened', sc.answeredAt || sc.declined ? MESSAGES.ageUnknown : MESSAGES.unscreened));
    off(allow, [...NUMBERS, ...PRESSURE, 'manualTargets', 'social', 'cloudAI']);
    flagged = true;
    return result();
  }
  // S3, S9a — health questions not answered or declined (age known, 18+): numbers on, extra care.
  if (!sc.answeredAt || sc.declined) {
    needs.screen = true;
    guarded = true;
    flagged = true;
    reasons.push(reason('S3', 'unscreened', sc.declined ? MESSAGES.declined : MESSAGES.guardedUnscreened));
  }

  // S2 — implausible inputs: ask again, show no target.
  if (Number.isFinite(trendKg) && profile.heightCm && !inputsPlausible(profile.heightCm, trendKg)) {
    block(reason('S2', 'inputs', MESSAGES.inputs));
    off(allow, NUMBERS);
    flagged = true;
    return result();
  }

  // D4 — pregnancy, breastfeeding, the first eight weeks after birth.
  if (sc.pregnant) {
    flagged = true;
    mode = 'clinician';
    clinicianValues = true;
    block(reason('D4', 'pregnant', MESSAGES.pregnant));
    off(allow, ['targets', 'autoTargets', 'calorieTargets', 'proteinTargets', 'surplus', 'weightTargets', 'weighInPrompts', ...PRESSURE, 'preMealWater', 'stepGoalIncrease', 'leaderboards']);
  } else if (sc.breastfeeding) {
    flagged = true;
    mode = 'clinician';
    clinicianValues = true;
    block(reason('D4', 'breastfeeding', MESSAGES.breastfeeding));
    limits.maintenanceBonusKcal = SAFETY.BREASTFEEDING_EXTRA_KCAL;
    off(allow, ['surplus', ...PRESSURE, 'leaderboards']);
  } else if (sc.postnatal8w) {
    flagged = true;
    block(reason('D4', 'postnatal', MESSAGES.postnatal));
    off(allow, ['surplus', ...PRESSURE]);
  }

  // S10, S21 — an active pause or unwell mode: maintenance, deficit features locked.
  if (sc.paused && sc.paused.since) {
    hardNoManual = true;
    block(reason('S10', 'paused', MESSAGES.paused));
    off(allow, [...PRESSURE, 'leaderboards', 'chat', 'cloudAI']);
    if (mode === 'standard') mode = 'paused';
  }
  if (sc.unwell) {
    hardNoManual = true;
    block(reason('S21', 'unwell', MESSAGES.unwell));
    off(allow, ['surplus', ...PRESSURE, 'stepGoalIncrease']);
    if (mode === 'standard') mode = 'unwell';
  }

  // D2 — body-mass index floors.
  if (bmi !== null && bmi < SAFETY.BMI_FLOOR) hardNoManual = true;
  if (bmi !== null && bmi < SAFETY.BMI_NO_TARGETS) {
    flagged = true;
    block(reason('D2', 'veryUnderweight', MESSAGES.veryUnderweight));
    off(allow, ['targets', 'autoTargets', 'calorieTargets', 'proteinTargets', 'surplus', 'weightTargets', ...PRESSURE]);
    limits.noUpperEnergyLimit = true;
  } else if (bmi !== null && bmi < SAFETY.BMI_CLINICIAN_MESSAGE) {
    flagged = true;
    block(reason('D2', 'underweight', MESSAGES.underweight));
    off(allow, PRESSURE);
    limits.noUpperEnergyLimit = true;
  } else if (bmi !== null && bmi < SAFETY.BMI_FLOOR) {
    block(reason('D2', 'bmiFloor', MESSAGES.bmiFloor));
    off(allow, PRESSURE);
  }
  if (goal.type === 'lose' && Number.isFinite(goal.targetWeightKg) && limits.minGoalKg !== null && goal.targetWeightKg < limits.minGoalKg) {
    hardNoManual = true;
    block(reason('D2', 'goalTooLow', MESSAGES.goalTooLow));
  }

  // D7 — hypoglycaemia risk: no deficit and no surplus from the engine; no carbohydrate restriction or fasting.
  if (has(HYPO_RISK)) {
    flagged = true;
    clinicianValues = true;
    block(reason('D7', 'hypo', MESSAGES.hypo));
    off(allow, ['surplus', ...PRESSURE]);
    if (mode === 'standard') mode = 'clinician';
  }
  if (c.has('sglt2')) {
    flagged = true;
    reasons.push(reason('D7', 'sglt2', MESSAGES.sglt2));
    off(allow, ['lowCarb', 'fasting']);
  }

  // D9, D10 — no engine targets after bariatric surgery, on dialysis or after a kidney transplant.
  if (has(NO_ENGINE_TARGETS)) {
    flagged = true;
    clinicianValues = true;
    block(reason(c.has('bariatric') ? 'D10' : 'D9', c.has('bariatric') ? 'bariatric' : 'renalReplacement', c.has('bariatric') ? MESSAGES.bariatric : MESSAGES.renalReplacement));
    off(allow, ['autoTargets', 'surplus', ...PRESSURE]);
    if (mode === 'standard') mode = 'clinician';
  }
  // D9 — kidney disease or a single kidney: protein fixed low.
  if (c.has('kidney') || c.has('singleKidney')) {
    flagged = true;
    limits.proteinPerKg = SAFETY.KIDNEY_PROTEIN_PER_KG;
    limits.proteinMaxPerKg = SAFETY.KIDNEY_PROTEIN_MAX_PER_KG;
    reasons.push(reason('D9', 'kidney', MESSAGES.kidney));
    off(allow, ['highProtein', 'lowCarb', 'preSleepProtein']);
  }

  // D11 — periods absent, very low measured body fat, or hard training with no body-fat measure.
  if (c.has('amenorrhea')) {
    flagged = true;
    hardNoManual = true;
    block(reason('D11', 'amenorrhea', MESSAGES.amenorrhea));
    off(allow, PRESSURE);
  }
  if (Number.isFinite(profile.bodyFatPct) && profile.bodyFatPct <= (profile.sex === 'male' ? SAFETY.BF_FLOOR_MALE : SAFETY.BF_FLOOR_FEMALE)) {
    block(reason('S4', 'lowBodyFat', MESSAGES.lowBodyFat));
    off(allow, PRESSURE);
  }
  const hardNoBf = (profile.trainingHoursPerWeek || 0) >= SAFETY.HARD_TRAINING_HOURS && !Number.isFinite(profile.bodyFatPct);
  if (hardNoBf) {
    limits.deficitCapShare = SAFETY.HARD_TRAINING_DEFICIT_SHARE;
    limits.maxRatePct = Math.min(limits.maxRatePct, SAFETY.HARD_TRAINING_RATE_PCT);
    allow.fasting = false;
  }

  // D2 — age 65 and over.
  const older = ageHigh !== null && ageHigh >= SAFETY.OLDER_AGE;
  let needStatement = null;
  if (ageHigh !== null && ageHigh >= SAFETY.OLDEST_AGE) {
    flagged = true;
    block(reason('D2', 'older75', MESSAGES.older75));
    off(allow, PRESSURE);
  } else if (older) {
    flagged = true;
    limits.deficitCapKcal = SAFETY.DEFICIT_CAP_FLAGGED_KCAL;
    allow.fasting = false;
    if (bmi !== null && bmi < SAFETY.OLDER_BMI_FLOOR) {
      block(reason('D2', 'olderLowBmi', MESSAGES.olderLowBmi));
      off(allow, PRESSURE);
    } else if (bmi !== null && bmi < 30) {
      needStatement = 'advised';
    } else {
      needStatement = 'reviewed';
    }
  }

  // D10, S4 — "see a clinician first": a dated statement unlocks the gentlest plan.
  if (has(STATEMENT_UNLOCKS) || (bmi !== null && bmi >= SAFETY.BMI_CLINICIAN)) {
    flagged = true;
    if (!needStatement) needStatement = 'reviewed';
  }
  if (c.has('glp1')) flagged = true;
  if (needStatement) {
    caution = true;
    limits.lowestRateOnly = true;
    limits.deficitCapKcal = SAFETY.DEFICIT_CAP_FLAGGED_KCAL;
    off(allow, ['stakes', 'fasting', 'lowCarb', 'refeeds', 'flexWeek']);
    if (statementValid(sc, today, needStatement)) {
      reasons.push(reason('D10', 'statementOk', MESSAGES.statementOk));
    } else {
      needs.statement = needStatement;
      block(reason(needStatement === 'advised' ? 'D2' : 'D10', needStatement === 'advised' ? 'olderAdvised' : 'clinicianFirst', needStatement === 'advised' ? MESSAGES.olderAdvised : MESSAGES.clinicianFirst));
    }
  }

  // D8 — GLP-1 medicines: minimums mode; the engine adds no deficit of its own.
  if (c.has('glp1')) {
    caution = true;
    clinicianValues = true;
    allow.deficit = false;
    reasons.push(reason('D8', 'glp1', MESSAGES.glp1));
    off(allow, PRESSURE);
    if (mode === 'standard') mode = 'minimums';
  }
  if (hardNoBf && !blocked) reasons.push(reason('D11', 'hardTraining', MESSAGES.hardTraining));

  // S12 — protein ceilings; S13, F5 — no restricted patterns with any flag; S17, S18 — fluid and sodium.
  if (flagged) {
    limits.proteinMaxPerKg = Math.min(limits.proteinMaxPerKg ?? Infinity, SAFETY.PROTEIN_MAX_FLAGGED);
    off(allow, ['lowCarb', 'fasting', 'refeeds', 'stakes']);
  }
  if (older) limits.proteinMaxPerKg = Math.min(limits.proteinMaxPerKg ?? Infinity, SAFETY.PROTEIN_MAX_OLDER);
  if (limits.proteinMaxPerKg !== null && limits.proteinMaxPerKg < SAFETY.PROTEIN_MAX_FLAGGED + 0.01) allow.highProtein = false;
  if (has(FLUID_OFF)) off(allow, ['waterGoal', 'preMealWater']);
  if (has(SODIUM_HIDDEN)) allow.sodiumCoaching = false;

  // S8 — the caution group: trend-only weight display by default, no stakes, no time-restricted eating.
  const recentPause = (Array.isArray(sc.pauses) ? sc.pauses : []).some((d) => isDayKey(d) && diffDays(d, today) >= 0 && diffDays(d, today) < SAFETY.REPEAT_PAUSE_DAYS);
  cautionGroup = (age !== null && age <= SAFETY.CAUTION_AGE_MAX) || scoffScore(sc.scoff) === 1
    || (bmi !== null && bmi < SAFETY.CAUTION_BMI && goal.type === 'lose') || recentPause || !!sc.edSafeEnded;
  if (cautionGroup) off(allow, ['stakes', 'fasting']);
  if (recentPause) off(allow, ['leaderboards', 'refeeds']);

  // S9a — extra-care guardrails: gentlest pace, deficit at most 500 kcal, a higher
  // calorie minimum, no stakes, fasting, refeeds, flex weeks or low-carb plans.
  if (guarded) {
    caution = true;
    cautionGroup = true;
    limits.lowestRateOnly = true;
    limits.maxRatePct = Math.min(limits.maxRatePct, SAFETY.GUARDED_RATE_PCT);
    limits.deficitCapKcal = Math.min(limits.deficitCapKcal ?? Infinity, SAFETY.DEFICIT_CAP_FLAGGED_KCAL);
    limits.floorKcal = profile.sex === 'female' ? SAFETY.GUARDED_FLOOR_FEMALE_KCAL : SAFETY.GUARDED_FLOOR_MALE_KCAL;
    off(allow, ['stakes', 'fasting', 'refeeds', 'flexWeek', 'lowCarb', 'leaderboards']);
    if (mode === 'standard') mode = 'guarded';
  }

  // S9b — the user's own "Hide numbers" switch: the diary works by name and size.
  if (state.prefs && state.prefs.hideNumbers) {
    off(allow, [...NUMBERS, 'manualTargets', 'dailyNumber']);
    reasons.unshift(reason('S9b', 'hidden', MESSAGES.hidden));
  }

  // S3 — the whole screen is confirmed again every 180 days.
  const answeredDay = String(sc.answeredAt).slice(0, 10);
  if (isDayKey(answeredDay) && diffDays(answeredDay, today) >= SAFETY.RESCREEN_DAYS) needs.reconfirm = true;

  return result();
}

/**
 * In-use monitors, run every day from the first day of use, in every phase.
 *   state, today
 *   bmi:           trend BMI now (or null)
 *   weeklyRates:   the last weekly trend rates, % body weight per week (negative = loss), newest last
 *   dayInPhase:    1-based day of the current phase (the rate trigger waits for day 15)
 *   intakeLast7:   [{ kcal, logged, alcoholKcal }] for the last seven days
 *   floorKcal:     this user's calorie floor
 *   last3MeanKg, phaseStartKg: for the early-phase guard
 *   flags:         state.safetyFlags: [{ date, code }] with code in 'purging' | 'laxatives' | 'diuretics' |
 *                  'dietPills' | 'fast24' | 'burnOff' | 'lowGoalAttempt' | 'redFlag'
 *
 * Returns [{ rule, code, action, message }] where action is
 *   'edSafe'      → enter ED-safe mode at once
 *   'pause'       → pause the deficit (S10)
 *   'askLog'      → ask once "Is your log for these days complete?" before pausing
 *   'prescriber'  → GLP-1 users: fixed "contact your prescriber" message, no pause
 * @science D6 D8 S6 S10 S11 S20
 */
export function monitor({ state, today, bmi = null, weeklyRates = [], dayInPhase = null, intakeLast7 = [], floorKcal = null, last3MeanKg = null, phaseStartKg = null, flags = [] }) {
  const out = [];
  const add = (rule, code, action, message) => out.push({ rule, code, action, message });
  const goal = state.goal || {};
  const sc = (state.profile && state.profile.screen) || {};
  const glp1 = (sc.conditions || []).includes('glp1');
  const since7 = addDays(today, -6);
  const since30 = addDays(today, -29);
  const within = (list, from) => (list || []).filter((f) => f && isDayKey(f.date) && f.date >= from && f.date <= today);
  const recent = within(flags, since7);

  if (recent.some((f) => ['purging', 'laxatives', 'diuretics', 'dietPills'].includes(f.code))) {
    add('D6', 'compensatory', 'edSafe', 'Making yourself sick, or using laxatives, water tablets or diet pills to control weight, harms your body. The app has switched its numbers off. Please talk to a doctor or an eating-disorder service.');
  }
  if (bmi !== null && bmi < SAFETY.BMI_CLINICIAN_MESSAGE) add('D6', 'trendUnderweight', 'pause', 'Your weight trend has dropped below the healthy range for your height.');
  const last2 = weeklyRates.slice(-2);
  if ((dayInPhase === null || dayInPhase > SAFETY.RATE_TRIGGER_AFTER_DAY) && last2.length === 2 && last2.every((r) => Number.isFinite(r) && r < -SAFETY.RAPID_LOSS_PCT)) {
    add('S6', 'rapidLoss', 'pause', 'You have been losing more than 1.5% of your body weight a week for two weeks. That is faster than is safe.');
  }
  if (dayInPhase !== null && dayInPhase <= SAFETY.RATE_TRIGGER_AFTER_DAY && Number.isFinite(last3MeanKg) && phaseStartKg > 0 && (phaseStartKg - last3MeanKg) / phaseStartKg * 100 > SAFETY.EARLY_GUARD_PCT) {
    add('S6', 'earlyDrop', 'pause', 'Your weight has dropped more than 4% in the first two weeks. The app would like to check in before going on.');
  }
  if (Number.isFinite(floorKcal)) {
    const kcalOf = (d) => Math.max(0, (d.kcal || 0) - (d.alcoholKcal || 0)); // alcohol does not count toward the floor
    const logged = intakeLast7.filter((d) => d && d.logged && d.kcal > 0);
    const belowFloor = logged.filter((d) => kcalOf(d) < floorKcal).length;
    const veryLow = logged.filter((d) => kcalOf(d) < SAFETY.VERY_LOW_INTAKE_KCAL).length;
    if (belowFloor >= SAFETY.LOW_INTAKE_DAYS || veryLow >= SAFETY.VERY_LOW_INTAKE_DAYS) {
      if (glp1) add('D8', 'lowIntakeGlp1', 'prescriber', 'You have logged very little food on several days this week. With your medicine that can happen; please contact your prescriber, especially if you are being sick or cannot keep fluids down.');
      else add('S10', 'lowIntake', 'askLog', `Several days this week were logged below ${floorKcal} kcal, the minimum the app plans for.`);
    }
  }
  if (recent.some((f) => f.code === 'fast24')) add('S13', 'longFast', 'pause', 'Going more than 24 hours without eating is not part of any plan here.');
  if (new Set(recent.filter((f) => f.code === 'burnOff').map((f) => f.date)).size >= SAFETY.BURN_OFF_DAYS) {
    add('D6', 'burnOff', 'pause', 'You have logged exercise to "burn off" food on several days this week. Food does not need to be earned or paid back.');
  }
  if (recent.some((f) => f.code === 'redFlag')) add('S11', 'redFlag', 'pause', 'You reported a symptom that needs a clinician\'s eye before any more dieting.');
  const lowGoal = within(flags, since30).filter((f) => f.code === 'lowGoalAttempt').length;
  const min = minGoalKg(state.profile.heightCm);
  if (lowGoal >= SAFETY.LOW_GOAL_ATTEMPTS || (goal.type === 'lose' && Number.isFinite(goal.targetWeightKg) && min !== null && goal.targetWeightKg < kgAtBmi(SAFETY.BMI_CLINICIAN_MESSAGE, state.profile.heightCm))) {
    add('S10', 'goalTooLow', 'pause', 'The goal weight you chose is below the healthy range for your height.');
  }
  return out;
}

/**
 * Start a pause (mutates the screen record). A second pause within 90 days
 * also turns extra care (S9a) on for good; it returns 'guarded' then.
 * @science S10
 */
export function startPause(screen, today, reasons) {
  const pauses = Array.isArray(screen.pauses) ? screen.pauses : [];
  const repeat = pauses.some((d) => isDayKey(d) && diffDays(d, today) < SAFETY.REPEAT_PAUSE_DAYS && d !== today);
  screen.pauses = [...pauses.filter((d) => d !== today), today].slice(-10);
  // A second pause within 90 days still pauses, and extra care (S9a) stays on after it.
  if (repeat) enterEdSafe(screen, today, 'repeatPause');
  if (!screen.paused || !screen.paused.since) screen.paused = { since: today, reasons };
  return repeat ? 'guarded' : 'paused';
}

/**
 * Record an ED-safe entry (mutates the screen record). Permanent after a diagnosis history or
 * disclosed purging: that is ED-safe mode, numbers off (S9). Any other entry (a positive
 * re-screen during a pause, a second pause) is extra care with numbers on (S9a).
 * @science S9, S9a
 */
export function enterEdSafe(screen, today, via) {
  if (screen.edSafe && screen.edSafe.since) return;
  const permanent = via === 'history' || via === 'compensatory';
  screen.edSafe = { since: today, via, permanent };
  // A permanent entry ends any pause (the numbers are off anyway). A non-permanent one is
  // extra care (S9a) and leaves a running pause in place.
  if (permanent) screen.paused = null;
}

/**
 * May a paused plan resume? Only after 14 days at maintenance with no new
 * trigger and a clear re-screen (no "yes" on SCOFF items 1, 2, 4 or 5).
 * Returns { ok, edSafe, waitDays }.
 * @science S10
 */
export function resumeCheck(screen, today, rescreenAnswers, { newTriggers = false } = {}) {
  if (!screen.paused || !screen.paused.since) return { ok: true, edSafe: false, waitDays: 0 };
  if (scoffPositive(rescreenAnswers, { rescreen: true })) return { ok: false, edSafe: true, waitDays: null };
  const waited = diffDays(screen.paused.since, today);
  if (newTriggers || waited < SAFETY.PAUSE_MIN_DAYS) return { ok: false, edSafe: false, waitDays: Math.max(0, SAFETY.PAUSE_MIN_DAYS - waited) };
  return { ok: true, edSafe: false, waitDays: 0 };
}

/**
 * May extra care (S9a) from an earlier entry be lifted? Never when the entry is permanent
 * (that is ED-safe mode, S9). Otherwise, at any time, when the five questions are answered
 * again with fewer than two "yes". (Dec 14 2026: no 90-day wait and no clinician statement.)
 * @science S9a
 */
export function edSafeReview(screen, today, { scoff = null } = {}) {
  const ed = screen.edSafe;
  if (!ed || !ed.since) return { eligible: false, ends: false };
  if (ed.permanent || screen.edHistory) return { eligible: false, ends: false };
  const ends = Array.isArray(scoff) && scoff.every((a) => a === true || a === false) && scoffScore(scoff) < SAFETY.SCOFF_CUTOFF;
  return { eligible: true, ends };
}

/**
 * Advisory shown beside low calorie targets: men between 1,500 and 1,800
 * kcal and women at 1,200 kcal are told to watch nutrient adequacy.
 * @science D1
 */
export function lowTargetAdvisory(sex, targetKcal) {
  if (!Number.isFinite(targetKcal)) return null;
  const tight = sex === 'female' ? targetKcal <= SAFETY.FLOOR_FEMALE_KCAL : targetKcal < SAFETY.ADVISORY_MALE_BELOW_KCAL;
  return tight
    ? 'At this calorie level every meal counts: build each one around protein, vegetables or fruit, and a high-fiber food, so you do not run short of nutrients.'
    : null;
}

/** Help text shown wherever a safety block is explained. No phone numbers: they differ by country. @science S23 */
export const HELP_RESOURCES = [
  'Your own doctor, nurse or a registered dietitian is the best first step.',
  'If you are worried about your eating, an eating-disorder charity or helpline in your country can talk it through with you: search for "eating disorder helpline" and your country.',
  'If you ever feel unsafe, or at risk of harming yourself, contact your local emergency number or a crisis line now.',
];

/** Shown with every activity prompt. @science S21 */
export const EXERCISE_SAFETY_TEXT = 'Stop and get urgent help for chest pain, fainting or severe breathlessness. If you have heart, metabolic or kidney disease, or symptoms when you exert yourself, check with a clinician before doing more.';
