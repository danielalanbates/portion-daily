// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the safety gate and daily targets (SCIENCE.md sections C, D, E, F).
import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState } from '../../public/portion-daily/js/core/schema.js';
import * as S from '../../public/portion-daily/js/engine/safety.js';
import * as T from '../../public/portion-daily/js/engine/targets.js';

const TODAY = '2026-12-04';
const NOW = new Date(2026, 11, 4, 12);

/** A screened adult; override any part. */
function person({ profile = {}, screen = {}, goal = {}, plan = {}, prefs = {} } = {}) {
  const s = defaultState(NOW);
  Object.assign(s.profile, { sex: 'male', birthDate: '1996-06-15', birthYear: 1996, heightCm: 180, activity: 'moderate', resistanceTraining: true, trainingYears: 2 }, profile);
  Object.assign(s.profile.screen, { answeredAt: '2026-12-01T00:00:00.000Z' }, screen);
  Object.assign(s.goal, { type: 'lose' }, goal);
  Object.assign(s.plan, plan);
  Object.assign(s.prefs.diet, prefs.diet || {});
  return s;
}
const run = (state, kg, tdeeKcal, phaseKind = 'loss', extra = {}) => {
  const safety = S.evaluate(state, TODAY, kg);
  return { safety, out: T.computeTargets({ state, today: TODAY, kg, tdeeKcal, phaseKind, safety, ...extra }) };
};
const codes = (safety) => safety.reasons.map((r) => r.code);

// ---------------- safety ----------------

test('S3, S9a: a skipped health check keeps numbers on, with extra care', () => {
  for (const screen of [{ answeredAt: null }, { declined: true }]) {
    const r = S.evaluate(person({ screen }), TODAY, 90);
    assert.equal(r.level, 'caution');
    assert.equal(r.mode, 'guarded');
    assert.equal(r.needs.screen, true);
    for (const k of ['targets', 'deficit', 'manualTargets', 'cloudAI', 'chat']) assert.notEqual(r.allow[k], false, k);
    for (const k of ['stakes', 'fasting', 'refeeds', 'lowCarb']) assert.equal(r.allow[k], false, k);
    assert.equal(r.limits.deficitCapKcal, 500);
    assert.equal(r.limits.lowestRateOnly, true);
    assert.equal(r.limits.floorKcal, 1800);
  }
  assert.equal(S.evaluate(person({ profile: { sex: 'female' }, screen: { answeredAt: null } }), TODAY, 70).limits.floorKcal, 1500);
});

test('S9a: extra care is applied to the numbers: a 500 kcal cap and a higher minimum, typed or generated', () => {
  const flagged = person({ screen: { scoff: [true, true, false, false, false] } });
  const r = run(flagged, 120, 3300);
  assert.equal(r.safety.mode, 'guarded');
  assert.equal(r.out.mode, 'auto');
  assert.ok(r.out.targets.kcal >= 3300 - 500, String(r.out.targets.kcal));
  assert.ok(r.out.notes.some((n) => n.rule === 'S9a' && /500 kcal/.test(n.text)), 'the plan says extra care set the cut');
  assert.ok(!r.out.notes.some((n) => n.rule === 'C2'), 'no generic cap note in extra care');
  const small = run(person({ profile: { sex: 'female' }, screen: { answeredAt: null } }), 70, 1900);
  assert.ok(small.out.targets.kcal >= 1500, String(small.out.targets.kcal));
  const typed = { mode: 'manual', manualTargets: { kcal: 1200, proteinG: 100, fatG: null, carbsG: null, fiberG: null, waterMl: null, proteinIsFloor: true } };
  const m = run(person({ screen: { answeredAt: null }, plan: typed }), 90, 2620);
  assert.equal(m.out.mode, 'manual');
  assert.ok(m.out.targets.kcal >= 2120, String(m.out.targets.kcal));
});

test('S9b: the user can hide the numbers', () => {
  const st = person(); st.prefs.hideNumbers = true;
  const r = S.evaluate(st, TODAY, 90);
  for (const k of ['targets', 'calorieTargets', 'manualTargets', 'dailyNumber']) assert.equal(r.allow[k], false, k);
  assert.equal(r.reasons[0].code, 'hidden');
});

test('a healthy screened adult is ok', () => {
  const r = S.evaluate(person(), TODAY, 90);
  assert.equal(r.level, 'ok');
  assert.equal(r.mode, 'standard');
  assert.deepEqual(r.reasons, []);
  assert.equal(r.bmi, 27.8);
  assert.equal(r.age, 30);
  assert.equal(r.flagged, false);
  assert.equal(r.caution, false);
  assert.ok(Object.values(r.allow).every(Boolean));
  assert.equal(r.limits.maxRatePct, 1);
  assert.equal(r.limits.proteinMaxPerKg, null);
});

test('S2: age comes from the date of birth; a birth year alone is read a year young', () => {
  assert.equal(S.ageOf({ birthDate: '2008-12-05' }, TODAY), 17);
  assert.equal(S.ageOf({ birthDate: '2008-12-04' }, TODAY), 18);
  assert.equal(S.ageOf({ birthYear: 2008 }, TODAY), 17);
  assert.equal(S.ageOf({}, TODAY), null);
  assert.equal(S.inputsPlausible(180, 90), true);
  assert.equal(S.inputsPlausible(110, 60), false);
  assert.equal(S.inputsPlausible(180, 25), false);
  assert.equal(S.inputsPlausible(150, 250), false);   // BMI 111
});

test('D3: under 18 is not eligible: no targets, no weigh-ins, no coaching, no social features', () => {
  for (const s of [person({ profile: { birthDate: '2010-03-01' } }), person({ screen: { under18: true } }), person({ screen: { minorLocked: true } })]) {
    const r = S.evaluate(s, TODAY, 70);
    assert.equal(r.mode, 'minor');
    assert.equal(r.level, 'blocked');
    assert.deepEqual(codes(r), ['minor']);
    for (const k of ['targets', 'manualTargets', 'weighIn', 'charts', 'chat', 'cloudAI', 'social', 'stakes', 'leaderboards', 'streaks']) assert.equal(r.allow[k], false, k);
  }
});

test('D4: pregnancy means no targets at all; breastfeeding and the weeks after birth mean no deficit', () => {
  const preg = S.evaluate(person({ profile: { sex: 'female' }, screen: { pregnant: true } }), TODAY, 70);
  assert.equal(preg.level, 'blocked');
  assert.equal(preg.allow.targets, false);
  assert.equal(preg.allow.weighInPrompts, false);
  assert.equal(preg.allow.manualTargets, true);        // maternity care may set numbers
  const bf = S.evaluate(person({ profile: { sex: 'female' }, screen: { breastfeeding: true } }), TODAY, 70);
  assert.equal(bf.level, 'blocked');
  assert.equal(bf.allow.targets, true);
  assert.equal(bf.limits.maintenanceBonusKcal, 400);
  const post = S.evaluate(person({ profile: { sex: 'female' }, screen: { postnatal8w: true } }), TODAY, 70);
  assert.deepEqual(codes(post), ['postnatal']);
  assert.equal(post.allow.deficit, false);
});

