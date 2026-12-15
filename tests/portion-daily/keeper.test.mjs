// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the daily keeper: monitors, phases, held targets, weekly review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, weekdayOf } from '../../public/portion-daily/js/core/dates.js';
import { defaultState } from '../../public/portion-daily/js/core/schema.js';
import { deriveNow } from '../../public/portion-daily/js/engine/derive.js';
import * as K from '../../public/portion-daily/js/engine/keeper.js';

const D0 = '2026-09-07';                       // a Monday
const day = (n) => addDays(D0, n);
const entry = (meal, kcal, protein) => ({ id: `${meal}`, foodId: 'custom:x', name: meal, brand: '', meal, grams: 100, per100: { kcal, protein, fat: 10, carbs: 20 }, source: 'custom', at: null });
const eat = (state, n, kcal, protein = 150) => { state.days[day(n)] = { entries: [entry('Breakfast', kcal / 2, protein / 2), entry('Dinner', kcal / 2, protein / 2)] }; };
const weigh = (state, n, kg) => { state.weights = state.weights.filter((w) => w.date !== day(n)); state.weights.push({ date: day(n), kg }); state.weights.sort((a, b) => (a.date < b.date ? -1 : 1)); };

function start(goalType = 'lose') {
  const s = defaultState(new Date(2026, 8, 7));
  Object.assign(s.profile, { sex: 'male', birthDate: '1990-06-15', birthYear: 1990, heightCm: 180, activity: 'moderate', resistanceTraining: true, trainingYears: 2 });
  s.profile.screen.answeredAt = '2026-09-07T08:00:00.000Z';
  s.goal.type = goalType;
  s.goal.startDate = D0;
  s.goal.startWeightKg = 95;
  s.meta.onboardedAt = '2026-09-07T08:00:00.000Z';
  s.prefs.coach.checkInWeekday = 1;             // Monday
  weigh(s, 0, 95);
  return s;
}
/** Live through days [from … to], logging food and weight as given, running the keeper each day. */
function live(s, from, to, { kcal = () => 3000, kg = () => 95 } = {}) {
  const all = [];
  for (let n = from; n <= to; n++) {
    weigh(s, n, kg(n));
    if (n > from) eat(s, n - 1, kcal(n - 1));
    for (const e of K.tick(s, day(n))) all.push({ n, ...e });
  }
  return all;
}

test('first day: the baseline starts and a calorie figure is committed', () => {
  const s = start();
  const events = K.tick(s, D0);
  assert.deepEqual(events.map((e) => e.type), ['phase', 'targets']);
  assert.equal(s.plan.phase.reason, 'baseline');
  assert.equal(s.plan.committed.kcal, deriveNow(s, D0).targets.kcal);
  assert.equal(deriveNow(s, D0).held, true);
  assert.deepEqual(K.tick(s, D0), []);          // running it again changes nothing
});

test('nothing runs before setup, for a minor, or without the health check', () => {
  const s = start();
  s.meta.onboardedAt = null;
  assert.deepEqual(K.tick(s, D0), []);
  const minor = start(); minor.profile.screen.minorLocked = true;
  assert.deepEqual(K.tick(minor, D0), []);
  assert.equal(minor.plan.phase, null);
  const blank = start(); blank.profile.screen.answeredAt = null; blank.profile.birthDate = null; blank.profile.birthYear = null;
  assert.deepEqual(K.tick(blank, D0), []);
  // health check skipped, age known: the plan runs with extra care (S9a)
  const skipped = start(); skipped.profile.screen.answeredAt = null;
  K.tick(skipped, D0);
  assert.equal(deriveNow(skipped, D0).safety.mode, 'guarded');
  assert.ok(skipped.plan.phase);
});

test('the committed calories hold steady from day to day while the estimate drifts', () => {
  const s = start();
  live(s, 0, 13);
  const first = s.plan.committed.kcal;
  const seen = new Set();
  for (let n = 0; n <= 13; n++) seen.add(deriveNow(s, day(n)).targets.kcal);
  assert.deepEqual([...seen], [first]);
  // changing the plan takes effect at once
  s.prefs.diet.style = 'keto';
  const events = K.tick(s, day(13));
  assert.ok(events.some((e) => e.type === 'targets'));
});

