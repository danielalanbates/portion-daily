// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — diet phases and the weekly review (SCIENCE.md sections G, H, L).
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../../public/portion-daily/js/core/dates.js';
import { defaultState } from '../../public/portion-daily/js/core/schema.js';
import * as Ph from '../../public/portion-daily/js/engine/phases.js';
import * as R from '../../public/portion-daily/js/engine/review.js';

const D0 = '2026-09-01';
const day = (n) => addDays(D0, n);
const fresh = (goalType = 'lose', extra = {}) => { const s = defaultState(new Date(2026, 8, 1)); s.goal.type = goalType; s.goal.startDate = D0; Object.assign(s.goal, extra); return s; };
/** Run the plan forward, applying every automatic transition, and return the kinds seen. */
function run(state, fromDay, toDay, facts = () => ({})) {
  const seen = [];
  for (let n = fromDay; n <= toDay; n++) {
    const t = Ph.nextTransition(state, day(n), facts(n));
    if (t && t.auto) { Ph.applyTransition(state.plan, t, day(n)); seen.push([n, state.plan.phase.kind, state.plan.phase.reason]); }
  }
  return seen;
}

test('G10: everyone starts with a two-week baseline at maintenance, then the goal phase', () => {
  const s = fresh('lose');
  assert.deepEqual(run(s, 0, 20, () => ({ kg: 90 })), [[0, 'maintenance', 'baseline'], [14, 'loss', 'goal']]);
  assert.equal(s.plan.phase.plannedWeeks, 12);
  assert.equal(s.plan.phase.startKg, 90);
  assert.equal(s.plan.phaseHistory.length, 1);
  assert.equal(s.plan.phaseHistory[0].endReason, 'baselineDone');
  const gain = fresh('gain');
  run(gain, 0, 20);
  assert.deepEqual([gain.plan.phase.kind, gain.plan.phase.plannedWeeks], ['gain', 16]);
  const keep = fresh('maintain');
  run(keep, 0, 20);
  assert.deepEqual([keep.plan.phase.kind, keep.plan.phase.plannedWeeks], ['maintenance', null]);
  const stab = fresh('lose', { stabilityFirst: true });
  assert.deepEqual(run(stab, 0, 60), [[0, 'maintenance', 'stabilityFirst'], [56, 'loss', 'goal']]);
});

test('G1/G7: a loss phase runs its twelve weeks, then maintenance for the longer of 8 weeks or half the loss', () => {
  const s = fresh('lose');
  const seen = run(s, 0, 14 + 84 + 2, () => ({ kg: 88 }));
  assert.deepEqual(seen.map((x) => x.slice(1)), [['maintenance', 'baseline'], ['loss', 'goal'], ['maintenance', 'afterLoss']]);
  assert.equal(seen[2][0], 14 + 84);
  assert.equal(s.plan.phase.plannedWeeks, 8);
  assert.equal(Ph.defaultWeeks('maintenance', { afterLossWeeks: 24 }), 12);
  assert.equal(Ph.defaultWeeks('maintenance'), null);
  assert.deepEqual(Ph.weeksRange('loss'), [8, 16]);
});

test('G2: a loss phase ends early at goal weight, at 10 % lost, or when fatigue or logging says so', () => {
  const base = () => { const s = fresh('lose', { targetWeightKg: 80 }); run(s, 0, 14, () => ({ kg: 90 })); return s; };
  const trig = (facts, n = 40) => { const s = base(); return Ph.endTrigger(s.plan.phase, s.plan.phaseHistory, day(n), { goal: s.goal, ...facts }); };
  assert.equal(trig({ kg: 85 }), null);
  assert.equal(trig({ kg: 79.9 }).code, 'goalReached');
  assert.equal(trig({ kg: 81 }).code, 'tenPercent');                 // 90 → 81 is 10 %
  assert.equal(trig({ kg: 85, fatigueWeeks: [3, 4.2, 4.0] }).code, 'fatigue');
  assert.equal(trig({ kg: 85, fatigueWeeks: [4.5, 3.9] }), null);
  assert.equal(trig({ kg: 85, adherenceWeeks: [0.9, 0.4, 0.3] }).code, 'adherence');
  assert.equal(trig({ kg: 85, safety: { allow: { deficit: false } } }).code, 'safety');
  // the next phase after any of these is maintenance
  const s = base();
  const t = Ph.nextTransition(s, day(40), { kg: 79.9 });
  assert.equal(t.auto, true);
  assert.equal(t.next.kind, 'maintenance');
});

