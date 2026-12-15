// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the motivation mix and pledges.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, startOfWeek } from '../../public/portion-daily/js/core/dates.js';
import { defaultState } from '../../public/portion-daily/js/core/schema.js';
import { evaluate } from '../../public/portion-daily/js/engine/safety.js';
import { MOTIVES, FEATURES, motiveOrder, featureMix, lead } from '../../public/portion-daily/js/engine/motivation.js';
import { PLEDGE, maxPerWeek, pledgeAllowed, makePledge, countWeek, weeksOf, tally, keepPledges } from '../../public/portion-daily/js/engine/money.js';

const MON = '2026-09-07';
const day = (n) => addDays(MON, n);
const entry = (meal) => ({ id: meal, foodId: 'c', name: meal, brand: '', meal, grams: 100, per100: { kcal: 500, protein: 30, fat: 10, carbs: 20 }, source: 'custom', at: null });
function user(motives = []) {
  const s = defaultState(new Date(2026, 8, 7));
  Object.assign(s.profile, { sex: 'male', birthDate: '1985-06-15', birthYear: 1985, heightCm: 180, activity: 'moderate' });
  s.profile.screen.answeredAt = '2026-09-07T08:00:00.000Z';
  s.goal.type = 'lose'; s.goal.startWeightKg = 100;
  s.weights.push({ date: MON, kg: 100 });
  const scores = { social: 0, fiscal: 0, self: 0, data: 0 };
  for (const m of motives) scores[m] = 1;
  s.prefs.motivation = { answeredAt: 'x', scores, primary: motives[0] || null, secondary: motives[1] || null };
  return s;
}
const logDay = (s, n) => { s.days[day(n)] = { entries: [entry('Breakfast'), entry('Dinner')], waterMl: 0 }; };

test('motives decide the order of suggestions, never whether a feature exists', () => {
  assert.deepEqual(MOTIVES.map((m) => m.key), ['social', 'fiscal', 'self', 'data']);
  const s = user(['fiscal', 'self']);
  assert.deepEqual(motiveOrder(s).picked, ['fiscal', 'self']);
  const mix = featureMix(s, evaluate(s, MON, 100));
  assert.deepEqual(mix.map((f) => f.id), ['pledge', 'values', 'partner', 'numbers', 'habits']);
  assert.deepEqual(mix.filter((f) => f.fits).map((f) => f.id), ['pledge', 'values']);
  assert.equal(mix.length, FEATURES.length, 'every feature is listed for every user');
  const none = featureMix(user([]), evaluate(user([]), MON, 100));
  assert.deepEqual(none.map((f) => f.id), ['partner', 'pledge', 'values', 'numbers', 'habits']);
  assert.ok(none.every((f) => !f.fits && f.rule));
});

test('a feature the safety verdict switches off is listed last, with the reason', () => {
  const s = user(['fiscal', 'social']);
  s.profile.screen.conditions = ['glp1'];                 // a health flag: no stakes (K3)
  const safety = evaluate(s, MON, 100);
  assert.equal(safety.allow.stakes, false);
  const mix = featureMix(s, safety);
  assert.equal(mix[mix.length - 1].id, 'pledge');
  assert.equal(mix[mix.length - 1].available, false);
  assert.match(mix[mix.length - 1].why, /health settings/);
  assert.equal(mix[0].id, 'partner');
  assert.equal(pledgeAllowed(safety).ok, false);
});

test('what the coach leads with follows the motive, and falls back to the process', () => {
  const s = user(['data']);
  const ok = evaluate(s, MON, 100);
  assert.equal(lead(s, ok), 'numbers');
  assert.equal(lead(user(['self']), ok), 'process', 'no reasons written yet');
  const self = user(['self']); self.goal.why = 'For my kids.';
  assert.equal(lead(self, ok), 'why');
  const social = user(['social']);
  assert.equal(lead(social, ok), 'process', 'not in a circle yet');
  social.social.enabled = true;
  assert.equal(lead(social, ok), 'partner');
  const ed = user(['data']); ed.profile.screen.edHistory = true;
  assert.equal(lead(ed, evaluate(ed, MON, 100)), 'process', 'never numbers in ED-safe mode');
});