test('after the baseline the loss phase starts by itself, with a fresh commitment and a notice', () => {
  const s = start();
  const events = live(s, 0, 15);
  const phase = events.filter((e) => e.type === 'phase');
  assert.deepEqual(phase.map((e) => [e.n, e.to, e.reason]), [[0, 'maintenance', 'start'], [14, 'loss', 'baselineDone']]);
  assert.equal(s.plan.phase.kind, 'loss');
  assert.equal(s.plan.committed.phaseId, s.plan.phase.id);
  const d = deriveNow(s, day(15));
  assert.ok(d.targets.kcal < d.tdee.kcal - 300, 'a deficit is in force');
  assert.equal(s.plan.notices.length, 1);
  assert.match(s.plan.notices[0].text, /baseline weeks are done/);
});

test('a weekly review appears on the check-in day and changes nothing until applied', () => {
  const s = start();
  const events = live(s, 0, 21);
  const reviews = events.filter((e) => e.type === 'review').map((e) => e.n);
  assert.deepEqual(reviews, [7, 14, 21].filter((n) => reviews.includes(n)));
  assert.ok(reviews.length >= 1);
  assert.equal(weekdayOf(day(reviews[0])), 1);
  const pending = s.plan.pendingReview;
  assert.ok(pending && pending.decision);
  assert.equal(pending.decision.action, 'wait');             // first 28 days of the phase
  const before = s.plan.committed.kcal;
  const r = K.applyReview(s, day(21), { ratings: { hunger: 2, energy: 2, sleep: 2, mood: 2, training: 2 } });
  assert.equal(r.fatigue, 2);
  assert.equal(s.plan.committed.kcal, before);
  assert.equal(s.plan.pendingReview, null);
  assert.equal(s.plan.reviews.length, 1);
  assert.deepEqual(K.tick(s, day(21)).filter((e) => e.type === 'review'), []);   // not asked twice in a week
});

test('a slow loss with good logging lowers calories by one bounded step, only when the user accepts', () => {
  const s = start();
  // baseline 14 days at 3,000, then a deficit that produces almost no loss
  live(s, 0, 14 + 42, { kcal: (n) => (n < 14 ? 3200 : deriveNow(s, day(n)).targets.kcal), kg: (n) => (n < 14 ? 95 : 95 - 0.004 * (n - 14)) });
  const pending = s.plan.pendingReview || K.buildReview(s, day(56));
  assert.ok(['audit', 'lower'].includes(pending.decision.action), pending.decision.action);
  s.plan.pendingReview = pending;
  const before = s.plan.committed.kcal;
  if (pending.decision.action === 'audit') {
    K.applyReview(s, day(56), {});
    assert.equal(s.plan.committed.kcal, before);
    assert.equal(s.plan.audit.phaseId, s.plan.phase.id);
    // a week later, still flat and still logging: the next rung is a diet break (the phase is six weeks old)
    live(s, 57, 63, { kcal: (n) => deriveNow(s, day(n)).targets.kcal, kg: (n) => 95 - 0.004 * (n - 14) });
    const again = s.plan.pendingReview || K.buildReview(s, day(63));
    assert.equal(again.decision.action, 'offerBreak', again.decision.key);
    // with breaks switched off the last rung is one bounded step down
    s.plan.dietBreaks = false;
    const last = K.buildReview(s, day(63));
    assert.equal(last.decision.action, 'lower', last.decision.key);
    assert.ok(last.decision.deltaKcal <= -50 && last.decision.deltaKcal >= -250);
    s.plan.pendingReview = last;
    K.applyReview(s, day(63), {});
    assert.equal(s.plan.committed.kcal, before + last.decision.deltaKcal);
    assert.equal(deriveNow(s, day(63)).targets.kcal, before + last.decision.deltaKcal);
    assert.equal(s.plan.committed.lastChangeDay, day(63));
  } else {
    K.applyReview(s, day(56), { accept: false });
    assert.equal(s.plan.committed.kcal, before);
  }
});