test('D5/S9: ED-safe mode hides every number, switches the chat off, and cannot be left by re-answering', () => {
  for (const screen of [{ edHistory: true }, { edSafe: { since: '2026-11-01', via: 'compensatory', permanent: true } }]) {
    const r = S.evaluate(person({ screen }), TODAY, 70);
    assert.equal(r.mode, 'edSafe');
    for (const k of ['targets', 'manualTargets', 'deficit', 'weightTargets', 'weighIn', 'weighInPrompts', 'charts', 'streaks', 'leaderboards', 'stakes', 'chat', 'cloudAI', 'reengagement', 'waterGoal']) assert.equal(r.allow[k], false, k);
  }
  // a positive screen, or an older non-permanent entry, is extra care with numbers on (S9a)
  assert.equal(S.evaluate(person({ screen: { scoff: [true, true, false, false, false] } }), TODAY, 70).mode, 'guarded');
  assert.equal(S.evaluate(person({ screen: { scoff: [false, false, false, false, false], edSafe: { since: '2026-11-01', via: 'scoff', permanent: false } } }), TODAY, 70).mode, 'guarded');
  assert.equal(S.scoffScore([true, false, true, true, false]), 3);
  assert.equal(S.scoffPositive([false, false, true, false, false], { rescreen: true }), false);
  assert.equal(S.scoffPositive([false, true, false, false, false], { rescreen: true }), true);
  assert.equal(S.SCOFF_ITEMS.length, 5);
  // review: never when permanent; extra care lifts at any time with fewer than two "yes"
  const perm = { edSafe: { since: '2026-06-01', via: 'history', permanent: true } };
  assert.deepEqual(S.edSafeReview(perm, TODAY, { scoff: [false, false, false, false, false] }), { eligible: false, ends: false });
  const temp = { edSafe: { since: '2026-12-01', via: 'scoff', permanent: false } };
  assert.equal(S.edSafeReview(temp, TODAY).ends, false);
  assert.deepEqual(S.edSafeReview(temp, TODAY, { scoff: [false, false, true, false, false] }), { eligible: true, ends: true });
  assert.equal(S.edSafeReview(temp, TODAY, { scoff: [true, false, true, false, false] }).ends, false);
});

test('D2: no deficit under BMI 20; a clinician message under 18.5; no targets at all under 16', () => {
  assert.equal(S.minGoalKg(180), 64.8);
  const b195 = S.evaluate(person(), TODAY, 63.2);                        // BMI 19.5
  assert.deepEqual(codes(b195), ['bmiFloor']);
  assert.equal(b195.level, 'blocked');
  assert.equal(b195.allow.targets, true);
  assert.equal(b195.allow.surplus, true);
  const b182 = S.evaluate(person(), TODAY, 59);                          // BMI 18.2
  assert.deepEqual(codes(b182), ['underweight']);
  assert.equal(b182.limits.noUpperEnergyLimit, true);
  const b155 = S.evaluate(person(), TODAY, 50.2);                        // BMI 15.5
  assert.deepEqual(codes(b155), ['veryUnderweight']);
  assert.equal(b155.allow.targets, false);
  assert.equal(b155.allow.surplus, false);
  assert.deepEqual(codes(S.evaluate(person({ goal: { targetWeightKg: 62 } }), TODAY, 80)), ['goalTooLow']);
  assert.equal(S.evaluate(person({ goal: { targetWeightKg: 65 } }), TODAY, 80).level, 'ok');
});

test('D2/D10: 65 and over — blocked under BMI 25, a clinician\'s advice needed up to 30, a review above; 75 and over never', () => {
  const at = (birthDate, kg, screen = {}) => S.evaluate(person({ profile: { birthDate }, screen }), TODAY, kg);
  const thin = at('1958-01-01', 78);                                     // 68 years, BMI 24.1
  assert.ok(codes(thin).includes('olderLowBmi'));
  assert.equal(thin.needs.statement, null);                              // no statement can lift it
  const mid = at('1958-01-01', 90);                                      // BMI 27.8
  assert.equal(mid.needs.statement, 'advised');
  assert.equal(mid.level, 'blocked');
  assert.equal(at('1958-01-01', 90, { statement: { kind: 'reviewed', date: '2026-11-01' } }).level, 'blocked');   // "reviewed" is not enough here
  const advised = at('1958-01-01', 90, { statement: { kind: 'advised', date: '2026-11-01' } });
  assert.equal(advised.level, 'caution');
  assert.equal(advised.allow.deficit, true);
  assert.equal(advised.limits.lowestRateOnly, true);
  assert.equal(advised.limits.deficitCapKcal, 500);
  assert.equal(advised.limits.proteinMaxPerKg, 1.5);
  assert.equal(advised.allow.stakes, false);
  const big = at('1958-01-01', 100);                                     // BMI 30.9
  assert.equal(big.needs.statement, 'reviewed');
  const oldest = at('1950-01-01', 100, { statement: { kind: 'advised', date: '2026-11-01' } });
  assert.ok(codes(oldest).includes('older75'));
  assert.equal(oldest.level, 'blocked');
  // the statement lapses after 180 days
  assert.equal(S.statementValid({ statement: { kind: 'reviewed', date: '2026-06-08' } }, TODAY), true);
  assert.equal(S.statementValid({ statement: { kind: 'reviewed', date: '2026-06-07' } }, TODAY), false);
  assert.equal(S.statementValid({ statement: { kind: 'reviewed', date: '2026-11-01' } }, TODAY, 'advised'), false);
  assert.equal(S.statementValid({}, TODAY), false);
});

test('D7: insulin, sulfonylureas and type 1 diabetes block a deficit and a surplus; SGLT2 inhibitors block carbohydrate restriction', () => {
  for (const c of ['t1d', 'insulin', 'sulfonylurea']) {
    const r = S.evaluate(person({ screen: { conditions: [c] } }), TODAY, 90);
    assert.equal(r.level, 'blocked', c);
    for (const k of ['deficit', 'surplus', 'lowCarb', 'fasting']) assert.equal(r.allow[k], false, `${c} ${k}`);
    assert.equal(r.allow.manualTargets, true);
  }
  const sglt2 = S.evaluate(person({ screen: { conditions: ['sglt2'] } }), TODAY, 90);
  assert.equal(sglt2.allow.lowCarb, false);
  assert.equal(sglt2.needs.statement, 'reviewed');
});

