// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — the shape of the week (rules I1, G5) and holidays at
// maintenance (rule B7): what the engine allows, and that no single day ever
// leaves the limits of S5.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, weekdayOf } from '../../public/portion-daily/js/core/dates.js';
import { defaultState } from '../../public/portion-daily/js/core/schema.js';
import { deriveNow } from '../../public/portion-daily/js/engine/derive.js';
import * as K from '../../public/portion-daily/js/engine/keeper.js';
import { weekShape, shapedTargets, shapeOff, tidyShape, refeedDays, weekRows, kcalOn, WEEK } from '../../public/portion-daily/js/engine/week.js';
import { holidayWindow, holidayPhase, phaseLabel, progressOf, timeline } from '../../public/portion-daily/js/engine/phases.js';
import { floorFor, enterEdSafe } from '../../public/portion-daily/js/engine/safety.js';
import { PHASE } from '../../public/portion-daily/js/engine/constants.js';

const OK = { mode: 'standard', allow: { deficit: true }, limits: {} };
const T = { kcal: 1800, proteinG: 130, fatG: 60, carbsG: 185, fiberG: 25 };
const weekTotal = (targets, shape) => weekRows(targets, shape).reduce((sum, r) => sum + r.kcal, 0);

test('I1: a flex week moves energy between days and keeps the week\'s total', () => {
  const shape = weekShape({ cycling: { enabled: true, kind: 'flex', highDays: [5, 6, 0], highDeltaKcal: 300 }, targets: { ...T, kcal: 2300 }, tdeeKcal: 2300, floorKcal: 1200, phaseKind: 'maintenance', safety: OK, profile: {} });
  assert.deepEqual([shape.kind, shape.highKcal, shape.lowKcal, shape.limitedBy], ['flex', 2600, 2080, null]);
  assert.ok(Math.abs(weekTotal({ kcal: 2300 }, shape) - 7 * 2300) <= 35, 'the week adds up');
  assert.equal(kcalOn({ kcal: 2300 }, shape, 6), 2600);
  assert.equal(kcalOn({ kcal: 2300 }, shape, 2), 2080);
});

test('I1, S5: in a loss phase no day is above energy use, under the floor, or past the daily deficit limit', () => {
  // 1,800 against 2,300 used; the largest daily gap allowed is 575 (25%), so the other days may not go under 1,725.
  const args = { targets: T, tdeeKcal: 2300, floorKcal: 1200, maxDeficitKcal: 575, phaseKind: 'loss', safety: OK, profile: {} };
  const shape = weekShape({ ...args, cycling: { enabled: true, kind: 'flex', highDays: [6, 0], highDeltaKcal: 400 } });
  assert.deepEqual([shape.highKcal, shape.lowKcal, shape.limitedBy], [1980, 1730, 'cap']);
  assert.ok(shape.lowKcal >= 2300 - 575 && shape.highKcal <= 2300);
  // Asking for more than energy use allows is held at energy use.
  const big = weekShape({ ...args, maxDeficitKcal: 1000, cycling: { enabled: true, kind: 'flex', highDays: [6], highDeltaKcal: 1000 } });
  assert.deepEqual([big.highKcal, big.limitedBy], [2300, 'energyUse']);
  assert.ok(big.lowKcal >= 1300);
  // The floor wins over everything: a target already at the floor cannot be shaped.
  assert.equal(weekShape({ ...args, targets: { ...T, kcal: 1200 }, cycling: { enabled: true, kind: 'flex', highDays: [6], highDeltaKcal: 300 } }), null);
  // Never more than 15% of the week.
  const wide = weekShape({ cycling: { enabled: true, kind: 'flex', highDays: [1, 3, 5], highDeltaKcal: 1000 }, targets: { ...T, kcal: 1500 }, tdeeKcal: 1500, floorKcal: 0, phaseKind: 'maintenance', safety: OK, profile: {} });
  assert.ok(3 * wide.upKcal <= WEEK.MOVE_MAX_SHARE * 7 * 1500 && wide.limitedBy === 'share', JSON.stringify(wide));
  // Property: across many inputs every day stays inside the limits and the week adds up.
  for (let base = 1250; base <= 2600; base += 150) {
    for (const days of [[6], [6, 0], [1, 3, 5]]) {
      for (const delta of WEEK.CHOICES_KCAL) {
        const tdee = base + 450;
        const s = weekShape({ cycling: { enabled: true, kind: 'flex', highDays: days, highDeltaKcal: delta }, targets: { ...T, kcal: base }, tdeeKcal: tdee, floorKcal: 1200, maxDeficitKcal: 0.25 * tdee, phaseKind: 'loss', safety: OK, profile: {} });
        if (!s) continue;
        assert.ok(s.lowKcal >= 1200 && s.lowKcal >= Math.floor(tdee - 0.25 * tdee) && s.highKcal <= Math.ceil(tdee / 10) * 10, `${base}/${days}/${delta}: ${JSON.stringify(s)}`);
        assert.ok(Math.abs(weekTotal({ kcal: base }, s) - 7 * base) <= 40, `${base}/${days}/${delta}: week total`);
      }
    }
  }
});

