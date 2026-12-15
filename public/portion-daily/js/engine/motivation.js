// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — what keeps this user going, and which optional features to
// suggest first because of it.
//
// The setup asks what motivates the user: doing it with someone (social),
// having something on the line (fiscal), becoming who they want to be (self),
// or seeing the numbers move (data). The answer changes two things only: the
// ORDER in which opt-in features are offered, and which fact the coach leads
// with. It never changes a target, a pace or a safety rule, and the app does
// not claim that matching features to a "type" improves results
// (docs/portion-daily/SCIENCE.md rule K2, and "Not supported by evidence").

export const MOTIVES = [
  { key: 'social', title: 'Doing it with someone', sub: 'A partner or small team keeps me honest' },
  { key: 'fiscal', title: 'Having something on the line', sub: 'A pledge or a reward I am working toward' },
  { key: 'self', title: 'Becoming who I want to be', sub: 'It is about my values, not a number' },
  { key: 'data', title: 'Seeing the numbers move', sub: 'Trends, charts and clear feedback' },
];

/**
 * The opt-in features, each with the motive it serves and the safety switch
 * that must be on for it to be offered.
 */
export const FEATURES = [
  { id: 'partner', motive: 'social', needs: 'social', title: 'A partner or a small circle', text: 'Invite one person, or up to five. They see only that you logged, weighed in and kept your habits: never your weight or your food.', to: '/more/community', rule: 'K4' },
  { id: 'pledge', motive: 'fiscal', needs: 'stakes', title: 'A pledge', text: 'Put a small amount of your own money on showing up: logging, weighing in or a habit. Never on your weight. You keep the money in your own hands; the app keeps the tally.', to: '/more/pledge', rule: 'K3' },
  { id: 'values', motive: 'self', needs: null, title: 'Your reasons, in your words', text: 'Write down why this matters and who you are becoming. The coach brings it back when a week is hard.', to: '/more/goal', rule: 'K8' },
  { id: 'numbers', motive: 'data', needs: 'charts', title: 'Your numbers', text: 'Your weight trend, your pace against the plan, and how much energy you really use, measured from your own log.', to: '/progress', rule: 'K10' },
  { id: 'habits', motive: null, needs: null, title: 'One small habit', text: 'A single if-then plan, run for about ten weeks. Works alongside anything else, or instead of counting.', to: '/more/habits', rule: 'J8' },
];

/** The user's motives in order: the ones they picked (primary first), then the rest. */
export function motiveOrder(state) {
  const m = (state.prefs && state.prefs.motivation) || {};
  const picked = MOTIVES.map((x) => x.key).filter((k) => m.scores && m.scores[k] > 0);
  const lead = [m.primary, m.secondary].filter((k) => k && picked.includes(k));
  const first = [...new Set([...lead, ...picked])];
  return { picked: first, all: [...first, ...MOTIVES.map((x) => x.key).filter((k) => !first.includes(k))] };
}

/**
 * Features to offer, best fit first: [{ id, title, text, to, rule, fits, available, why }].
 * `fits` is true when the feature serves a motive the user picked. A feature
 * the safety verdict has switched off is listed last with the reason, never
 * hidden silently (rule K1: every decision is explained).
 */
export function featureMix(state, safety) {
  const { picked, all } = motiveOrder(state);
  const allow = (safety && safety.allow) || {};
  const rank = (f) => (f.motive ? all.indexOf(f.motive) : all.length);
  return FEATURES
    .map((f) => {
      const available = !f.needs || allow[f.needs] !== false;
      return {
        id: f.id, title: f.title, text: f.text, to: f.to, rule: f.rule, motive: f.motive,
        fits: !!f.motive && picked.includes(f.motive), available,
        why: available ? null : 'Not offered with your current health settings.',
      };
    })
    .sort((a, b) => (a.available === b.available ? rank(FEATURES.find((f) => f.id === a.id)) - rank(FEATURES.find((f) => f.id === b.id)) : a.available ? -1 : 1));
}

/**
 * What the coach leads with for this user: 'numbers' | 'why' | 'partner' | 'pledge' | 'process'.
 * Falls back to 'process' (what was done) whenever the preferred lead is not
 * available, and always in a state where numbers are not shown.
 */
export function lead(state, safety) {
  const { picked } = motiveOrder(state);
  const allow = (safety && safety.allow) || {};
  for (const k of picked) {
    if (k === 'data' && allow.charts !== false && allow.dailyNumber !== false) return 'numbers';
    if (k === 'self' && String((state.goal && state.goal.why) || '').trim()) return 'why';
    if (k === 'social' && allow.social !== false && state.social && state.social.enabled) return 'partner';
    if (k === 'fiscal' && allow.stakes !== false && state.money && (state.money.stakes || []).some((p) => p.status === 'active')) return 'pledge';
  }
  return 'process';
}
