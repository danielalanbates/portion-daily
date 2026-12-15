// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Meal alarms (engine/alarms.js): off by default, next alarm, logged meals stay quiet, calendar file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanAlarms, alarmList, nextMealAlarm, alarmsIcs } from '../../public/portion-daily/js/engine/alarms.js';
import { defaultState, normalize } from '../../public/portion-daily/js/core/schema.js';

const meals = { names: ['Breakfast', 'Lunch', 'Snack', 'Dinner'], times: ['07:00', '12:00', '15:30', '18:00'] };

test('every meal alarm is off by default', () => {
  const s = defaultState(new Date('2026-12-13T10:00:00Z'));
  assert.deepEqual(s.prefs.reminders.mealAlarms, {});
  assert.equal(nextMealAlarm({ meals: s.prefs.meals, alarms: s.prefs.reminders.mealAlarms, now: new Date() }), null);
});

test('normalize keeps only true entries for meals that exist', () => {
  assert.deepEqual(cleanAlarms({ Lunch: true, Dinner: 'yes', Brunch: true }, meals.names), { Lunch: true });
  assert.deepEqual(cleanAlarms(null, meals.names), {});
  const s = defaultState(new Date('2026-12-13T10:00:00Z'));
  s.prefs.reminders.mealAlarms = { Lunch: true, Gone: true };
  const n = normalize(JSON.parse(JSON.stringify(s)), new Date('2026-12-13T10:00:00Z'));
  assert.deepEqual(n.prefs.reminders.mealAlarms, { Lunch: true });
});

test('next alarm: later today, else tomorrow; a logged meal waits a day', () => {
  const alarms = { Breakfast: true, Dinner: true };
  const now = new Date(2026, 11, 13, 9, 0);
  const a = nextMealAlarm({ meals, alarms, now });
  assert.equal(a.meal, 'Dinner');
  assert.equal(a.at.getHours(), 18);
  assert.equal(a.at.getDate(), 13);
  const b = nextMealAlarm({ meals, alarms, now, loggedToday: new Set(['Dinner']) });
  assert.equal(b.meal, 'Breakfast');
  assert.equal(b.at.getDate(), 14);
  const late = nextMealAlarm({ meals, alarms, now: new Date(2026, 11, 13, 20, 0) });
  assert.equal(late.meal, 'Breakfast');
  assert.equal(late.at.getDate(), 14);
});

test('calendar file has one daily event with a reminder per meal alarm', () => {
  assert.equal(alarmsIcs(meals, {}, new Date(2026, 11, 13)), null);
  assert.deepEqual(alarmList(meals, { Snack: true }), [{ meal: 'Snack', time: '15:30' }]);
  const ics = alarmsIcs(meals, { Lunch: true, Snack: true }, new Date(2026, 11, 13));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.match(ics, /DTSTART:20261213T120000\r\n/);
  assert.match(ics, /DTSTART:20261213T153000\r\n/);
  assert.match(ics, /RRULE:FREQ=DAILY/);
  assert.match(ics, /TRIGGER:PT0M/);
});