test('G5: refeed days are two consecutive days toward maintenance, as carbohydrate, for strength-trained users in a loss phase', () => {
  const args = { cycling: { enabled: true, kind: 'refeed', highDays: [6] }, targets: T, tdeeKcal: 2300, floorKcal: 1200, maxDeficitKcal: 1000, phaseKind: 'loss', safety: OK };
  const shape = weekShape({ ...args, profile: { resistanceTraining: true } });
  assert.deepEqual([shape.kind, shape.highDays, shape.highKcal, shape.lowKcal], ['refeed', [6, 0], 2300, 1600]);
  assert.equal(2 * shape.highKcal + 5 * shape.lowKcal, 7 * 1800);
  const high = shapedTargets(T, shape, 6);
  const low = shapedTargets(T, shape, 3);
  assert.deepEqual([high.kcal, high.proteinG, high.fatG, high.carbsG], [2300, 130, 60, 310]);
  assert.deepEqual([low.kcal, low.proteinG, low.fatG, low.carbsG], [1600, 130, 60, 135]);
  assert.deepEqual(refeedDays(6), [6, 0]);
  // Not for people who do not strength train, not outside a loss phase, not in the caution group.
  assert.equal(weekShape({ ...args, profile: {} }), null);
  assert.equal(shapeOff({ safety: OK, phaseKind: 'loss', profile: {}, kind: 'refeed' }), 'needsTraining');
  assert.equal(shapeOff({ safety: OK, phaseKind: 'maintenance', profile: { resistanceTraining: true }, kind: 'refeed' }), 'notInLoss');
  assert.equal(shapeOff({ safety: { ...OK, caution: true }, phaseKind: 'loss', profile: { resistanceTraining: true }, kind: 'refeed' }), 'notOffered');
  assert.equal(shapeOff({ safety: { ...OK, allow: { deficit: true, refeeds: false } }, phaseKind: 'loss', profile: { resistanceTraining: true }, kind: 'refeed' }), 'notOffered');
});

test('S4: the week is even in every no-deficit state, without numbers, and during a break or holiday', () => {
  const cycling = { enabled: true, kind: 'flex', highDays: [6], highDeltaKcal: 300 };
  const base = { cycling, targets: T, tdeeKcal: 2300, floorKcal: 1200, phaseKind: 'loss', profile: {} };
  assert.equal(weekShape({ ...base, safety: { mode: 'paused', allow: { deficit: false }, limits: {} } }), null);
  assert.equal(weekShape({ ...base, safety: { mode: 'edSafe', allow: { deficit: false, targets: false }, limits: {} } }), null);
  assert.equal(weekShape({ ...base, safety: { mode: 'standard', allow: { deficit: true, flexWeek: false }, limits: {} } }), null);
  assert.equal(weekShape({ ...base, safety: OK, phaseKind: 'dietBreak' }), null);
  assert.equal(weekShape({ ...base, safety: OK, holiday: true }), null);
  assert.equal(weekShape({ ...base, safety: OK, mode: 'none' }), null);
  assert.equal(weekShape({ ...base, safety: OK, cycling: { ...cycling, enabled: false } }), null);
  assert.equal(shapeOff({ safety: { mode: 'minor', allow: {} }, phaseKind: 'loss' }), 'numbersOff');
  assert.equal(shapeOff({ safety: { mode: 'standard', allow: { deficit: false } }, phaseKind: 'loss' }), 'noDeficit');
  assert.deepEqual(tidyShape({ enabled: true, highDays: [6, 6, 9, 0, 1, 2], highDeltaKcal: 99999 }), { enabled: true, kind: 'flex', highDays: [6, 0, 1], highDeltaKcal: 1000 });
});

