// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — habits. A habit is a small, specific action tied to a cue
// ("If …, then I will …"). Programs run ten weeks; a missed day never
// resets anything, because the measure is days done out of days elapsed.
// Rule ids refer to docs/portion-daily/SCIENCE.md (J8, J9, J3, J4, F12, M).
// Pure functions.

import { addDays, diffDays, lastDays } from '../core/dates.js';
import { HABIT } from './constants.js';

/**
 * The habit library. `cue` and `action` make the default if-then plan; the
 * user can reword both. `auto` names a signal the app can tick by itself
 * (so nobody has to tick "logged food" after logging food).
 */
export const HABITS = [
  { id: 'proteinEachMeal', group: 'food', title: 'Protein at each meal', cue: 'When I sit down to a meal', action: 'I will include a palm-sized portion of a protein food', why: 'Protein protects muscle while you lose fat, and many people find it filling.', rules: ['E2', 'E7'] },
  { id: 'vegHalfPlate', group: 'food', title: 'Half the plate vegetables', cue: 'When I serve lunch or dinner', action: 'I will fill half the plate with vegetables first', why: 'Vegetables add volume and fiber for very few calories.', rules: ['J4', 'F7'] },
  { id: 'fruitDaily', group: 'food', title: 'A piece of fruit a day', cue: 'After lunch', action: 'I will eat a piece of fruit', why: 'An easy step toward 25 g of fiber a day.', rules: ['F7'] },
  { id: 'waterBeforeMeals', group: 'food', title: 'Water before meals', cue: 'Before each main meal', action: 'I will drink a large glass of water', why: 'One small trial found it helped a little alongside a diet. The evidence is thin, so treat it as optional, and never as a replacement for food.', rules: ['F12'] },
  { id: 'slowMeal', group: 'food', title: 'One slow meal', cue: 'At dinner', action: 'I will put my fork down between bites and take at least 15 minutes', why: 'A way to enjoy the meal more. It has no proven effect on weight; some people simply like it.', rules: ['J10'] },
  { id: 'planTomorrow', group: 'plan', title: 'Plan tomorrow', cue: 'After dinner', action: 'I will decide what I am eating for tomorrow\'s main meals', why: 'A decision made in advance is easier to keep than one made hungry.', rules: ['J9'] },
  { id: 'logFood', group: 'track', title: 'Log what I eat', cue: 'Right after each meal', action: 'I will log it before I leave the table', why: 'Regular logging is one of the habits most consistently linked with better results.', rules: ['J1'], auto: 'logged' },
  { id: 'weighIn', group: 'track', title: 'Morning weigh-in', cue: 'After I use the bathroom in the morning', action: 'I will step on the scale and log it', why: 'Frequent weigh-ins make the trend trustworthy and catch drift early.', rules: ['B2', 'B3'], auto: 'weighed', needs: 'weighInPrompts' },
  { id: 'walkAfterMeal', group: 'move', title: 'A walk after a meal', cue: 'After lunch or dinner', action: 'I will walk for 10 minutes', why: 'A simple way to build toward 7,000 steps a day.', rules: ['M1'] },
  { id: 'strengthTwice', group: 'move', title: 'Strength training twice a week', cue: 'On my two chosen days, after work', action: 'I will do my strength session', why: 'Strength training is what tells your body to keep its muscle.', rules: ['M3', 'C4'], weekly: 2 },
  { id: 'sleepWindDown', group: 'rest', title: 'Screens off before bed', cue: '30 minutes before bed', action: 'I will put my phone to charge outside the bedroom', why: 'A set end to the day. It is not a weight-loss method; some people find the next day goes better for it.', rules: ['J9'] },
  { id: 'pauseBeforeSeconds', group: 'food', title: 'Pause before seconds', cue: 'When I want a second helping', action: 'I will wait 10 minutes and then decide', why: 'A pause turns an automatic habit into a choice.', rules: ['K8'] },
];

const BY_ID = new Map(HABITS.map((x) => [x.id, x]));

export function habitById(id) {
  return BY_ID.get(id) || null;
}

/** Habits this user may be offered (weigh-in habits disappear in ED-safe mode). */
export function availableHabits(safety) {
  const allow = (safety && safety.allow) || {};
  return HABITS.filter((x) => !x.needs || allow[x.needs] !== false);
}

/** How many habits may run at once: one or two. @science J8 */
export const MAX_ACTIVE = HABIT.MAX_ACTIVE;

/**
 * An active habit as stored in state.habits.active:
 *   { id, startDate, cue, action }   (cue/action may be the user's own wording)
 */
export function startHabit(id, startDate, { cue = null, action = null } = {}) {
  const base = BY_ID.get(id);
  return { id, startDate, cue: (cue || (base && base.cue) || '').trim(), action: (action || (base && base.action) || '').trim() };
}