test('G3: after six weeks of deficit a one-week break is offered, never forced, and the loss phase resumes after it', () => {
  const s = fresh('lose');
  run(s, 0, 14, () => ({ kg: 90 }));
  assert.equal(Ph.nextTransition(s, day(14 + 41), { kg: 88 }), null);
  const offer = Ph.nextTransition(s, day(14 + 42), { kg: 88 });
  assert.equal(offer.auto, false);
  assert.equal(offer.offer, 'dietBreak');
  assert.equal(offer.next.plannedWeeks, 1);
  const lossId = s.plan.phase.id;
  Ph.applyTransition(s.plan, offer, day(56));
  assert.equal(s.plan.phase.kind, 'dietBreak');
  assert.equal(s.plan.phase.resumeOf, lossId);
  const seen = run(s, 57, 70, () => ({ kg: 88.5 }));
  assert.deepEqual(seen, [[63, 'loss', 'resume']]);
  assert.equal(s.plan.phase.plannedWeeks, 6);            // six of the twelve weeks were used
  assert.equal(s.plan.phase.startKg, 90);                // the 10 % rule still counts from the original start
  // break weeks do not count as deficit weeks
  assert.equal(Ph.deficitWeeks(s.plan.phaseHistory, s.plan.phase, day(70)), 7);
  assert.equal(Ph.weeksSinceBreak(s.plan.phaseHistory, s.plan.phase, day(70)), 1);
  // a user who switched breaks off is not asked
  const off = fresh('lose'); off.plan.dietBreaks = false;
  run(off, 0, 14);
  assert.equal(Ph.nextTransition(off, day(14 + 42), { kg: 88 }), null);
});

test('G1: twenty-four weeks in a deficit forces maintenance', () => {
  const s = fresh('lose');
  run(s, 0, 14, () => ({ kg: 100 }));
  s.plan.phase.plannedWeeks = 40;                          // however long the phase was set
  assert.equal(Ph.endTrigger(s.plan.phase, s.plan.phaseHistory, day(14 + 167), { kg: 95, goal: s.goal }), null);
  assert.equal(Ph.endTrigger(s.plan.phase, s.plan.phaseHistory, day(14 + 168), { kg: 95, goal: s.goal }).code, 'hardStop');
});

test('G7: a new loss phase unlocks only after four stable, recovered weeks of maintenance', () => {
  assert.deepEqual(Ph.canStartLoss({ maintenanceWeeks: 8, stableWeeks: 4, fatigue: 2 }), { ok: true, reasons: [] });
  assert.equal(Ph.canStartLoss({ maintenanceWeeks: 2, stableWeeks: 4, fatigue: 2 }).ok, false);
  assert.equal(Ph.canStartLoss({ maintenanceWeeks: 8, stableWeeks: 2, fatigue: 2 }).ok, false);
  assert.equal(Ph.canStartLoss({ maintenanceWeeks: 8, stableWeeks: 4, fatigue: 3 }).ok, false);
  assert.equal(Ph.canStartLoss({ maintenanceWeeks: 8, stableWeeks: 4, fatigue: null }).ok, true);
  const s = fresh('lose', { targetWeightKg: 75 });
  run(s, 0, 14 + 84, () => ({ kg: 84 }));
  assert.equal(s.plan.phase.kind, 'maintenance');
  const start = 14 + 84;
  assert.equal(Ph.nextTransition(s, day(start + 30), { kg: 84, stableWeeks: 4, fatigueWeeks: [2] }), null);   // planned 8 weeks not done
  const offer = Ph.nextTransition(s, day(start + 57), { kg: 84, stableWeeks: 4, fatigueWeeks: [2] });
  assert.equal(offer.offer, 'newLoss');
  assert.equal(offer.auto, false);
  assert.equal(Ph.nextTransition(s, day(start + 57), { kg: 84, stableWeeks: 1, fatigueWeeks: [2] }), null);
  assert.equal(Ph.nextTransition(s, day(start + 57), { kg: 84, stableWeeks: 4, fatigueWeeks: [2], safety: { allow: { deficit: false } } }), null);
  assert.equal(Ph.nextTransition(s, day(start + 57), { kg: 74, stableWeeks: 4, fatigueWeeks: [2] }), null);    // already at goal
});