test('D8: GLP-1 users are not blocked but get no engine-added deficit', () => {
  const r = S.evaluate(person({ screen: { conditions: ['glp1'] } }), TODAY, 90);
  assert.equal(r.level, 'caution');
  assert.equal(r.mode, 'minimums');
  assert.equal(r.allow.deficit, false);
  assert.equal(r.allow.targets, true);
  assert.equal(r.limits.proteinMaxPerKg, 1.6);
});

test('D9/D10: kidney disease fixes protein and needs a review; dialysis, transplant and surgery mean no engine targets', () => {
  const k = S.evaluate(person({ screen: { conditions: ['kidney'], statement: { kind: 'reviewed', date: '2026-11-20' } } }), TODAY, 90);
  assert.equal(k.limits.proteinPerKg, 0.8);
  assert.equal(k.limits.proteinMaxPerKg, 1.3);
  assert.equal(k.allow.highProtein, false);
  assert.equal(k.allow.waterGoal, false);
  assert.equal(k.allow.sodiumCoaching, false);
  assert.equal(k.level, 'caution');
  assert.equal(S.evaluate(person({ screen: { conditions: ['singleKidney'] } }), TODAY, 90).needs.statement, 'reviewed');
  for (const c of ['bariatric', 'dialysis', 'kidneyTransplant']) {
    const r = S.evaluate(person({ screen: { conditions: [c], statement: { kind: 'advised', date: '2026-11-20' } } }), TODAY, 90);
    assert.equal(r.allow.autoTargets, false, c);
    assert.equal(r.allow.deficit, false, c);
    assert.equal(r.level, 'blocked', c);
  }
  assert.equal(S.evaluate(person(), TODAY, 131).needs.statement, 'reviewed');   // BMI 40.4
  for (const c of ['heart', 'liver', 'cancer', 'bpMeds', 'glucoseMeds', 'lithium', 'warfarin', 'diuretic', 'unintendedLoss', 'clinicianDiet']) {
    const r = S.evaluate(person({ screen: { conditions: [c] } }), TODAY, 90);
    assert.deepEqual([r.level, r.needs.statement, r.flagged], ['blocked', 'reviewed', true], c);
    assert.equal(r.allow.lowCarb, false, c);
  }
  assert.ok(S.CONDITIONS.every((c) => c.id && c.label && c.group && /^[DS]\d+$/.test(c.rule)));
});

test('D11/S4: absent periods and very low body fat block a deficit; hard training without a body-fat measure is capped', () => {
  assert.ok(codes(S.evaluate(person({ profile: { sex: 'female' }, screen: { conditions: ['amenorrhea'] } }), TODAY, 70)).includes('amenorrhea'));
  assert.ok(codes(S.evaluate(person({ profile: { bodyFatPct: 8 } }), TODAY, 75)).includes('lowBodyFat'));
  assert.equal(S.evaluate(person({ profile: { bodyFatPct: 9 } }), TODAY, 75).level, 'ok');
  assert.ok(codes(S.evaluate(person({ profile: { sex: 'female', bodyFatPct: 16 } }), TODAY, 70)).includes('lowBodyFat'));
  const hard = S.evaluate(person({ profile: { trainingHoursPerWeek: 6 } }), TODAY, 90);
  assert.equal(hard.level, 'ok');
  assert.equal(hard.limits.deficitCapShare, 0.2);
  assert.equal(hard.limits.maxRatePct, 0.5);
  assert.equal(S.evaluate(person({ profile: { trainingHoursPerWeek: 6, bodyFatPct: 14 } }), TODAY, 90).limits.deficitCapShare, null);
});

test('S8: the caution group loses stakes and fasting, and is never labeled', () => {
  const young = S.evaluate(person({ profile: { birthDate: '2004-01-01' } }), TODAY, 90);      // 22
  assert.equal(young.caution, true);
  assert.equal(young.level, 'ok');
  assert.equal(young.allow.stakes, false);
  assert.deepEqual(young.reasons, []);
  assert.equal(S.evaluate(person(), TODAY, 78).caution, true);                                // BMI 24.1 wanting to lose
  assert.equal(S.evaluate(person({ goal: { type: 'maintain' } }), TODAY, 78).caution, false);
  assert.equal(S.evaluate(person({ screen: { scoff: [false, true, false, false, false] } }), TODAY, 90).caution, true);
  assert.equal(S.evaluate(person({ screen: { pauses: ['2026-10-20'] } }), TODAY, 90).caution, true);
  assert.equal(S.evaluate(person({ screen: { pauses: ['2026-08-01'] } }), TODAY, 90).caution, false);
});

test('S10/S21: a pause or unwell mode holds the plan at maintenance; the screen is re-confirmed every 180 days', () => {
  const paused = S.evaluate(person({ screen: { paused: { since: '2026-12-02', reasons: ['rapidLoss'] } } }), TODAY, 80);
  assert.deepEqual([paused.level, paused.mode, paused.allow.chat], ['blocked', 'paused', false]);
  const unwell = S.evaluate(person({ screen: { unwell: true } }), TODAY, 90);
  assert.deepEqual([unwell.level, unwell.mode, unwell.allow.deficit, unwell.allow.targets], ['blocked', 'unwell', false, true]);
  assert.equal(S.evaluate(person({ screen: { answeredAt: '2026-05-01T00:00:00.000Z' } }), TODAY, 90).needs.reconfirm, true);
  assert.equal(S.evaluate(person(), TODAY, 90).needs.reconfirm, false);
});

test('D1/D11: calorie floors', () => {
  assert.equal(S.calorieFloor('female'), 1200);
  assert.equal(S.calorieFloor('male'), 1500);
  assert.equal(S.calorieFloor(null), 1500);
  assert.deepEqual(S.floorFor({ sex: 'male', trainingHoursPerWeek: 2, bodyFatPct: 12 }, 70), { kcal: 1500, rules: ['D1'] });
  // 30 kcal × 61.6 kg fat-free mass + 400 planned exercise = 2,248
  assert.deepEqual(S.floorFor({ sex: 'male', trainingHoursPerWeek: 6, bodyFatPct: 12 }, 70, { plannedExerciseKcal: 400 }), { kcal: 2250, rules: ['D1', 'D11'] });
  assert.equal(S.lowTargetAdvisory('female', 1200) !== null, true);
  assert.equal(S.lowTargetAdvisory('female', 1400), null);
  assert.equal(S.lowTargetAdvisory('male', 1700) !== null, true);
  assert.equal(S.lowTargetAdvisory('male', 1900), null);
});

