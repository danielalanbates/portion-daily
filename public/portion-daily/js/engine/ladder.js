// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the skill ladder. Tracking levels, from lightest to fullest:
// habits (tier 0), hand portions (tier 1), calories and protein (tier 2), full
// macros (tier 3), and micronutrients (also tier 3, opt-in only). The user always chooses; this module only SUGGESTS a step,
// on the evidence in docs/portion-daily/SCIENCE.md:
//   • J6  a weight-loss goal needs at least hand portions plus weigh-ins from
//         day 15 (habits alone prevent gain but rarely produce loss);
//   • J2  step down a tier when tracking adherence is under 50 % for two
//         weeks; step up from hand portions when a confirmed plateau (H5)
//         occurs on tier 1.
// A suggestion waits 14 days after any change of level, and 14 days after the
// user says "not now". Pure functions; unit-tested under Node.

import { addDays, diffDays, lastDays } from '../core/dates.js';
import { isLoggedDay } from './insights.js';
import { REVIEW } from './constants.js';

export const LEVELS = [
  { mode: 'habits', tier: 0, level: 0, title: 'Habits only' },
  { mode: 'portions', tier: 1, level: 1, title: 'Hand portions' },
  { mode: 'calories', tier: 2, level: 2, title: 'Calories and protein' },
  { mode: 'macros', tier: 3, level: 3, title: 'Full macros' },
  { mode: 'micros', tier: 3, level: 4, title: 'Micronutrients' },
];
export const LADDER = { WINDOW_DAYS: 14, DOWN_BELOW: 0.5, PLATEAU_TRACKED: 0.8, WAIT_DAYS: 14, SNOOZE_DAYS: 14, LOSS_STEP_UP_DAY: 15 };

/** Tier of a tracking mode. Micronutrients (and the legacy 'advanced') share the full-macros tier, so the ladder never pushes anyone to it. */
export function tierOf(mode) {
  if (mode === 'advanced') return 3;
  const l = LEVELS.find((x) => x.mode === mode);
  return l ? l.tier : 2;
}
export function levelFor(mode) { return LEVELS.find((x) => x.mode === mode) || LEVELS[2]; }

/** Did the user track this day at this level? Hand portions count when two or more are recorded. @science J1 J2 */
export function trackedDay(day, mode) {
  if (!day) return false;
  if (isLoggedDay(day)) return true;
  if (mode === 'portions' && day.portions) {
    const n = Object.values(day.portions).reduce((a, v) => a + (Number(v) || 0), 0);
    return n >= 2;
  }
  return false;
}

/** Share of the last `n` days (ending yesterday, so today never counts against the user) that were tracked. */
export function trackedShare(days, today, mode, n = LADDER.WINDOW_DAYS) {
  const keys = lastDays(addDays(today, -1), n);
  return keys.filter((k) => trackedDay(days[k], mode)).length / n;
}

/** First day of the plan (as engine/derive.js reads it); null before setup is finished. */
function startedOn(state) {
  const m = state.meta || {};
  if (state.goal && state.goal.startDate) return state.goal.startDate;
  return m.onboardedAt ? String(m.onboardedAt).slice(0, 10) : null;
}

/**
 * The step the engine would suggest today, or null.
 * Returns { direction: 'up' | 'down', from, to, key, rules, facts }.
 * @science J2 J6 H5
 */
export function ladderSuggestion(state, d, today) {
  if (!state || !state.prefs || !d || !d.safety) return null;
  if (['unscreened', 'minor', 'unavailable', 'edSafe', 'paused', 'unwell'].includes(d.safety.mode)) return null;
  const mode = state.prefs.trackingMode;
  const tier = tierOf(mode);
  const lad = state.prefs.ladder || {};
  if (lad.snoozedUntil && lad.snoozedUntil > today) return null;
  const start = startedOn(state);
  if (!start) return null;
  const sinceStart = diffDays(start, today);
  const sinceChange = lad.changedAt ? diffDays(lad.changedAt, today) : sinceStart;
  if (sinceChange < LADDER.WAIT_DAYS) return null;
  const lose = state.goal && state.goal.type === 'lose';
  const numbersAllowed = d.safety.allow.manualTargets !== false;

  // J6: habits alone rarely produce loss; from day 15 a loss goal needs hand portions and weigh-ins.
  if (lose && tier === 0 && sinceStart >= LADDER.LOSS_STEP_UP_DAY - 1) {
    return { direction: 'up', from: mode, to: 'portions', key: 'lossNeedsTracking', rules: ['J6', 'J2'], facts: { day: sinceStart + 1 } };
  }

  const share = trackedShare(state.days || {}, today, mode);

  // J2: under 50 % tracked for two weeks → one tier lighter. A loss goal keeps at least hand portions (J6).
  if (tier >= 1 && share < LADDER.DOWN_BELOW) {
    const to = tier >= 3 ? 'calories' : tier === 2 ? 'portions' : (lose ? null : 'habits');
    if (to) return { direction: 'down', from: mode, to, key: 'tooMuch', rules: ['J2', 'J1'], facts: { trackedPct: Math.round(share * 100), days: LADDER.WINDOW_DAYS } };
  }

  // J2 with H5: a confirmed plateau on hand portions, with solid tracking → calories and protein.
  if (tier === 1 && lose && numbersAllowed && d.rate && Number.isFinite(d.rate.change21Pct)
    && Math.abs(d.rate.change21Pct) < REVIEW.PLATEAU_PCT && share >= LADDER.PLATEAU_TRACKED) {
    return { direction: 'up', from: mode, to: 'calories', key: 'plateau', rules: ['J2', 'H5'], facts: { trackedPct: Math.round(share * 100) } };
  }
  return null;
}

/** Plain words for a suggestion. Process, never worth (K, J10). */
export function ladderText(s) {
  const to = levelFor(s.to).title.toLowerCase();
  if (s.key === 'lossNeedsTracking') return `Habits are good at stopping weight gain, but on their own they rarely bring weight down. For your goal, the lightest setup that works is hand portions with regular weigh-ins. Switch to ${to}?`;
  if (s.key === 'tooMuch') return `You tracked ${s.facts.trackedPct}% of the last ${s.facts.days} days. That is useful information, not a failing: this level may be more than fits your life right now. A lighter level you keep up beats a full one you drop. Switch to ${to}?`;
  if (s.key === 'plateau') return `Your trend has been flat for three weeks while you tracked portions well. Hand portions are rough by design; counting calories and protein for a while shows where the energy is. Switch to ${to}?`;
  return `Switch to ${to}?`;
}

/** Apply a change of level (the user's choice, from a suggestion or from settings). */
export function setLevel(state, today, mode) {
  const l = levelFor(mode);
  state.prefs.trackingMode = l.mode;
  state.prefs.skillLevel = l.level;
  state.prefs.ladder = { changedAt: today, snoozedUntil: null };
}

/** Take a suggestion. J6 pairs hand portions with weigh-ins, so weighing that was off becomes weekly. */
export function acceptLadder(state, today, suggestion) {
  setLevel(state, today, suggestion.to);
  if (suggestion.key === 'lossNeedsTracking' && state.prefs.weighing && state.prefs.weighing.frequency === 'off') state.prefs.weighing.frequency = 'weekly';
}

/** "Not now": ask again in 14 days at the earliest. */
export function snoozeLadder(state, today) {
  state.prefs.ladder = { ...(state.prefs.ladder || {}), snoozedUntil: addDays(today, LADDER.SNOOZE_DAYS) };
}