test('G9: gain phases end on a growing waist or runaway gain; maintenance never ends by itself', () => {
  const s = fresh('gain');
  run(s, 0, 14);
  const p = s.plan.phase;
  assert.equal(Ph.endTrigger(p, [], day(40), { waistChangePct: 3 }), null);
  assert.equal(Ph.endTrigger(p, [], day(40), { waistChangePct: 5.5 }).code, 'waist');
  assert.equal(Ph.endTrigger(p, [], day(40), { gainRateRatio: 2.4 }).code, 'tooFast');
  assert.equal(Ph.endTrigger(p, [], day(14 + 112), {}).code, 'planned');
  const m = fresh('maintain');
  run(m, 0, 400);
  assert.equal(m.plan.phaseHistory.length, 1);
});

test('the timeline shows where the plan is and what comes next', () => {
  const s = fresh('lose');
  run(s, 0, 0);
  assert.deepEqual(Ph.timeline(s, day(3)).map((x) => [x.label, x.status]), [['Baseline', 'now'], ['Fat loss', 'next']]);
  run(s, 1, 30, () => ({ kg: 90 }));
  const t = Ph.timeline(s, day(30));
  assert.deepEqual(t.map((x) => [x.label, x.status]), [['Baseline', 'done'], ['Fat loss', 'now'], ['Maintenance', 'next']]);
  assert.equal(t[1].note, 'Week 3 of 12');
  assert.deepEqual(Ph.progressOf(s.plan.phase, day(30)), { day: 17, week: 3, daysLeft: 68, weeksLeft: 10, over: false });
});

// ---------------- weekly review ----------------

const loss = { kind: 'loss', startDate: D0 };
const good = { loggedShare: 0.93, withinBand: true, weighInsOk: true };
const base = (over = {}) => ({ phase: loss, today: day(45), target: { kcal: 2400, ratePct: 0.5 }, candidateKcal: 2400, floorKcal: 1500, rate: { pct14: -0.5, pct28: -0.5, weeksTooFast: 0, change21Pct: -1.5 }, adherence: good, lastChangeDay: null, flags: {}, ...over });

test('H4: steps are 50–250 kcal, at most 10 % of the target, rounded to 25', () => {
  assert.equal(R.boundedStep(-130, 2400), -125);
  assert.equal(R.boundedStep(-20, 2400), -50);
  assert.equal(R.boundedStep(-600, 2400), -225);         // 10 % of 2,400 = 240 → 225
  assert.equal(R.boundedStep(-600, 3200), -250);
  assert.equal(R.boundedStep(300, 1400), 125);           // 10 % of 1,400 = 140 → 125
  assert.equal(R.boundedStep(90, 2400), 100);
});

test('H1: nothing changes in the first 28 days of a phase, then at most once a fortnight', () => {
  const early = R.decide(base({ today: day(20), rate: { pct14: 0, pct28: 0, weeksTooFast: 0, change21Pct: 0 } }));
  assert.deepEqual([early.action, early.key, early.deltaKcal], ['wait', 'settling', 0]);
  const recent = R.decide(base({ rate: { pct14: -0.1, pct28: -0.1, weeksTooFast: 0, change21Pct: -0.5 }, lastChangeDay: day(40) }));
  assert.deepEqual([recent.action, recent.key], ['wait', 'recentChange']);
});