test('a pledge is clamped to the rules: process target, 8 to 16 weeks, at most 3 dollars a day', () => {
  assert.equal(PLEDGE.MAX_PER_WEEK_USD, 21);
  assert.equal(maxPerWeek('USD'), 21);
  assert.equal(maxPerWeek('JPY'), 3150);
  assert.equal(maxPerWeek('XXX'), 21);
  const p = makePledge({ id: 'p1', today: day(2), kind: 'forfeit', target: 'weight', perWeek: 99, amount: 500, weeks: 52, payee: '  my   sister ' });
  assert.equal(p.target, 'loggedDays', 'weight is not a target that exists');
  assert.equal(p.perWeek, 7);
  assert.equal(p.amount, 21);
  assert.equal(p.weeks, 16);
  assert.equal(p.payee, 'my sister');
  assert.equal(p.startDate, day(7), 'starts on the next Monday');
  assert.equal(makePledge({ id: 'p2', today: MON, weeks: 2 }).weeks, 8);
  assert.equal(makePledge({ id: 'p3', today: MON }).startDate, MON);
  assert.equal(makePledge({ id: 'p4', today: MON, amount: 0 }).amount, 1);
  assert.ok(!Object.keys(PLEDGE.TARGETS).some((k) => /weight|kcal|calorie|loss/i.test(k)), 'no outcome targets');
  assert.match(PLEDGE.FADE_NOTE, /fades when the pledge ends/);
});

test('weeks are kept, missed or running, and the tally follows', () => {
  const s = user(['fiscal']);
  const p = makePledge({ id: 'p', today: MON, kind: 'reward', target: 'loggedDays', perWeek: 5, amount: 10 });
  s.money.stakes = [p];
  for (const n of [0, 1, 2, 3, 4]) logDay(s, n);            // week 1: 5 days → kept
  for (const n of [7, 8, 9]) logDay(s, n);                  // week 2: 3 days → missed
  for (const n of [14, 15]) logDay(s, n);                   // week 3: running
  assert.equal(countWeek(p, s, MON), 5);
  const weeks = weeksOf(p, s, day(16));
  assert.deepEqual(weeks.map((w) => [w.week, w.done, w.result]), [[1, 5, 'kept'], [2, 3, 'missed'], [3, 2, 'running']]);
  const t = tally(p, s, day(16));
  assert.deepEqual([t.kept, t.missed, t.earned, t.owed, t.weeksLeft, t.finished], [1, 1, 10, 0, 10, false]);
  assert.equal(t.thisWeek.week, 3);
  const f = { ...p, kind: 'forfeit' };
  assert.deepEqual([tally(f, s, day(16)).earned, tally(f, s, day(16)).owed], [0, 10]);
  // weigh-ins and habit days count the same way
  s.weights = [0, 1, 2, 3].map((n) => ({ date: day(n), kg: 100 }));
  assert.equal(countWeek({ ...p, target: 'weighIns' }, s, MON), 4);
  s.days[day(0)].habits = { logFood: true }; s.days[day(1)].habits = { weighIn: true };
  assert.equal(countWeek({ ...p, target: 'habitDays' }, s, MON), 2);
  assert.equal(countWeek({ ...p, target: 'habitDays', habitId: 'weighIn' }, s, MON), 1);
});

test('unwell or paused weeks cost nothing; a pledge ends at its term; a new health flag stops it without loss', () => {
  const s = user(['fiscal']);
  const p = makePledge({ id: 'p', today: MON, kind: 'forfeit', perWeek: 5, amount: 10, weeks: 8 });
  s.money.stakes = [p];
  s.profile.screen.unwell = true;
  assert.deepEqual(keepPledges(s, day(8), evaluate(s, day(8), 100)), []);
  s.profile.screen.unwell = false;
  assert.deepEqual(p.pausedDays, [day(8)]);
  const weeks = weeksOf(p, s, day(20));
  assert.deepEqual(weeks.map((w) => w.result), ['missed', 'paused', 'running']);
  assert.equal(tally(p, s, day(20)).owed, 10, 'only the week that was not paused counts');
  // the term ends
  const ended = keepPledges(s, day(56), evaluate(s, day(56), 100));
  assert.deepEqual(ended, [{ type: 'pledgeEnded', id: 'p' }]);
  assert.equal(p.status, 'done');
  assert.equal(p.endedAt, day(55));
  assert.equal(tally(p, s, day(60)).finished, true);
  assert.deepEqual(keepPledges(s, day(57), evaluate(s, day(57), 100)), [], 'a finished pledge is left alone');
  // a new flag stops an active pledge
  const q = makePledge({ id: 'q', today: MON, perWeek: 5, amount: 10 });
  s.money.stakes = [q];
  s.profile.screen.conditions = ['glp1'];
  assert.deepEqual(keepPledges(s, day(3), evaluate(s, day(3), 100)), [{ type: 'pledgeStopped', id: 'q' }]);
  assert.equal(q.status, 'stopped');
  assert.equal(q.stopReason, 'safety');
  assert.equal(startOfWeek(day(3), 1), MON);
  // also one that has not started yet
  const later = makePledge({ id: 'r', today: day(3), perWeek: 5, amount: 10 });
  s.money.stakes = [later];
  assert.deepEqual(keepPledges(s, day(3), evaluate(s, day(3), 100)), [{ type: 'pledgeStopped', id: 'r' }]);
});