/**
 * The plan as one sentence: "[Cue], I will [action]." — the cue first, then
 * the action, which is what makes it an if-then plan. A habit with no cue is
 * not a plan yet (returns null, and the UI asks for one).
 * @science J9
 */
export function ifThen(habit) {
  if (!habit.cue || !habit.action) return null;
  const cue = habit.cue.trim().replace(/[.,;\s]+$/, '');
  const action = habit.action.trim().replace(/^(then\s+)?(i will|i'll)\s+/i, '').replace(/[.\s]+$/, '');
  if (!cue || !action) return null;
  const lowerFirst = (t) => (/^I\b/.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1));
  return `${cue.charAt(0).toUpperCase()}${cue.slice(1)}, I will ${lowerFirst(action)}.`;
}

/** Was the habit done on a day? Ticked by hand, or by its automatic signal. */
export function doneOn(habit, day, signals = {}) {
  if (day && day.habits && day.habits[habit.id]) return true;
  const base = BY_ID.get(habit.id);
  return !!(base && base.auto && signals[base.auto]);
}

/**
 * Progress of one active habit up to `today`.
 *   days:    state.days
 *   signals: (date) => ({ logged, weighed }) for automatic habits
 * Returns { dayNumber, totalDays, daysDone, daysElapsed, share, last7, complete, weeksLeft }.
 * A missed day lowers the share a little; it never resets anything.
 * @science J8
 */
export function progress(habit, days, today, signals = () => ({})) {
  const totalDays = HABIT.PROGRAMME_DAYS;
  const elapsed = Math.max(0, Math.min(totalDays, diffDays(habit.startDate, today) + 1));
  let done = 0;
  for (let i = 0; i < elapsed; i++) {
    const date = addDays(habit.startDate, i);
    if (doneOn(habit, days[date], signals(date))) done += 1;
  }
  const last7 = lastDays(today, 7).filter((d) => d >= habit.startDate && doneOn(habit, days[d], signals(d))).length;
  return {
    dayNumber: elapsed, totalDays, daysDone: done, daysElapsed: elapsed,
    share: elapsed ? Math.round((done / elapsed) * 100) / 100 : 0,
    last7, complete: elapsed >= totalDays,
    weeksLeft: Math.max(0, Math.ceil((totalDays - elapsed) / 7)),
  };
}

/** Starter habits by tracking mode and goal, at most two. @science J6 J8 */
export function suggestStarters({ trackingMode, goalType, safety }) {
  const allowed = new Set(availableHabits(safety).map((x) => x.id));
  let picks;
  if (trackingMode === 'habits') picks = ['proteinEachMeal', 'vegHalfPlate'];
  else if (trackingMode === 'portions') picks = ['proteinEachMeal', 'weighIn'];
  else if (goalType === 'gain') picks = ['logFood', 'strengthTwice'];
  else picks = ['logFood', 'weighIn'];
  const out = picks.filter((id) => allowed.has(id));
  if (out.length < 2 && allowed.has('planTomorrow') && !out.includes('planTomorrow')) out.push('planTomorrow');
  return out.slice(0, MAX_ACTIVE);
}

/**
 * Hand-portion targets for a day, from gram targets. One palm of protein food
 * is about 25 g protein, one cupped hand of starch or fruit about 25 g
 * carbohydrate, one thumb of fat about 10 g fat; vegetables are counted in
 * fists. These are rough guides (±25 %), never calorie counts.
 * @science J3
 */
export function handPortionTargets(targets) {
  const n = (grams, per, lo, hi) => (Number.isFinite(grams) ? Math.min(hi, Math.max(lo, Math.round(grams / per))) : null);
  return {
    protein: n(targets && targets.proteinG, HABIT.PALM_PROTEIN_G, 3, 10) ?? 4,
    veg: HABIT.VEG_FISTS,
    carbs: n(targets && targets.carbsG, HABIT.CUPPED_HAND_CARBS_G, 2, 12) ?? 5,
    fats: n(targets && targets.fatG, HABIT.THUMB_FAT_G, 2, 12) ?? 5,
  };
}

/** The four hand portions, for labels and help text. @science J3 J4 */
export const HAND_PORTIONS = [
  { key: 'protein', label: 'Protein', unit: 'palm', plural: 'palms', hint: 'Meat, fish, eggs, tofu, Greek yogurt, beans: the size and thickness of your palm' },
  { key: 'veg', label: 'Vegetables', unit: 'fist', plural: 'fists', hint: 'Any non-starchy vegetables: the size of your fist' },
  { key: 'carbs', label: 'Carbs', unit: 'cupped hand', plural: 'cupped hands', hint: 'Rice, pasta, potatoes, bread, fruit: what fits in a cupped hand' },
  { key: 'fats', label: 'Fats', unit: 'thumb', plural: 'thumbs', hint: 'Oils, butter, nuts, nut butter, cheese: the size of your thumb' },
];