test('H2: within ±0.15 of the planned rate, hold', () => {
  for (const pct14 of [-0.5, -0.36, -0.64]) assert.deepEqual([R.decide(base({ rate: { pct14, weeksTooFast: 0, change21Pct: -1.4 } })).action], ['hold']);
  assert.equal(R.decide(base({ rate: { pct14: -0.8, weeksTooFast: 0, change21Pct: -2.4 } })).key, 'aheadButSafe');
});

test('H3: slower than planned with thin data means coaching, never a cut', () => {
  const slow = { pct14: -0.1, weeksTooFast: 0, change21Pct: -0.6 };
  assert.deepEqual([R.decide(base({ rate: slow, adherence: { ...good, loggedShare: 0.6 } })).action, R.decide(base({ rate: slow, adherence: { ...good, loggedShare: 0.6 } })).key], ['coachAdherence', 'logMore']);
  assert.equal(R.decide(base({ rate: slow, adherence: { ...good, weighInsOk: false } })).key, 'weighMore');
  const over = R.decide(base({ rate: slow, adherence: { ...good, withinBand: false } }));
  assert.deepEqual([over.action, over.key, over.deltaKcal], ['coachAdherence', 'overTarget', 0]);
});

test('H4/H8: slower than planned with good data lowers calories by one bounded step toward the new estimate', () => {
  const r = R.decide(base({ rate: { pct14: -0.2, weeksTooFast: 0, change21Pct: -0.9 }, candidateKcal: 2270 }));
  assert.deepEqual([r.action, r.deltaKcal, r.toKcal, r.key], ['lower', -125, 2275, 'slowLower']);
  assert.deepEqual(r.reasons, ['H4', 'H8']);
  // no direction from the estimate: the default step
  assert.equal(R.decide(base({ rate: { pct14: -0.2, weeksTooFast: 0, change21Pct: -0.9 }, candidateKcal: 2450 })).deltaKcal, -100);
  // never below the floor
  const floor = R.decide(base({ target: { kcal: 1540, ratePct: 0.5 }, rate: { pct14: -0.1, weeksTooFast: 0, change21Pct: -0.6 }, candidateKcal: 1300 }));
  assert.deepEqual([floor.toKcal, floor.deltaKcal], [1500, -40]);
  assert.ok(floor.reasons.includes('D1'));
  const atFloor = R.decide(base({ target: { kcal: 1500, ratePct: 0.5 }, rate: { pct14: -0.1, weeksTooFast: 0, change21Pct: -0.6 }, candidateKcal: 1300 }));
  assert.deepEqual([atFloor.action, atFloor.key], ['hold', 'atFloor']);
});

test('H5: a plateau gets the cheap fixes first: audit, steps, a break, and only then fewer calories', () => {
  const flat = { pct14: 0, weeksTooFast: 0, change21Pct: -0.1 };
  assert.deepEqual([R.decide(base({ rate: flat })).action, R.decide(base({ rate: flat })).key], ['audit', 'plateauAudit']);
  assert.equal(R.decide(base({ rate: flat, flags: { auditDone: true, stepsDropped: true } })).action, 'restoreSteps');
  assert.equal(R.decide(base({ rate: flat, flags: { auditDone: true, breakAvailable: true } })).action, 'offerBreak');
  assert.equal(R.decide(base({ today: day(35), rate: flat, flags: { auditDone: true, breakAvailable: true } })).action, 'lower');   // too early in the phase for a break
  const last = R.decide(base({ rate: flat, flags: { auditDone: true } }));
  assert.deepEqual([last.action, last.key], ['lower', 'plateauLower']);
});

