// Copyright (c) BatesAI. All rights reserved. batesai.org · help@batesai.org
// Activity input: steps or active calories (prefs.activityInput). Calories are recorded only (rule M4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, defaultDay } from '../../public/portion-daily/js/core/schema.js';
import { activeKcalAverage } from '../../public/portion-daily/js/engine/balance.js';

test('activityInput defaults to steps and keeps only steps or kcal', () => {
  assert.equal(normalize({}).prefs.activityInput, 'steps');
  assert.equal(normalize({ prefs: { activityInput: 'kcal' } }).prefs.activityInput, 'kcal');
  assert.equal(normalize({ prefs: { activityInput: 'miles' } }).prefs.activityInput, 'steps');
});

test('a day keeps a sensible active-calorie figure and drops the rest', () => {
  assert.equal(defaultDay().activeKcal, null);
  const s = normalize({ days: { '2026-12-14': { activeKcal: 612.4 }, '2026-12-13': { activeKcal: -5 }, '2026-12-12': { activeKcal: 50000 } } });
  assert.equal(s.days['2026-12-14'].activeKcal, 612);
  assert.equal(s.days['2026-12-13'].activeKcal, null);
  assert.equal(s.days['2026-12-12'].activeKcal, null);
});

test('the active-calorie average covers the seven days before today', () => {
  const days = { '2026-12-13': { activeKcal: 600 }, '2026-12-12': { activeKcal: 400 }, '2026-12-14': { activeKcal: 9000 }, '2026-12-01': { activeKcal: 100 } };
  assert.deepEqual(activeKcalAverage(days, '2026-12-14'), { avg: 500, days: 2 });
  assert.equal(activeKcalAverage({}, '2026-12-14'), null);
});
