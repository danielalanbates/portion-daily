// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — pledges: the "something on the line" component.
//
// A pledge is a promise the user makes to themselves, with their own money in
// their own hands. The app never takes, holds or moves money: it only keeps
// the tally. Rules (docs/portion-daily/SCIENCE.md K3, S15):
//   - opt-in, and only on a PROCESS behavior: days logged, weigh-ins or
//     habit days in a week. Never body weight, never eating under a number;
//   - a fixed term of 8 to 16 weeks (default 12), after which it ends;
//   - at most the equivalent of US$3 a day (US$21 a week);
//   - unavailable when the safety verdict says so (any health flag, the
//     caution group, 90 days after a pause), and paused without loss while
//     the user is unwell or a safety pause is running;
//   - the sign-up says plainly that the effect of an incentive usually fades
//     when the incentive ends.
// Two kinds: 'reward' (each week kept earns the amount for a reward the user
// names) and 'forfeit' (each week missed, the user gives the amount to a
// person or cause they name; never to the app's operator).

import { addDays, diffDays, startOfWeek } from '../core/dates.js';
import { SAFETY } from './constants.js';
import { isLoggedDay } from './insights.js';

export const PLEDGE = {
  WEEKS: [12, 8, 16],                 // K3 default, min, max
  MAX_PER_WEEK_USD: SAFETY.STAKE_MAX_USD_PER_DAY * 7,
  TARGETS: {
    loggedDays: { label: 'Days with food logged', min: 4, max: 7, default: 5 },
    weighIns: { label: 'Weigh-ins', min: 1, max: 7, default: 4 },
    habitDays: { label: 'Days my habit was done', min: 3, max: 7, default: 5 },
  },
  FADE_NOTE: 'Money on the line tends to work while it is on the line, and the effect usually fades when the pledge ends. That is why a pledge has an end date, and why it is on showing up, which is yours to control, and never on your weight.',
};

// Rough units of each currency per US dollar, only to apply the cap. Not a price feed.
const PER_USD = { USD: 1, EUR: 0.95, GBP: 0.8, CAD: 1.4, AUD: 1.55, NZD: 1.7, CHF: 0.9, JPY: 150, INR: 85, MXN: 20, BRL: 6, ZAR: 18, SEK: 11, NOK: 11, DKK: 7 };

/** The most a pledge may be per week, in the user's currency (whole units). */
export function maxPerWeek(currency = 'USD') {
  return Math.floor(PLEDGE.MAX_PER_WEEK_USD * (PER_USD[currency] || 1));
}

/** May this user start or keep a pledge? Returns { ok, why }. */
export function pledgeAllowed(safety) {
  const allow = (safety && safety.allow) || {};
  if (allow.stakes === false) return { ok: false, why: 'Pledges are not offered with your current health settings.' };
  return { ok: true, why: null };
}

/**
 * Make a pledge (not yet stored). Values are clamped to the allowed ranges.
 *   kind: 'reward' | 'forfeit'; target: 'loggedDays' | 'weighIns' | 'habitDays'
 * Starts on the Monday of the current week if that is today, else next Monday,
 * so every week of the term is a whole week.
 */
export function makePledge({ id, today, kind = 'reward', target = 'loggedDays', perWeek = null, amount = 5, currency = 'USD', weeks = PLEDGE.WEEKS[0], payee = '', habitId = null }) {
  const t = PLEDGE.TARGETS[target] ? target : 'loggedDays';
  const range = PLEDGE.TARGETS[t];
  const monday = startOfWeek(today, 1);
  const startDate = monday === today ? today : addDays(monday, 7);
  return {
    id, kind: kind === 'forfeit' ? 'forfeit' : 'reward', target: t, habitId: t === 'habitDays' ? habitId : null,
    perWeek: Math.max(range.min, Math.min(range.max, Math.round(Number.isFinite(perWeek) ? perWeek : range.default))),
    amount: Math.max(1, Math.min(maxPerWeek(currency), Math.round(Number(amount) || 1))),
    currency, weeks: Math.max(PLEDGE.WEEKS[1], Math.min(PLEDGE.WEEKS[2], Math.round(weeks) || PLEDGE.WEEKS[0])),
    payee: String(payee || '').replace(/\s+/g, ' ').trim().slice(0, 60),
    startDate, status: 'active', createdAt: today, endedAt: null, pausedDays: [],
  };
}