// ---- a real user, through the whole engine ----
const D0 = '2026-09-07';
const day = (n) => addDays(D0, n);
const entry = (meal, kcal, protein) => ({ id: `${meal}-${kcal}`, foodId: 'custom:x', name: `${meal} food`, brand: '', meal, grams: 100, per100: { kcal, protein, fat: 10, carbs: 20 }, source: 'custom', at: null });
function user(last = 30, edit = null) {
  const s = defaultState(new Date(2026, 8, 7));
  Object.assign(s.profile, { sex: 'female', birthDate: '1988-03-02', birthYear: 1988, heightCm: 168, activity: 'light', resistanceTraining: false });
  s.profile.screen.answeredAt = '2026-09-07T08:00:00.000Z';
  s.goal = { ...s.goal, type: 'lose', startDate: D0, startWeightKg: 84, targetWeightKg: 74 };
  s.meta.onboardedAt = '2026-09-07T08:00:00.000Z';
  if (edit) edit(s);
  for (let n = 0; n <= last; n++) {
    s.weights.push({ date: day(n), kg: Math.round((84 - (n > 14 ? 0.055 * (n - 14) : 0) + [0.3, -0.2, 0.4, -0.3, 0.1, -0.2, 0.2][n % 7]) * 100) / 100 });
    if (n > 0) s.days[day(n - 1)] = { entries: [entry('Breakfast', 900, 50), entry('Dinner', n - 1 < 14 ? 1350 : 950, 55)] };
    K.tick(s, day(n));
  }
  return s;
}

test('the engine applies a chosen week to today only, and leaves the weekly average alone', () => {
  const s = user(30);
  const today = day(30);
  const even = deriveNow(s, today);
  assert.equal(even.shape, null);
  assert.equal(even.phaseKind, 'loss');
  assert.equal(even.dayTargets.kcal, even.targets.kcal);
  s.plan.cycling = { enabled: true, kind: 'flex', highDays: [weekdayOf(today)], highDeltaKcal: 200 };
  const d = deriveNow(s, today);
  assert.ok(d.shape && d.highDay, 'today is a higher day');
  assert.equal(d.targets.kcal, even.targets.kcal, 'the weekly average is unchanged');
  assert.equal(d.dayTargets.kcal, d.shape.highKcal);
  assert.ok(d.dayTargets.kcal > even.targets.kcal && d.dayTargets.kcal <= Math.ceil(d.tdee.kcal / 10) * 10);
  assert.equal(Math.round(d.left.kcal), Math.round(d.dayTargets.kcal - d.totals.kcal), 'what is left follows today\'s own target');
  const floor = floorFor(s.profile, d.kg).kcal;
  for (const row of weekRows(d.targets, d.shape)) assert.ok(row.kcal >= floor, `${row.name} is not under the floor`);
  const tomorrow = deriveNow(s, addDays(today, 1));
  assert.equal(tomorrow.highDay, false);
  assert.equal(tomorrow.dayTargets.kcal, tomorrow.shape.lowKcal);
  // A planned higher day eaten as planned is not "extra calories this week".
  s.days[today] = { entries: [entry('Breakfast', d.shape.highKcal, 90)] };
  const next = deriveNow(s, addDays(today, 1));
  assert.equal(next.balance, null);
  // ED-safe mode: no shape, no numbers.
  enterEdSafe(s.profile.screen, today, 'history');
  K.tick(s, today);
  assert.equal(deriveNow(s, today).shape, null);
});

