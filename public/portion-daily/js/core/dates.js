// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — calendar-day helpers. A "day key" is the user's LOCAL
// calendar day as 'YYYY-MM-DD'. Never build one with toISOString(): that is
// UTC and files an evening meal under tomorrow for half the world.

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function pad(n) {
  return String(n).padStart(2, '0');
}

export function isDayKey(v) {
  if (typeof v !== 'string' || !DAY_RE.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/**
 * The day key for an instant. With dayStartHour = 3, a snack at 01:30 still
 * belongs to the previous day.
 */
export function dayKey(date = new Date(), dayStartHour = 0) {
  const d = new Date(date.getTime());
  if (dayStartHour && d.getHours() < dayStartHour) d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local noon of a day key: safe from daylight-saving shifts. */
export function parseDay(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function addDays(key, n) {
  const d = parseDay(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}

/** Whole days from a to b (b later = positive). */
export function diffDays(a, b) {
  return Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 86400000);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayOf(key) {
  return parseDay(key).getDay();
}

/** The first day of the week containing `key`. weekStart: 0 = Sunday, 1 = Monday. */
export function startOfWeek(key, weekStart = 1) {
  const back = (weekdayOf(key) - weekStart + 7) % 7;
  return addDays(key, -back);
}

/** Every day key from `from` to `to`, inclusive. Empty when from > to. */
export function rangeDays(from, to) {
  const out = [];
  const n = diffDays(from, to);
  for (let i = 0; i <= n; i++) out.push(addDays(from, i));
  return out;
}

/** The last `n` day keys ending at `end` (inclusive), oldest first. */
export function lastDays(end, n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(addDays(end, -i));
  return out;
}

/** 'HH:MM' of an instant, local time. */
export function hhmm(date = new Date()) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Minutes after midnight for 'HH:MM'; null when unreadable. */
export function minutesOf(time) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(time || ''));
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Age in whole years on `onDay`, from a birth year only (so it may be one too high until the birthday). */
export function ageFromBirthYear(birthYear, onDay) {
  if (!Number.isFinite(birthYear)) return null;
  return parseDay(onDay).getFullYear() - birthYear;
}

/**
 * Age in whole years on `onDay` from a profile: exact when there is a date of
 * birth; from the birth year otherwise (null when neither is known).
 */
export function ageOn(profile, onDay) {
  if (profile && isDayKey(profile.birthDate)) {
    const b = parseDay(profile.birthDate);
    const t = parseDay(onDay);
    let age = t.getFullYear() - b.getFullYear();
    if (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) age -= 1;
    return age;
  }
  return profile ? ageFromBirthYear(profile.birthYear, onDay) : null;
}
