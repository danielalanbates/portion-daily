// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the skill ladder (rules J2, J6, H5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState } from '../../public/portion-daily/js/core/schema.js';
import { addDays } from '../../public/portion-daily/js/core/dates.js';
import * as L from '../../public/portion-daily/js/engine/ladder.js';

const TODAY = '2026-12-12';
const okSafety = { mode: 'standard', allow: { manualTargets: true } };
function user({ mode = 'calories', goal = 'lose', startedDaysAgo = 40, ladder = null } = {}) {
  const s = defaultState(new Date(2026, 11, 12));
  s.prefs.trackingMode = mode;
  s.goal.type = goal;
  s.goal.startDate = addDays(TODAY, -startedDaysAgo);
  s.meta.onboardedAt = `${addDays(TODAY, -startedDaysAgo)}T08:00:00.000Z`;
  if (ladder) s.prefs.ladder = ladder;
  return s;
}
const entry = (meal) => ({ id: `e${Math.random()}`, meal, name: 'Food', grams: 100, per100: { kcal: 200, protein: 10, fat: 5, carbs: 20 } });
function logDays(s, n, from = 1) {
  for (let i = from; i < from + n; i++) s.days[addDays(TODAY, -i)] = { entries: [entry('Breakfast'), entry('Dinner')], portions: {}, waterMl: 0 };
}

test('tiers and levels', () => {
  assert.equal(L.tierOf('habits'), 0);
  assert.equal(L.tierOf('advanced'), 3);
  assert.equal(L.levelFor('portions').level, 1);
});

test('J6: a loss goal on habits is offered hand portions from day 15, not before', () => {
  assert.equal(L.ladderSuggestion(user({ mode: 'habits', startedDaysAgo: 10 }), { safety: okSafety }, TODAY), null);
  const s = L.ladderSuggestion(user({ mode: 'habits', startedDaysAgo: 14 }), { safety: okSafety }, TODAY);
  assert.equal(s.to, 'portions');
  assert.deepEqual(s.rules, ['J6', 'J2']);
  assert.equal(L.ladderSuggestion(user({ mode: 'habits', goal: 'maintain', startedDaysAgo: 30 }), { safety: okSafety }, TODAY), null);
});

test('J2: under half the days tracked for two weeks → one tier lighter', () => {
  const s = user({ mode: 'macros' });
  logDays(s, 5);
  const step = L.ladderSuggestion(s, { safety: okSafety }, TODAY);
  assert.equal(step.direction, 'down');
  assert.equal(step.to, 'calories');
  assert.equal(step.facts.trackedPct, 36);
  const t = user({ mode: 'macros' });
  logDays(t, 7);
  assert.equal(L.ladderSuggestion(t, { safety: okSafety }, TODAY), null, '7 of 14 is not under half');
});

test('J6 keeps a loss goal at hand portions or above', () => {
  const s = user({ mode: 'portions' });
  assert.equal(L.ladderSuggestion(s, { safety: okSafety }, TODAY), null);
  const m = user({ mode: 'portions', goal: 'maintain' });
  assert.equal(L.ladderSuggestion(m, { safety: okSafety }, TODAY).to, 'habits');
});

test('hand portions count as tracking when two or more are recorded', () => {
  assert.equal(L.trackedDay({ entries: [], portions: { protein: 1, carbs: 1 } }, 'portions'), true);
  assert.equal(L.trackedDay({ entries: [], portions: { protein: 1 } }, 'portions'), false);
  assert.equal(L.trackedDay({ entries: [], portions: { protein: 3 } }, 'calories'), false);
});

test('J2 with H5: a plateau on hand portions with solid tracking → calories and protein', () => {
  const s = user({ mode: 'portions' });
  for (let i = 1; i <= 14; i++) s.days[addDays(TODAY, -i)] = { entries: [], portions: { protein: 2, carbs: 2 }, waterMl: 0 };
  const flat = { safety: okSafety, rate: { change21Pct: 0.1 } };
  assert.equal(L.ladderSuggestion(s, flat, TODAY).to, 'calories');
  assert.equal(L.ladderSuggestion(s, { safety: okSafety, rate: { change21Pct: -0.8 } }, TODAY), null, 'still losing');
  assert.equal(L.ladderSuggestion(s, { safety: { mode: 'standard', allow: { manualTargets: false } }, rate: { change21Pct: 0.1 } }, TODAY), null, 'numbers off');
});

test('waits 14 days after a change, after "not now", and never in protected safety modes', () => {
  const s = user({ mode: 'macros', ladder: { changedAt: addDays(TODAY, -5), snoozedUntil: null } });
  assert.equal(L.ladderSuggestion(s, { safety: okSafety }, TODAY), null);
  const t = user({ mode: 'macros' });
  L.snoozeLadder(t, TODAY);
  assert.equal(t.prefs.ladder.snoozedUntil, addDays(TODAY, 14));
  assert.equal(L.ladderSuggestion(t, { safety: okSafety }, TODAY), null);
  for (const mode of ['edSafe', 'minor', 'unscreened', 'paused']) {
    assert.equal(L.ladderSuggestion(user({ mode: 'macros' }), { safety: { mode, allow: {} } }, TODAY), null, mode);
  }
});

test('accepting J6 sets the level and turns weighing on weekly if it was off', () => {
  const s = user({ mode: 'habits', startedDaysAgo: 20 });
  s.prefs.weighing.frequency = 'off';
  const step = L.ladderSuggestion(s, { safety: okSafety }, TODAY);
  L.acceptLadder(s, TODAY, step);
  assert.equal(s.prefs.trackingMode, 'portions');
  assert.equal(s.prefs.skillLevel, 1);
  assert.equal(s.prefs.weighing.frequency, 'weekly');
  assert.equal(s.prefs.ladder.changedAt, TODAY);
  assert.match(L.ladderText(step), /hand portions/);
});