test('losing too fast raises calories at once and says so', () => {
  const s = start();
  live(s, 0, 14 + 34, { kcal: (n) => (n < 14 ? 3200 : 2500), kg: (n) => (n < 14 ? 95 : 95 - 0.17 * (n - 14)) });   // about 1.25 %/week
  const raised = s.plan.reviews.filter((r) => r.decision.key === 'tooFast' && r.applied);
  assert.ok(raised.length >= 1, JSON.stringify(s.plan.reviews.map((r) => r.decision.key)));
  assert.ok(raised[0].decision.deltaKcal > 0);
  assert.ok(s.plan.notices.some((x) => /losing faster than is wise/.test(x.text)));
});

test('S10: eating far under the floor asks about the log first, then pauses the deficit', () => {
  const s = start();
  const events = live(s, 0, 26, { kcal: (n) => (n < 14 ? 3000 : 900), kg: (n) => (n < 14 ? 95 : 94) });
  const asked = events.find((e) => e.type === 'askLog');
  const paused = events.find((e) => e.type === 'pause');
  assert.ok(asked, 'the app asks whether the log is complete');
  assert.equal(asked.n, 18);                                 // four days under the floor are on record
  assert.ok(paused && paused.n === asked.n + 2, 'no answer in 48 hours pauses the deficit');
  assert.deepEqual(paused.codes, ['lowIntake']);
  assert.ok(s.profile.screen.paused && s.profile.screen.paused.since === day(20));
  const d = deriveNow(s, day(26));
  assert.equal(d.safety.mode, 'paused');
  assert.equal(d.plan.effectiveKind, 'maintenance');
  assert.equal(s.plan.phase.kind, 'maintenance');            // the loss phase ended; maintenance began
  assert.ok(Math.abs(d.targets.kcal - d.tdee.kcal) <= 60, `${d.targets.kcal} vs ${d.tdee.kcal}`);   // held at the maintenance figure set on the day of the pause
  assert.ok(s.plan.notices.some((x) => x.kind === 'safety'));
  // "my log was not complete" stops the pause
  const t = start();
  for (let n = 0; n <= 26; n++) {
    weigh(t, n, n < 14 ? 95 : 94);
    if (n > 0) eat(t, n - 1, n - 1 < 14 ? 3000 : 900);
    K.tick(t, day(n));
    if (t.profile.screen.logCheck && t.profile.screen.logCheck.answer === null) t.profile.screen.logCheck.answer = 'incomplete';
  }
  assert.equal(t.profile.screen.paused, null);
  assert.equal(t.plan.phase.kind, 'loss');
});

test('D6: disclosed purging goes straight to ED-safe mode and ends all plan management', () => {
  const s = start();
  live(s, 0, 16);
  s.safetyFlags.push({ date: day(17), code: 'purging' });
  weigh(s, 17, 94.5);
  assert.deepEqual(K.tick(s, day(17)).map((e) => e.type), ['edSafe', 'phase']);
  assert.equal(s.plan.phase.kind, 'maintenance', 'the loss phase ends when the numbers are switched off');
  assert.equal(s.plan.phaseHistory.slice(-1)[0].endReason, 'safety');
  assert.equal(s.profile.screen.edSafe.permanent, true);
  assert.equal(s.plan.committed, null);
  assert.equal(deriveNow(s, day(17)).plan.mode, 'none');
  assert.deepEqual(K.tick(s, day(18)), []);
});