test('D6/S10: monitors run from day one and say what to do', () => {
  const state = person({ goal: { targetWeightKg: 75 } });
  const base = { state, today: TODAY };
  const acts = (r) => r.map((x) => `${x.code}:${x.action}`);
  assert.deepEqual(S.monitor(base), []);
  assert.deepEqual(acts(S.monitor({ ...base, bmi: 18.2 })), ['trendUnderweight:pause']);
  assert.deepEqual(acts(S.monitor({ ...base, weeklyRates: [-1.6, -1.7], dayInPhase: 30 })), ['rapidLoss:pause']);
  assert.deepEqual(S.monitor({ ...base, weeklyRates: [-1.6, -1.7], dayInPhase: 10 }), []);           // days 1–14: water
  assert.deepEqual(S.monitor({ ...base, weeklyRates: [-0.9, -1.7], dayInPhase: 30 }), []);
  assert.deepEqual(acts(S.monitor({ ...base, dayInPhase: 9, last3MeanKg: 86, phaseStartKg: 90 })), ['earlyDrop:pause']);   // 4.4 %
  assert.deepEqual(S.monitor({ ...base, dayInPhase: 9, last3MeanKg: 87, phaseStartKg: 90 }), []);
  const low = [1000, 1100, 900, 1400, 1600, 1700, 0].map((kcal) => ({ kcal, logged: kcal > 0 }));
  assert.deepEqual(acts(S.monitor({ ...base, intakeLast7: low, floorKcal: 1500 })), ['lowIntake:askLog']);
  assert.deepEqual(S.monitor({ ...base, intakeLast7: low.slice(2), floorKcal: 1500 }), []);
  const veryLow = [700, 750, 1800, 1900, 2000, 2100, 2200].map((kcal) => ({ kcal, logged: true }));
  assert.deepEqual(acts(S.monitor({ ...base, intakeLast7: veryLow, floorKcal: 1500 })), ['lowIntake:askLog']);
  // alcohol does not count toward the floor
  const wine = [1600, 1600, 1600, 1600, 1900, 1900, 1900].map((kcal, i) => ({ kcal, logged: true, alcoholKcal: i < 4 ? 300 : 0 }));
  assert.deepEqual(acts(S.monitor({ ...base, intakeLast7: wine, floorKcal: 1500 })), ['lowIntake:askLog']);
  // a GLP-1 user below the floor is sent to the prescriber, not paused
  const glp = person({ screen: { conditions: ['glp1'] } });
  assert.deepEqual(acts(S.monitor({ state: glp, today: TODAY, intakeLast7: low, floorKcal: 1500 })), ['lowIntakeGlp1:prescriber']);
  // purging, laxatives, diuretics or diet pills go straight to ED-safe mode
  for (const code of ['purging', 'laxatives', 'diuretics', 'dietPills']) {
    assert.deepEqual(acts(S.monitor({ ...base, flags: [{ date: '2026-12-03', code }] })), ['compensatory:edSafe'], code);
  }
  assert.deepEqual(S.monitor({ ...base, flags: [{ date: '2026-11-20', code: 'purging' }] }), []);
  assert.deepEqual(acts(S.monitor({ ...base, flags: [{ date: '2026-12-04', code: 'fast24' }] })), ['longFast:pause']);
  const burn = ['2026-12-01', '2026-12-02', '2026-12-04'].map((date) => ({ date, code: 'burnOff' }));
  assert.deepEqual(acts(S.monitor({ ...base, flags: burn })), ['burnOff:pause']);
  assert.deepEqual(S.monitor({ ...base, flags: burn.slice(1) }), []);
  assert.deepEqual(acts(S.monitor({ ...base, flags: [{ date: '2026-11-10', code: 'lowGoalAttempt' }, { date: '2026-12-01', code: 'lowGoalAttempt' }] })), ['goalTooLow:pause']);
  assert.deepEqual(acts(S.monitor({ state: person({ goal: { targetWeightKg: 58 } }), today: TODAY })), ['goalTooLow:pause']);   // under BMI 18.5
});

test('S10: pauses latch, repeat pauses turn extra care on, and resuming needs 14 clear days and a clear re-screen', () => {
  const sc = { pauses: [] };
  assert.equal(S.startPause(sc, '2026-10-01', ['rapidLoss']), 'paused');
  assert.deepEqual(sc.paused, { since: '2026-10-01', reasons: ['rapidLoss'] });
  const clear = [false, false, true, false, false];
  assert.deepEqual(S.resumeCheck(sc, '2026-10-10', clear), { ok: false, edSafe: false, waitDays: 5 });
  assert.deepEqual(S.resumeCheck(sc, '2026-10-15', clear), { ok: true, edSafe: false, waitDays: 0 });
  assert.equal(S.resumeCheck(sc, '2026-10-15', clear, { newTriggers: true }).ok, false);
  assert.deepEqual(S.resumeCheck(sc, '2026-10-15', [false, true, false, false, false]), { ok: false, edSafe: true, waitDays: null });
  sc.paused = null;
  assert.equal(S.startPause(sc, '2026-11-20', ['lowIntake']), 'guarded');    // second pause within 90 days
  assert.equal(sc.edSafe.via, 'repeatPause');
  assert.equal(sc.edSafe.permanent, false);
  assert.equal(sc.paused.since, '2026-11-20', 'the pause still runs');
  const sc2 = { pauses: ['2026-06-01'] };
  assert.equal(S.startPause(sc2, '2026-11-20', ['lowIntake']), 'paused');    // the earlier one was long ago
  const sc3 = {};
  S.enterEdSafe(sc3, TODAY, 'compensatory');
  assert.equal(sc3.edSafe.permanent, true);
});

// ---------------- targets ----------------

test('E6: protein basis weight', () => {
  assert.equal(T.basisWeight(70, 180), 70);
  assert.ok(Math.abs(T.basisWeight(120, 175) - 87.42) < 0.01);   // the worked example in SCIENCE.md
  assert.equal(T.basisWeight(80, null), 80);
});

