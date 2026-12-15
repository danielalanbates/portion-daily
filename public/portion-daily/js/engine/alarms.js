// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved. https://batesai.org
// Portion Daily — meal alarms (Dec 13 2026, Daniel's ask: "an option to set an
// alarm or not under the meals section"). Pure functions only; the timer and
// the notification live in ui/alarms.js.
//
// prefs.reminders.mealAlarms is { [mealName]: true } — a meal is on only when
// its key is true. Every alarm is off by default. Renaming a meal moves its
// key (more-food.js), removing a meal drops it, and normalize() drops keys
// for meals that no longer exist.

const HHMM = /^(\d{2}):(\d{2})$/;

function minutesOf(time) {
  const m = HHMM.exec(time || '');
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  return hh < 24 && mm < 60 ? hh * 60 + mm : null;
}

/** Keep only `true` entries for meals that exist. */
export function cleanAlarms(alarms, names) {
  const out = {};
  if (!alarms || typeof alarms !== 'object' || Array.isArray(alarms)) return out;
  for (const n of names || []) if (alarms[n] === true) out[n] = true;
  return out;
}

/** The meals whose alarm is on, with their times, in meal order. */
export function alarmList(meals, alarms) {
  const on = cleanAlarms(alarms, meals.names);
  return meals.names.map((meal, i) => ({ meal, time: meals.times[i] || '12:00' })).filter((x) => on[x.meal] && minutesOf(x.time) !== null);
}

/**
 * The next alarm after `now` (a Date): { meal, at: Date } or null.
 * A meal already logged today rings tomorrow instead (loggedToday: Set of meal names).
 */
export function nextMealAlarm({ meals, alarms, now, loggedToday = new Set() }) {
  let best = null;
  for (const { meal, time } of alarmList(meals, alarms)) {
    const mins = minutesOf(time);
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), Math.floor(mins / 60), mins % 60, 0, 0);
    if (at.getTime() <= now.getTime() || loggedToday.has(meal)) at.setDate(at.getDate() + 1);
    if (!best || at < best.at) best = { meal, at };
  }
  return best;
}

const pad = (n) => String(n).padStart(2, '0');
const icsText = (s) => String(s).replace(/[\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, ' ');

/**
 * A calendar file with one daily repeating event per meal alarm, each with a
 * reminder at the meal's time. Phones ring these even when Portion Daily is
 * closed. Times are "floating" (the phone's own time zone).
 */
export function alarmsIcs(meals, alarms, today = new Date()) {
  const list = alarmList(meals, alarms);
  if (!list.length) return null;
  const date = `${today.getFullYear()}${pad(today.getMonth() + 1)}${pad(today.getDate())}`;
  const stamp = today.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BatesAI//Portion Daily//EN', 'CALSCALE:GREGORIAN'];
  for (const { meal, time } of list) {
    const mins = minutesOf(time);
    const slug = meal.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    lines.push('BEGIN:VEVENT',
      `UID:portion-daily-${slug}@batesai.org`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${date}T${pad(Math.floor(mins / 60))}${pad(mins % 60)}00`,
      'DURATION:PT15M',
      'RRULE:FREQ=DAILY',
      `SUMMARY:${icsText(`${meal} (Portion Daily)`)}`,
      `DESCRIPTION:${icsText(`Time for ${meal.toLowerCase()}. Log it at https://batesai.org/portion-daily`)}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(`Time for ${meal.toLowerCase()}`)}`, 'TRIGGER:PT0M', 'END:VALARM',
      'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