test('a diet break is offered after six weeks of deficit and starts only when accepted', () => {
  const s = start();
  const events = live(s, 0, 14 + 43, { kcal: (n) => (n < 14 ? 3200 : 2650), kg: (n) => (n < 14 ? 95 : 95 - 0.065 * (n - 14)) });
  assert.ok(events.some((e) => e.type === 'offer' && e.kind === 'dietBreak'), events.map((e) => e.type).join(','));
  assert.equal(s.plan.phase.kind, 'loss');
  assert.equal(s.plan.offer.kind, 'dietBreak');
  assert.equal(K.acceptOffer(s, day(57)), true);
  assert.equal(s.plan.phase.kind, 'dietBreak');
  K.tick(s, day(57));
  const d = deriveNow(s, day(57));
  assert.equal(d.targets.kcal, d.candidate.targets.kcal);    // maintenance calories during the break
  assert.ok(Math.abs(d.targets.kcal - d.tdee.kcal) <= 10);
});

test('weekly facts: rates, stable weeks and logging shares', () => {
  const s = start();
  for (let n = 0; n <= 35; n++) { weigh(s, n, 95 - 0.05 * n); eat(s, n, 2600); }
  const d = deriveNow(s, day(35));
  const f = K.weeklyFacts(s, day(35), d.series);
  assert.equal(f.weeklyRatesPct.length, 4);
  assert.ok(f.weeklyRatesPct.every((r) => r < -0.2 && r > -0.6), JSON.stringify(f.weeklyRatesPct));
  assert.equal(f.stableWeeks, 0);
  assert.deepEqual(f.adherenceWeeks, [1, 1]);
  assert.deepEqual(K.weeklyRates([], day(35), 2), [null, null]);
});

test('S9, S9a: a past diagnosis latches ED-safe mode; a positive screen alone is extra care and is not latched', () => {
  const s = start();
  s.profile.screen.scoff = [true, true, false, false, false];
  assert.ok(!K.tick(s, D0).some((e) => e.type === 'edSafe'));
  assert.equal(s.profile.screen.edSafe, null);
  assert.equal(deriveNow(s, D0).safety.mode, 'guarded');
  assert.notEqual(deriveNow(s, D0).plan.mode, 'none');
  s.profile.screen.scoff = [false, false, false, false, false];     // "Review my answers", all no
  K.tick(s, D0);
  assert.equal(deriveNow(s, D0).safety.mode, 'standard');
  const h = start();
  h.profile.screen.edHistory = true;
  assert.deepEqual(K.tick(h, D0).map((e) => e.type), ['edSafe']);
  assert.equal(h.profile.screen.edSafe.permanent, true);
  h.profile.screen.edHistory = false;                              // answering again does not lift it
  K.tick(h, D0);
  assert.equal(deriveNow(h, D0).safety.mode, 'edSafe');
  assert.equal(deriveNow(h, D0).plan.mode, 'none');
});

test('D6: the monitors run with hand-entered targets and in the baseline weeks too', () => {
  // a week logged at 600 kcal during the baseline: the app asks about the log
  const s = start();
  const events = live(s, 0, 9, { kcal: () => 600 });
  assert.ok(events.some((e) => e.type === 'askLog'), events.map((e) => e.type).join(','));
  // manual targets, losing about 2.2 % a week: the plan is paused
  const m = start();
  m.plan.mode = 'manual';
  m.plan.manualTargets = { kcal: 2400, proteinG: 150, fatG: null, carbsG: null, fiberG: null, waterMl: null, proteinIsFloor: true };
  const ev = live(m, 0, 40, { kcal: () => 2400, kg: (n) => 95 - 0.3 * n });
  assert.ok(ev.some((e) => e.type === 'pause' && (e.codes.includes('rapidLoss') || e.codes.includes('earlyDrop'))), ev.map((e) => e.type + (e.codes || '')).join(','));
  assert.equal(deriveNow(m, day(40)).safety.mode, 'paused');
});

test('S1: a damaged review record does not stop the keeper', () => {
  const s = start();
  live(s, 0, 20);
  s.plan.reviews = [null, { fatigue: 3 }];
  assert.doesNotThrow(() => K.tick(s, day(21)));
  assert.doesNotThrow(() => K.weeklyFacts(s, day(21), deriveNow(s, day(21)).series));
});