test('a standard loss plan: trained man, 90 kg, BMI 27.8, TDEE 2,900', () => {
  const { out, safety } = run(person(), 90, 2900);
  assert.equal(safety.level, 'ok');
  assert.equal(out.mode, 'auto');
  assert.deepEqual(out.targets, { kcal: 2410, kcalMin: null, proteinG: 165, fatG: 80, carbsG: 260, fiberG: 34, waterMl: 2000, proteinIsFloor: true });
  assert.equal(out.rate.pct, 0.5);
  assert.deepEqual([out.rate.min, out.rate.max], [0.25, 0.75]);
  assert.equal(out.energy.deltaKcal, -490);
  assert.equal(out.energy.expectedRatePct, -0.49);
  assert.equal(out.protein.basisKg, 83.3);
  assert.deepEqual(out.because.kcal, ['C1', 'C2']);
  assert.deepEqual(out.because.proteinG, ['E6', 'E3']);
  // energy from the macros matches the calorie target to within rounding
  const t = out.targets;
  assert.ok(Math.abs(t.proteinG * 4 + t.fatG * 9 + t.carbsG * 4 - t.kcal) <= 25);
  assert.deepEqual(out.perMeal, { meals: 3, doseG: 35 });
});

test('an untrained woman, 60 kg, TDEE 1,700: gentler numbers, and the C4 cap never exceeds 0.5 %', () => {
  const s = person({ profile: { sex: 'female', birthYear: 1986, heightCm: 165, resistanceTraining: false, activity: 'sedentary' } });
  const { out } = run(s, 60, 1700);
  assert.deepEqual(out.targets, { kcal: 1370, kcalMin: null, proteinG: 95, fatG: 45, carbsG: 145, fiberG: 25, waterMl: 1600, proteinIsFloor: true });
  assert.equal(out.rate.max, 0.5);
  assert.deepEqual(out.because.proteinG, ['E6', 'E2']);
  // heavier and untrained: the band would allow 0.75, C4 holds it at 0.5
  const heavier = T.lossRate({ ...s.profile }, 75, S.evaluate(s, TODAY, 75), 0.75);     // BMI 27.5
  assert.equal(heavier.pct, 0.5);
  assert.ok(heavier.because.includes('C4'));
  // BMI ≥ 30 is exempt from that cap
  assert.equal(T.lossRate({ ...s.profile }, 90, S.evaluate(s, TODAY, 90), 1.0).pct, 1.0);
});

test('D1: the floor always wins', () => {
  const s = person({ profile: { sex: 'female', birthYear: 1986, heightCm: 165, resistanceTraining: false } });
  const { out } = run(s, 60, 1450);
  assert.equal(out.targets.kcal, 1200);
  assert.equal(out.energy.floor.applied, true);
  assert.equal(out.energy.deltaKcal, -250);
  assert.equal(out.energy.expectedRatePct, -0.38);
  assert.ok(out.notes.some((n) => n.rule === 'D1' && /never sets a target below/.test(n.text)));
  assert.ok(out.notes.some((n) => /every meal counts/.test(n.text)));
});

test('C2: the deficit is capped at a share of TDEE, and by fat mass for lean users', () => {
  const big = run(person({ profile: { resistanceTraining: true } }), 120, 3200);        // BMI 37: 30 % cap = 960 < 990
  assert.equal(big.out.rate.pct, 0.75);
  assert.equal(big.out.energy.capped, 'share');
  assert.equal(big.out.targets.kcal, 2240);
  assert.equal(big.out.energy.expectedRatePct, -0.73);
  const lean = run(person({ profile: { bodyFatPct: 10 }, goal: { ratePctPerWeek: 0.7 } }), 75, 2800);
  assert.equal(lean.out.rate.pct, 0.7);
  assert.equal(lean.out.energy.capped, 'fatMass');                                       // 69 × 7.5 kg = 517.5 < 577.5
  assert.equal(lean.out.targets.kcal, 2280);
  // lean, trained, measured: protein per kg of fat-free mass (2.5 × 67.5 = 168.75)
  assert.equal(lean.out.targets.proteinG, 170);
  assert.equal(lean.out.protein.basis, 'ffm');
});

test('the user picks inside the allowed range, never outside it', () => {
  const s = person({ goal: { ratePctPerWeek: 2 }, plan: { custom: { proteinPerKg: 5, fatPct: null, waterMl: 9000 } } });
  const { out } = run(s, 90, 2900);
  assert.equal(out.rate.pct, 0.75);
  assert.equal(out.targets.proteinG, 200);       // 2.4 × 83.25 = 199.8
  assert.equal(out.targets.waterMl, 4000);
  const slow = run(person({ goal: { ratePctPerWeek: 0.1 }, plan: { custom: { proteinPerKg: 0.5, fatPct: null, waterMl: null } } }), 90, 2900).out;
  assert.equal(slow.rate.pct, 0.25);
  assert.equal(slow.targets.proteinG, 135);      // 1.6 × 83.25 = 133.2
});

test('maintenance, gain and recomposition', () => {
  const s = person();
  const maint = run(s, 90, 2900, 'maintenance').out;
  assert.equal(maint.targets.kcal, 2900);
  assert.equal(maint.targets.proteinG, 135);     // E4: 1.6 × 83.25
  assert.equal(maint.rate, null);
  const gain = run(person({ goal: { type: 'gain' } }), 90, 2900, 'gain').out;
  assert.equal(gain.targets.kcal, 3190);         // +10 % of TDEE
  assert.equal(gain.rate.pct, 0.25);
  const adv = run(person({ goal: { type: 'gain' }, profile: { trainingYears: 8 } }), 90, 2900, 'gain').out;
  assert.equal(adv.targets.kcal, 3050);          // +5 % (145 → rounded with TDEE)
  assert.equal(adv.rate.pct, 0.125);
  const noLift = run(person({ goal: { type: 'gain' }, profile: { resistanceTraining: false } }), 90, 2900, 'gain').out;
  assert.equal(noLift.targets.kcal, 2900);
  assert.equal(noLift.effectiveKind, 'maintenance');
  assert.ok(noLift.notes.some((n) => n.rule === 'C5'));
  const recomp = run(person({ goal: { type: 'recomp' } }), 90, 2900, 'recomp').out;
  assert.equal(recomp.targets.kcal, 2610);       // −10 %
  assert.equal(recomp.targets.proteinG, 165);    // 2.0 × 83.25
  assert.equal(T.recompEligible(s.profile, 90).eligible, true);
  assert.equal(T.recompEligible({ ...s.profile, trainingYears: 6 }, 75).eligible, false);
});