test('H6/C3: losing too fast for two weeks raises calories, even early and even with thin logging', () => {
  const fast = R.decide(base({ today: day(18), rate: { pct14: -1.3, weeksTooFast: 2, change21Pct: -3 }, adherence: { loggedShare: 0.3, withinBand: false, weighInsOk: false }, candidateKcal: 2600 }));
  assert.deepEqual([fast.action, fast.deltaKcal, fast.key], ['raise', 200, 'tooFast']);
  assert.equal(R.decide(base({ today: day(10), rate: { pct14: -1.3, weeksTooFast: 2, change21Pct: -3 } })).action, 'wait');   // days 1–14 are water
  assert.equal(R.weeksTooFast([-0.4, -1.1, -1.2], 0.5), 2);
  assert.equal(R.weeksTooFast([-1.2, -0.5], 0.5), 0);
  assert.equal(R.weeksTooFast([-0.8, -0.8], 0.5), 2);     // plan + 0.25 = 0.75
  assert.equal(R.weeksTooFast([-0.8, -0.8], 0.75), 0);
});

test('H7: maintenance corrects drift either way; gain phases move by 5 % over four weeks', () => {
  const m = { kind: 'maintenance', startDate: D0 };
  const dm = (pct28, extra = {}) => R.decide(base({ phase: m, target: { kcal: 2600, ratePct: 0 }, rate: { pct14: pct28, pct28, weeksTooFast: 0, change21Pct: pct28 * 3 }, ...extra }));
  assert.equal(dm(0.1).key, 'stable');
  assert.deepEqual([dm(0.3).action, dm(0.3).deltaKcal], ['lower', -100]);
  assert.deepEqual([dm(-0.3).action, dm(-0.3).deltaKcal], ['raise', 100]);
  assert.equal(dm(0.3, { adherence: { ...good, loggedShare: 0.5 } }).action, 'coachAdherence');
  assert.equal(R.decide(base({ phase: { kind: 'dietBreak', startDate: D0 }, today: day(5) })).key, 'onBreak');
  const g = { kind: 'gain', startDate: D0 };
  const dg = (pct28) => R.decide(base({ phase: g, target: { kcal: 3000, ratePct: 0.25 }, rate: { pct28, weeksTooFast: 0 } }));
  assert.deepEqual([dg(0.5).action, dg(0.5).deltaKcal], ['lower', -150]);
  assert.deepEqual([dg(0.05).action, dg(0.05).deltaKcal], ['raise', 150]);
  assert.equal(dg(0.3).action, 'hold');
});

test('fatigue score, review timing and regain zones', () => {
  assert.equal(R.fatigueScore({ hunger: 4, energy: 3, sleep: 2, mood: 3, training: 3 }), 3);
  assert.equal(R.fatigueScore({ hunger: 5, energy: 4 }), null);
  assert.equal(R.fatigueScore(null), null);
  assert.equal(R.reviewDue([], '2026-12-07', 1, 1), true);
  assert.equal(R.reviewDue([], '2026-12-08', 2, 1), false);
  assert.equal(R.reviewDue([{ date: '2026-12-07' }], '2026-12-10', 4, 4), false);     // only three days ago
  assert.equal(R.reviewDue([{ date: '2026-11-30' }], '2026-12-07', 1, 1), true);
  assert.equal(R.reviewDue([{ date: '2026-11-25' }], '2026-12-05', 6, 1), true);      // ten days without one
  assert.deepEqual(R.regainZone(80, 80.9), { zone: 'green', deltaKg: 0.9, deltaPct: 1.1 });
  assert.equal(R.regainZone(80, 81.4).zone, 'yellow');
  assert.equal(R.regainZone(60, 61.25).zone, 'yellow');   // 2 % of 60 kg = 1.2 kg
  assert.equal(R.regainZone(80, 82.3).zone, 'red');
  assert.equal(R.regainZone(60, 61.85).zone, 'red');      // 3 % of 60 kg = 1.8 kg
  assert.equal(R.regainZone(80, 78).zone, 'green');
});