test('B7: a holiday holds the plan at maintenance, resumes the phase, and checks in two weeks later', () => {
  const s = user(30);
  const today = day(30);
  assert.equal(s.plan.phase.kind, 'loss');
  const lossKcal = deriveNow(s, today).targets.kcal;
  assert.deepEqual(holidayWindow(day(33), day(32), today), { ok: false, days: 0, reason: 'order' });
  assert.equal(holidayWindow(day(20), day(22), today).reason, 'past');
  assert.equal(holidayWindow(day(33), day(33 + PHASE.HOLIDAY_MAX_DAYS), today).reason, 'long');
  assert.equal(K.setHoliday(s, today, { start: 'soon', end: day(40) }).ok, false);
  assert.deepEqual(K.setHoliday(s, today, { start: day(33), end: day(39), label: 'Lake week' }), { ok: true, days: 7, reason: null });
  assert.deepEqual(K.holidayStatus(s, today), { start: day(33), end: day(39), label: 'Lake week', active: false, upcoming: true, daysLeft: null, daysUntil: 3 });
  K.tick(s, day(31)); K.tick(s, day(32));
  assert.equal(s.plan.phase.kind, 'loss', 'nothing changes before the first day');
  const events = K.tick(s, day(33));
  assert.ok(events.some((e) => e.type === 'phase' && e.reason === 'holiday'));
  assert.deepEqual([s.plan.phase.kind, s.plan.phase.reason, s.plan.phase.plannedDays], ['dietBreak', 'holiday', 7]);
  assert.equal(phaseLabel(s.plan.phase), 'Holiday at maintenance');
  const during = deriveNow(s, day(34));
  assert.ok(during.holiday && during.targets.kcal > lossKcal && Math.abs(during.targets.kcal - during.tdee.kcal) <= 10, `at maintenance: ${during.targets.kcal} vs ${during.tdee.kcal}`);
  assert.equal(during.shape, null);
  assert.match(s.plan.notices.slice(-1)[0].text, /holiday at maintenance has begun: 7 days/);
  assert.equal(K.holidayStatus(s, day(34)).daysLeft, 6);
  assert.equal(progressOf(s.plan.phase, day(39)).over, false);
  assert.match(timeline(s, day(34)).find((p) => p.status === 'now').note, /Day 2 of 7/);
  assert.equal(timeline(s, day(34)).find((p) => p.status === 'next').label, 'Fat loss resumes');
  for (let n = 34; n <= 40; n++) { s.weights.push({ date: day(n), kg: 83.4 }); K.tick(s, day(n)); }
  assert.deepEqual([s.plan.phase.kind, s.plan.phase.reason], ['loss', 'resume'], 'the loss phase resumes the day after');
  assert.equal(s.plan.holiday, null);
  assert.equal(s.plan.holidayCheck.due, day(39 + PHASE.HOLIDAY_CHECKIN_DAYS));
  for (let n = 41; n <= 53; n++) { s.weights.push({ date: day(n), kg: 83.3 }); K.tick(s, day(n)); }
  const note = s.plan.notices.slice(-1)[0];
  assert.deepEqual([note.kind, note.rule, s.plan.holidayCheck], ['holiday', 'B7', null]);
  assert.match(note.text, /^Holiday check-in: two weeks on/);
  assert.ok(!/make up|burn|earn/i.test(note.text));
});

test('B7: a holiday can be ended early or cancelled, and works from a maintenance phase too', () => {
  const s = user(30);
  K.setHoliday(s, day(30), { start: day(30), end: day(36) });
  K.tick(s, day(30));
  assert.equal(s.plan.phase.reason, 'holiday');
  K.tick(s, day(31)); K.tick(s, day(32));
  assert.equal(K.endHoliday(s, day(32)), true);
  K.tick(s, day(32));
  assert.deepEqual([s.plan.phase.kind, s.plan.phase.reason], ['loss', 'resume']);
  assert.equal(K.holidayStatus(s, day(32)), null);
  // cancelled before it begins
  K.setHoliday(s, day(32), { start: day(40), end: day(42) });
  assert.equal(K.endHoliday(s, day(33)), true);
  assert.equal(s.plan.holiday, null);
  K.tick(s, day(40));
  assert.equal(s.plan.phase.kind, 'loss');
  // someone already at maintenance: no phase change, and the check-in still comes
  const m = user(20, (x) => { x.goal.type = 'maintain'; });
  assert.equal(m.plan.phase.kind, 'maintenance');
  K.setHoliday(m, day(20), { start: day(21), end: day(23) });
  for (let n = 21; n <= 24; n++) K.tick(m, day(n));
  assert.equal(m.plan.phase.kind, 'maintenance');
  assert.equal(m.plan.holidayCheck.due, day(23 + PHASE.HOLIDAY_CHECKIN_DAYS));
  assert.equal(holidayPhase(day(1), day(10), { id: 'x' }).plannedWeeks, 2);
});