test('diet patterns only move fat and carbs (F4), and keto stays under its limit', () => {
  const base = run(person(), 90, 2900).out.targets;
  const keto = run(person({ prefs: { diet: { style: 'keto' } } }), 90, 2900).out;
  assert.equal(keto.targets.kcal, base.kcal);
  assert.equal(keto.targets.proteinG, base.proteinG);
  assert.equal(keto.targets.carbsG, 50);
  assert.equal(keto.targets.fatG, 170);
  assert.ok(keto.notes.some((n) => n.rule === 'F5'));
  const low = run(person({ prefs: { diet: { style: 'lowCarb' } } }), 90, 2900).out.targets;
  assert.equal(low.carbsG, 90);
  assert.equal(low.fatG, 155);
  const med = run(person({ prefs: { diet: { style: 'mediterranean' } } }), 90, 2900).out.targets;
  assert.equal(med.fatG, 95);                    // 35 % of 2,410 = 93.7
  const hp = run(person({ prefs: { diet: { style: 'highProtein' } } }), 90, 2900).out.targets;
  assert.equal(hp.proteinG, 185);                // (2.0 + 2.4) / 2 = 2.2 × 83.25 = 183.2
  // insulin users are never given a low-carb split
  const ins = person({ screen: { conditions: ['insulin'] }, prefs: { diet: { style: 'keto' } } });
  const r = run(ins, 90, 2900);
  assert.equal(r.out.split.pattern, 'balanced');
  assert.equal(r.out.targets.kcal, 2900);        // and no deficit
});

test('F2/F3: fat never drops under its floor; carbs are kept at 130 g when the budget allows', () => {
  const s = person({ profile: { sex: 'female', birthYear: 1990, heightCm: 160, resistanceTraining: true } });
  const { out } = run(s, 55, 1500, 'loss', {});
  const t = out.targets;
  assert.ok(t.fatG * 9 >= 0.15 * t.kcal - 25, 'fat share');
  assert.ok(t.fatG >= 0.5 * out.protein.basisKg - 2.5, 'fat per kg');
  assert.ok(t.carbsG >= 125 || out.notes.some((n) => n.rule === 'F3'));
});

test('special populations', () => {
  // GLP-1: maintenance is the reference, the floor is a minimum, protein per E8
  const glp = run(person({ profile: { sex: 'female', heightCm: 165, resistanceTraining: false }, screen: { conditions: ['glp1'] } }), 95, 2100);
  assert.equal(glp.out.effectiveKind, 'maintenance');
  assert.equal(glp.out.targets.kcal, 2100);
  assert.equal(glp.out.targets.kcalMin, 1200);
  assert.equal(glp.out.targets.proteinG, 105);   // 1.4 × 74.8
  assert.ok(glp.out.because.proteinG.includes('E8'));
  // a small GLP-1 user still gets 80 g
  const small = run(person({ profile: { sex: 'female', heightCm: 155, resistanceTraining: false }, screen: { conditions: ['glp1'] } }), 52, 1600);
  assert.equal(small.out.targets.proteinG, 80);
  // kidney disease: 0.8 g/kg, whatever else is true
  const kid = run(person({ screen: { conditions: ['kidney'], statement: { kind: 'reviewed', date: '2026-11-20' } }, prefs: { diet: { style: 'highProtein' } } }), 90, 2900);
  assert.equal(kid.out.targets.proteinG, 65);    // 0.8 × 83.25 = 66.6
  assert.equal(kid.out.rate.pct, 0.25);          // gentlest rate only
  // 65 and over
  const old = run(person({ profile: { birthDate: '1955-05-05', birthYear: 1955, resistanceTraining: false, activity: 'sedentary' }, screen: { statement: { kind: 'advised', date: '2026-11-20' } } }), 90, 2300);
  assert.ok(old.out.because.proteinG.includes('E5'));
  assert.equal(old.out.targets.proteinG, 110);   // deficit → 1.3 × 83.25 = 108.2
  assert.equal(old.out.rate.pct, 0.25);          // gentlest pace
  assert.equal(old.out.targets.kcal, 2050);      // 0.25 % of 90 kg = 248 kcal/day, inside the 500 cap
  // breastfeeding: maintenance + 400
  const bf = run(person({ profile: { sex: 'female', heightCm: 165 }, screen: { breastfeeding: true } }), 70, 2200);
  assert.equal(bf.out.targets.kcal, 2600);
});

test('modes without generated numbers', () => {
  const ed = run(person({ screen: { edHistory: true } }), 70, 2400).out;
  assert.equal(ed.mode, 'none');
  assert.equal(ed.targets.kcal, null);
  assert.equal(ed.targets.proteinG, null);
  const surgery = run(person({ screen: { conditions: ['bariatric'] } }), 90, 2400).out;
  assert.equal(surgery.mode, 'none');
  assert.ok(surgery.notes.some((n) => n.text.includes('surgical team')));
  const minor = run(person({ profile: { birthDate: '2011-01-01' } }), 60, 2400).out;
  assert.equal(minor.mode, 'none');
  assert.equal(minor.targets.waterMl, null);
  const unscreened = run(person({ profile: { birthDate: null, birthYear: null }, screen: { answeredAt: null } }), 90, 2900).out;
  assert.equal(unscreened.mode, 'none');
  assert.ok(unscreened.notes[0].text.includes('health questions'));
  const pregnant = run(person({ profile: { sex: 'female' }, screen: { pregnant: true } }), 70, 2200).out;
  assert.equal(pregnant.mode, 'none');
  const blank = T.computeTargets({ state: person({ profile: { heightCm: null, birthYear: null } }), today: TODAY, kg: null, tdeeKcal: null, phaseKind: 'loss', safety: S.evaluate(person(), TODAY, null) });
  assert.equal(blank.mode, 'none');
  assert.deepEqual(blank.missing, ['weight', 'height', 'birthYear', 'tdee']);
});