/** What the user did in one week (Monday `weekStart` to Sunday) toward the pledge's target. */
export function countWeek(pledge, state, weekStart) {
  let n = 0;
  for (let i = 0; i < 7; i++) {
    const day = addDays(weekStart, i);
    if (pledge.target === 'loggedDays') { if (isLoggedDay(state.days[day])) n += 1; }
    else if (pledge.target === 'weighIns') { if ((state.weights || []).some((w) => w.date === day)) n += 1; }
    else {
      const d = state.days[day];
      const habits = (d && d.habits) || {};
      if (pledge.habitId ? habits[pledge.habitId] : Object.values(habits).some(Boolean)) n += 1;
    }
  }
  return n;
}

/**
 * The pledge week by week up to today:
 *   [{ week, start, done, needed, result: 'kept' | 'missed' | 'paused' | 'running' }]
 * A week with any paused day (unwell mode, a safety pause) is 'paused': it
 * neither earns nor costs (rule S15).
 */
export function weeksOf(pledge, state, today) {
  const out = [];
  const paused = new Set(pledge.pausedDays || []);
  const last = pledge.endedAt && pledge.endedAt < today ? pledge.endedAt : today;
  for (let w = 0; w < pledge.weeks; w++) {
    const start = addDays(pledge.startDate, w * 7);
    if (start > last) break;
    const end = addDays(start, 6);
    const done = countWeek(pledge, state, start);
    const anyPaused = [0, 1, 2, 3, 4, 5, 6].some((i) => paused.has(addDays(start, i)));
    const over = end < today;
    out.push({ week: w + 1, start, done, needed: pledge.perWeek, result: anyPaused ? 'paused' : done >= pledge.perWeek ? 'kept' : over ? 'missed' : 'running' });
  }
  return out;
}

/** Totals: { kept, missed, paused, weeksLeft, earned, owed, finished }. Amounts are in the pledge's currency. */
export function tally(pledge, state, today) {
  const weeks = weeksOf(pledge, state, today);
  const kept = weeks.filter((w) => w.result === 'kept' && addDays(w.start, 6) < today).length;
  const missed = weeks.filter((w) => w.result === 'missed').length;
  const pausedCount = weeks.filter((w) => w.result === 'paused').length;
  const finished = pledge.status !== 'active' || diffDays(pledge.startDate, today) >= pledge.weeks * 7;
  return {
    kept, missed, paused: pausedCount, weeksLeft: Math.max(0, pledge.weeks - weeks.filter((w) => addDays(w.start, 6) < today).length),
    earned: pledge.kind === 'reward' ? kept * pledge.amount : 0,
    owed: pledge.kind === 'forfeit' ? missed * pledge.amount : 0,
    finished, thisWeek: weeks.find((w) => w.result === 'running') || null,
  };
}

/**
 * Daily upkeep of pledges (called by the keeper). Mutates state.money.stakes:
 * marks today as paused while the user is unwell or a safety pause runs, ends
 * a pledge whose term is over, and ends every pledge (without loss) when
 * pledges are no longer allowed. Returns [{ type: 'pledgeEnded' | 'pledgeStopped', id }].
 */
export function keepPledges(state, today, safety) {
  const events = [];
  const list = (state.money && state.money.stakes) || [];
  const sc = (state.profile && state.profile.screen) || {};
  const pausedToday = !!sc.unwell || !!(sc.paused && sc.paused.since) || (safety && safety.mode === 'edSafe');
  const allowed = pledgeAllowed(safety).ok;
  for (const p of list) {
    if (p.status !== 'active') continue;
    if (!allowed && !pausedToday) {                 // also one that has not started yet
      p.status = 'stopped'; p.endedAt = today; p.stopReason = 'safety';
      events.push({ type: 'pledgeStopped', id: p.id });
      continue;
    }
    if (today < p.startDate) continue;
    if (pausedToday) { p.pausedDays = [...new Set([...(p.pausedDays || []), today])].slice(-120); }
    if (diffDays(p.startDate, today) >= p.weeks * 7) { p.status = 'done'; p.endedAt = addDays(p.startDate, p.weeks * 7 - 1); events.push({ type: 'pledgeEnded', id: p.id }); }
  }
  return events;
}
