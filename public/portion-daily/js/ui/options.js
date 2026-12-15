// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — answer lists shared by setup (screens/welcome.js) and the
// More screens that edit those answers, so both always offer the same choices.

/** Optional things to track: [key in prefs.trackers, label, hint]. */
/** How the Activity card takes input (prefs.activityInput). */
export const ACTIVITY_INPUTS = [{ label: 'Steps', value: 'steps' }, { label: 'Calories', value: 'kcal' }];

export const TRACKERS = [
  ['water', 'Water', 'A simple glass counter on the Today screen'],
  ['fiber', 'Fiber', 'Shown with your targets when foods carry fiber data'],
  ['sugar', 'Sugar', ''],
  ['satFat', 'Saturated fat', ''],
  ['sodium', 'Sodium', 'Approximate: food databases are patchy on sodium'],
  ['alcohol', 'Alcohol', ''],
  ['steps', 'Activity', 'Steps or active calories from your phone or watch. Never added to your food.'],
];

/** Other body check-ins a person may choose (prefs.body; rules J19, J20). Asked in setup and in More, never required. */
export const BODY_CHECKINS = [
  ['waist', 'Waist', 'A tape measure, every few weeks'],
  ['bodyFat', 'Measured body fat', 'From a scan, calipers or a body-composition scale'],
  ['photo', 'Photo check-in (experimental)', 'Two photos you mark yourself, about once a month. They never leave this device and are not kept'],
];

/** Coach tones (prefs.coach.tone). The tone changes wording only, never decisions. */
export const TONES = [{ label: 'Warm', value: 'warm' }, { label: 'Direct', value: 'direct' }, { label: 'Firm', value: 'tough' }, { label: 'Playful', value: 'playful' }];

/** Index = Date#getDay(). prefs.coach.checkInWeekday. */
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Accent colors (prefs.ui.accent): [id, label]. */
export const ACCENTS = [['green', 'Green'], ['blue', 'Blue'], ['purple', 'Purple'], ['orange', 'Orange'], ['rose', 'Rose'], ['slate', 'Slate']];

/** Hours a new diary day can start (prefs.ui.dayStartHour). */
export const DAY_START_HOURS = [0, 1, 2, 3, 4, 5, 6];
export const dayStartLabel = (hr) => (hr === 0 ? 'Midnight' : `${hr}:00 am`);

/** Setup's three paces, mapped onto the rule's range at the end (goal.ratePctPerWeek; null = the rule's default). */
export const PACES = [{ label: 'Gentle', value: 'gentle' }, { label: 'Steady', value: 'steady' }, { label: 'Faster', value: 'faster' }];
export function paceToPct(pace, rate) {
  if (!rate || pace === 'steady' || !pace) return null;
  return pace === 'gentle' ? rate.min : rate.max;
}
export function pctToPace(pct, rate) {
  if (!rate || !Number.isFinite(pct)) return 'steady';
  if (pct <= rate.min) return 'gentle';
  if (pct >= rate.max) return 'faster';
  return 'steady';
}