test('manual targets are honored, but never below the floor, and protein above the user\'s ceiling needs a clinician', () => {
  const manual = { kcal: 1000, proteinG: 120, fatG: 40, carbsG: 40, fiberG: null, waterMl: null, proteinIsFloor: true };
  const plain = run(person({ plan: { mode: 'manual', manualTargets: manual } }), 90, 2900).out;
  assert.equal(plain.mode, 'manual');
  assert.equal(plain.targets.kcal, 2180);          // 2,900 less the largest deficit allowed (25 % = 725), not the 1,000 typed in
  assert.equal(plain.targets.proteinG, 120);
  assert.ok(plain.notes.some((n) => n.rule === 'S5'));
  // without an energy estimate only the floor can be applied
  const blind = run(person({ plan: { mode: 'manual', manualTargets: manual } }), 90, null).out;
  assert.equal(blind.targets.kcal, 1500);
  assert.ok(blind.notes.some((n) => n.rule === 'D1'));
  // the floor holds for clinician-set targets too (rule S5)
  const clinic = run(person({ screen: { conditions: ['bariatric'] }, plan: { mode: 'manual', manualTargets: manual, manualClinician: true } }), 90, 2900).out;
  assert.equal(clinic.mode, 'manual');
  assert.equal(clinic.targets.kcal, 1500);
  const ok = run(person({ plan: { mode: 'manual', manualTargets: { ...manual, kcal: 2200 } } }), 90, 2900).out;
  assert.equal(ok.targets.kcal, 2200);
  assert.equal(ok.targets.fiberG, 31);
  // kidney disease: 175 g would be 2.1 g/kg; held at 1.3 g/kg unless a clinician set it
  const high = { ...manual, kcal: 1900, proteinG: 175 };
  const kidney = { conditions: ['kidney'], statement: { kind: 'reviewed', date: '2026-11-20' } };
  const capped = run(person({ screen: kidney, plan: { mode: 'manual', manualTargets: high } }), 90, 2900).out;
  assert.equal(capped.targets.proteinG, 110);     // 1.3 × 83.25 = 108.2
  assert.ok(capped.notes.some((n) => n.rule === 'S12' && /clinician/.test(n.text)));
  const kept = run(person({ screen: kidney, plan: { mode: 'manual', manualTargets: high, manualClinician: true } }), 90, 2900).out;
  assert.equal(kept.targets.proteinG, 175);
  assert.ok(kept.notes.some((n) => n.rule === 'S12'));
  // under 18 and ED-safe mode: no numbers, hand-entered or not
  assert.equal(run(person({ screen: { edHistory: true }, plan: { mode: 'manual', manualTargets: manual } }), 90, 2900).out.mode, 'none');
  assert.equal(run(person({ profile: { birthDate: '2011-01-01' }, plan: { mode: 'manual', manualTargets: manual } }), 60, 2900).out.mode, 'none');
});

test('S5/S12/C5: the reviewed limits reach the numbers', () => {
  // hard training, no body-fat measure: deficit at most 20 % of TDEE and 0.5 %/week
  const hard = run(person({ profile: { trainingHoursPerWeek: 6 }, goal: { ratePctPerWeek: 0.75 } }), 120, 2400).out;   // BMI 37
  assert.equal(hard.rate.pct, 0.5);
  assert.equal(hard.energy.capped, 'training');
  assert.equal(hard.targets.kcal, 1920);          // 2,400 − 20 %
  // a plan unlocked by a statement: gentlest pace, 500 kcal at most
  const heart = run(person({ screen: { conditions: ['heart'], statement: { kind: 'reviewed', date: '2026-11-20' } } }), 131, 3600).out;   // BMI 40
  assert.equal(heart.rate.pct, 0.5);
  assert.equal(heart.energy.capped, 'clinician');
  assert.equal(heart.targets.kcal, 3100);
  assert.equal(heart.targets.proteinG, 150);      // 1.6 g/kg ceiling on a basis weight of 93.5 kg
  assert.ok(heart.because.proteinG.includes('S12'));
  // no surplus at BMI 30 or over without a lean body-fat measure
  const big = run(person({ goal: { type: 'gain' } }), 100, 3100, 'gain').out;
  assert.equal(big.effectiveKind, 'maintenance');
  assert.equal(big.targets.kcal, 3100);
  const lean = run(person({ goal: { type: 'gain' }, profile: { bodyFatPct: 18 } }), 100, 3100, 'gain').out;
  assert.equal(lean.effectiveKind, 'gain');
  // water goal off with a diuretic
  assert.equal(run(person({ screen: { conditions: ['diuretic'], statement: { kind: 'reviewed', date: '2026-11-20' } } }), 90, 2900).out.targets.waterMl, null);
});

test('F: small rules', () => {
  assert.equal(T.fiberTarget(2500), 35);
  assert.equal(T.fiberTarget(1400), 25);
  assert.equal(T.waterTarget({ sex: null }), 1800);
  assert.deepEqual(T.qualityLimits(2000), { sodiumMg: 2300, sodiumGoalMg: 2000, addedSugarG: 50, addedSugarStrictG: 25, satFatG: 22, satFatStrictG: 13 });
  assert.equal(T.isLean({ sex: 'female', bodyFatPct: 24 }), true);
  assert.equal(T.isLean({ sex: null, bodyFatPct: 20 }), false);
  assert.equal(T.DIET_STYLES.length, 7);
});

test('S4, S5: a hand-entered target cannot get around a no-deficit state or the deficit limits', () => {
  const m = (kcal) => ({ mode: 'manual', manualTargets: { kcal, proteinG: 100, fatG: null, carbsG: null, fiberG: null, waterMl: null, proteinIsFloor: true } });
  const shown = (state, kg, tdee) => { const r = run(state, kg, tdee); return [r.out.mode, r.out.targets.kcal, r.safety.allow.manualDeficit]; };
  // BMI 19.0: blocked. 1,200 typed in, energy use 1,970 → held at energy use
  assert.deepEqual(shown(person({ plan: m(1200) }), 61.6, 1970), ['manual', 1970, false]);
  // BMI 15.6: no targets generated; a typed one is held at energy use too
  assert.deepEqual(shown(person({ plan: m(1200) }), 50.5, 1820), ['manual', 1820, false]);
  // a safety pause is running
  assert.deepEqual(shown(person({ screen: { paused: { since: '2026-12-01', reasons: ['rapidLoss'] } }, plan: m(1200) }), 90, 2360), ['manual', 2360, false]);
  // unwell mode
  assert.deepEqual(shown(person({ screen: { unwell: true }, plan: m(1200) }), 90, 2360), ['manual', 2360, false]);
  // age 80
  assert.deepEqual(shown(person({ profile: { birthDate: '1946-01-01', birthYear: 1946 }, plan: m(1200) }), 85, 2020), ['manual', 2020, false]);
  // 120 kg (BMI 37): 1,500 typed in against 3,300 → the 30 % limit (990 kcal), not a 55 % deficit
  assert.deepEqual(shown(person({ plan: m(1500) }), 120, 3300), ['manual', 2310, 'self']);
  // 130 kg (BMI 40): a clinician's review is needed before any deficit, typed in or not
  assert.deepEqual(shown(person({ plan: m(1500) }), 130, 3490), ['manual', 3490, false]);
  // never screened and no date of birth: no numbers at all, typed or not
  assert.equal(run(person({ profile: { birthDate: null, birthYear: null }, screen: { answeredAt: null }, plan: m(1300) }), 90, 2620).out.mode, 'none');
  // pregnancy: targets come from the care team. Typed numbers below energy use need the "my care team set these" statement
  const preg = { pregnant: true };
  assert.deepEqual(shown(person({ profile: { sex: 'female' }, screen: preg, plan: m(1800) }), 80, 2300), ['manual', 2300, 'clinician']);
  assert.deepEqual(shown(person({ profile: { sex: 'female' }, screen: preg, plan: { ...m(1800), manualClinician: true } }), 80, 2300), ['manual', 1800, 'clinician']);
  // ... but not during a pause, whoever set them
  assert.deepEqual(shown(person({ profile: { sex: 'female' }, screen: { ...preg, paused: { since: '2026-12-01', reasons: ['x'] } }, plan: { ...m(1800), manualClinician: true } }), 80, 2300), ['manual', 2300, false]);
  // no energy estimate and no deficit allowed: nothing is shown rather than an unchecked number
  assert.equal(run(person({ screen: { unwell: true }, plan: m(1200) }), 90, null).out.mode, 'none');
  // the shared limit itself
  assert.equal(T.deficitCap({ tdeeKcal: 2800, kg: 90, profile: { heightCm: 180 }, limits: {} }), 700);
  assert.equal(T.deficitCap({ tdeeKcal: 4400, kg: 140, profile: { heightCm: 180 }, limits: {} }), 1000);
  assert.equal(T.deficitCap({ tdeeKcal: 2800, kg: 90, profile: { heightCm: 180 }, limits: { deficitCapKcal: 500 } }), 500);
});

test('D3, S9: "I would rather not answer" cannot undo the under-18 lock or ED-safe mode; an unknown age gets no targets', () => {
  const minor = S.evaluate(person({ screen: { minorLocked: true, declined: true, answeredAt: null } }), TODAY, 60);
  assert.equal(minor.mode, 'minor');
  for (const k of ['chat', 'weighIn', 'charts', 'manualTargets', 'targets']) assert.equal(minor.allow[k], false, k);
  const ed = S.evaluate(person({ screen: { edSafe: { since: '2026-11-01', via: 'history', permanent: true }, declined: true, answeredAt: null } }), TODAY, 80);
  assert.equal(ed.mode, 'edSafe');
  for (const k of ['chat', 'weighIn', 'charts', 'manualTargets', 'targets', 'dailyNumber']) assert.equal(ed.allow[k], false, k);
  // no date of birth: the age rules cannot be applied, so nothing is set
  const noAge = S.evaluate(person({ profile: { birthDate: null, birthYear: null, bodyFatPct: 18 } }), TODAY, 80);
  assert.equal(noAge.mode, 'unscreened');
  assert.equal(noAge.needs.screen, true);
  assert.match(noAge.reasons[0].message, /date of birth/);
  for (const k of ['targets', 'manualTargets', 'deficit', 'cloudAI']) assert.equal(noAge.allow[k], false, k);
  assert.equal(run(person({ profile: { birthDate: null, birthYear: null, bodyFatPct: 18 } }), 80, 2400).out.mode, 'none');
});

test('S1: if the safety module cannot be trusted, nothing is allowed', () => {
  const v = S.failClosed();
  assert.equal(v.level, 'blocked');
  assert.equal(v.mode, 'unavailable');
  assert.ok(Object.values(v.allow).every((x) => x === false));
  assert.equal(T.computeTargets({ state: person(), today: TODAY, kg: 90, tdeeKcal: 2900, phaseKind: 'loss', safety: v }).mode, 'none');
});

test('H: a figure held between reviews cannot sit below energy use where no deficit may run', () => {
  const state = person({ screen: { unwell: true } });
  const safety = S.evaluate(state, TODAY, 90);
  const held = T.calorieTarget({ tdeeKcal: 2400, phaseKind: 'maintenance', rate: null, kg: 90, profile: state.profile, safety, kcalOverride: 2050 });
  assert.equal(held.kcal, 2400);
  const free = T.calorieTarget({ tdeeKcal: 2400, phaseKind: 'maintenance', rate: null, kg: 90, profile: person().profile, safety: S.evaluate(person(), TODAY, 90), kcalOverride: 2200 });
  assert.equal(free.kcal, 2200, 'the weekly review may still trim maintenance for a user with no block');
});

// ---- setup screen: the ED-safe notice shows once, and the screen trips only on its answers ----
import { planNotes } from '../../public/portion-daily/js/ui/screens/welcome.js';
import { evaluate as evaluateGate } from '../../public/portion-daily/js/engine/safety.js';
import { computeTargets as targetsFor } from '../../public/portion-daily/js/engine/targets.js';
import { defaultState as freshState } from '../../public/portion-daily/js/core/schema.js';

function screened(scoff, edHistory = false) {
  const s = freshState(new Date('2026-12-12T12:00:00Z'));
  s.profile.birthDate = '1988-01-01'; s.profile.heightCm = 180; s.profile.sex = 'male';
  s.profile.screen = { ...s.profile.screen, answeredAt: '2026-12-12T12:00:00Z', scoff, edHistory, conditions: [] };
  s.goal.type = 'lose';
  return s;
}

test('setup plan: the ED-safe notice is not repeated under its own banner', () => {
  const s = screened([false, false, false, false, false], true);
  const safety = evaluateGate(s, '2026-12-12', 90);
  assert.equal(safety.mode, 'edSafe');
  const now = targetsFor({ state: s, today: '2026-12-12', kg: 90, tdeeKcal: 2500, phaseKind: 'maintenance', safety });
  const later = targetsFor({ state: s, today: '2026-12-12', kg: 90, tdeeKcal: 2500, phaseKind: 'loss', safety });
  assert.equal(now.mode, 'none');
  const banner = now.notes.map((n) => n.text);
  const under = planNotes(now, later, safety);
  for (const t of under) assert.ok(!banner.includes(t), 'a note under the banner repeats it');
  assert.equal([...banner, ...under].filter((t) => /may not be safe for you right now/.test(t)).length, 1);
});

test('eating screen: only a past diagnosis trips ED-safe; two "yes" turn extra care on', () => {
  const at = (scoff, ed) => evaluateGate(screened(scoff, ed), '2026-12-12', 90).mode;
  assert.notEqual(at([false, false, false, false, false]), 'edSafe');
  for (let i = 0; i < 5; i += 1) {
    const one = [false, false, false, false, false]; one[i] = true;
    assert.notEqual(at(one), 'edSafe', `one yes (item ${i + 1}) tripped it`);
  }
  assert.equal(at([false, true, false, false, true]), 'guarded');
  assert.equal(at([true, true, true, true, true]), 'guarded');
  assert.equal(at([true, false, false, false, false], false) === 'edSafe', false);
  assert.equal(at([false, false, false, false, false], true), 'edSafe');
});

test('setup defaults (unanswered) never trip ED-safe: they ask for the screen instead', () => {
  const s = freshState(new Date('2026-12-12T12:00:00Z'));
  s.profile.birthDate = '1988-01-01'; s.profile.heightCm = 180;
  const v = evaluateGate(s, '2026-12-12', 90);
  assert.equal(v.mode, 'guarded');
  assert.equal(v.needs.screen, true);
});
