// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the coach's brain. Deterministic: given what the user
// meant (an intent from coach/nlu.js), what they mentioned (coach/entities.js)
// and the state of their plan (engine/derive.js), it returns FACTS:
//
//   { parts: [{ key, data, rules }], actions: [...], chips: [...], topic }
//
// Facts are numbers and decisions taken from the rules engine, never
// sentences: coach/templates.js words them, and an optional hosted model may
// only re-word that text (SCIENCE.md N1, N12). Nothing here does nutrition
// arithmetic of its own, changes a target, or clears a safety flag.
//
// Actions are things the user can confirm with a tap; the brain never
// performs them.

import { addDays, diffDays, lastDays } from '../core/dates.js';

const SETTLE_DAYS = 14; // B6, H1: the first two weeks after a change of phase are mostly water
const minutesOf = (date) => date.getHours() * 60 + date.getMinutes();
import { round } from '../engine/units.js';
import { PHASE, TREND } from '../engine/constants.js';
import { PHASE_LABELS, phaseLabel, progressOf, timeline, weeksSinceBreak, deficitWeeks } from '../engine/phases.js';
import { consistency, weekendDrift, adherence, mealForTime } from '../engine/insights.js';
import { classifyReading, trendOn, changeSince } from '../engine/trend.js';
import { forecast } from '../engine/energy.js';
import { inputsPlausible, minGoalKg, EXERCISE_SAFETY_TEXT } from '../engine/safety.js';
import { HABITS, habitById, progress as habitProgress, suggestStarters, ifThen } from '../engine/habits.js';
import { checkFood, describeReasons, activeMealRules } from '../engine/rules.js';
import { amountOf } from '../engine/nutrition.js';
import { buildReview, holidayStatus } from '../engine/keeper.js';
import { shapeOff, weekRows } from '../engine/week.js';
import { floorFor } from '../engine/safety.js';
import { sumDay, byMeal } from '../engine/nutrition.js';
import { isLoggedDay } from '../engine/insights.js';
import { gramsForItem } from './entities.js';
import { lead } from '../engine/motivation.js';
import { tally } from '../engine/money.js';
import { bodySummary } from '../engine/body.js';

const fact = (key, data = {}, rules = []) => ({ key, data, rules });
const nav = (to, label) => ({ type: 'nav', to, label });

const DEFICIT_KINDS = ['loss', 'miniCut', 'recomp'];

/** Are calorie and weight numbers shown to this user at all? */
/** The cloud voice is really in use: switched on, and allowed by the safety gate (same test as chat.js availability). */
function cloudOn(env) {
  const sf = env.d && env.d.safety;
  return !!env.state.prefs.coach.cloudAI && (!sf || (sf.allow.cloudAI !== false && sf.mode !== 'unscreened'));
}

function numbersOn(env) {
  const { d } = env;
  return d.safety.allow.targets !== false && d.safety.allow.dailyNumber !== false && d.plan.mode !== 'none' && Number.isFinite(d.targets.kcal);
}
function numbersOff(env) {
  return fact('numbersOff', { mode: env.d.safety.mode, reasons: env.d.safety.reasons.map((r) => r.message).slice(0, 2) }, env.d.safety.reasons.map((r) => r.rule).slice(0, 3));
}
/** Is the user in a state where no deficit runs (so the coach says nothing about losing weight, N7)? */
function noDeficit(env) {
  return env.d.safety.allow.deficit === false;
}
function noDeficitFact(env) {
  // Where no numbers are shown at all, that is the whole answer (N7).
  if (['edSafe', 'minor', 'unscreened'].includes(env.d.safety.mode) || env.d.safety.allow.targets === false) return numbersOff(env);
  return fact('noDeficit', { reasons: env.d.safety.reasons.map((r) => r.message).slice(0, 2) }, env.d.safety.reasons.map((r) => r.rule).slice(0, 3));
}

function partOfDay(now) {
  const h = now.getHours();
  return h < 5 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening';
}

function mealsLeft(env) {
  const { state, d, now } = env;
  const names = state.prefs.meals.names;
  const eaten = new Set(((d.day && d.day.entries) || []).map((e) => e.meal));
  const next = mealForTime(names, state.prefs.meals.times, minutesOf(now));
  const from = Math.max(0, names.indexOf(next));
  const left = names.filter((n, i) => i >= from && !eaten.has(n));
  return { names, eaten: names.filter((n) => eaten.has(n)), left, next: left[0] || null };
}

/**
 * The single most useful thing to do next, as a fact.
 * Order: safety notices, the weekly review, a standing offer, today's weigh-in,
 * the first log of the day, protein, the next meal, a finished day.
 */
export function nextAction(env) {
  const { state, d, today } = env;
  const plan = state.plan;
  const notice = (plan.notices || []).filter((n) => !n.seen && n.kind === 'safety').slice(-1)[0];
  if (notice) return { part: fact('nextSafetyNotice', {}, [notice.rule || 'S10']), actions: [nav('/more/health', 'Open Health check')] };
  if (plan.pendingReview) return { part: fact('nextReview', { week: plan.pendingReview.week }, ['H1', 'K10']), actions: [{ type: 'review', label: 'Open my review' }] };
  if (plan.offer && plan.offer.kind) return { part: fact(plan.offer.kind === 'dietBreak' ? 'nextBreakOffer' : 'nextLossOffer', {}, [plan.offer.rule]), actions: [nav('/today', 'Show me')] };
  const weighedToday = state.weights.some((w) => w.date === today);
  const freq = (state.prefs.weighing && state.prefs.weighing.frequency) || 'daily';
  if (!weighedToday && d.safety.allow.weighInPrompts !== false && freq === 'daily' && env.now.getHours() < 12 && state.prefs.trackingMode !== 'habits') {
    return { part: fact('nextWeighIn', {}, ['B2', 'B3']), actions: [nav('/progress', 'Weigh in')] };
  }
  const meals = mealsLeft(env);
  if (!d.entryCount) return { part: fact('nextFirstLog', { meal: meals.next }, ['J1']), actions: [nav('/add', 'Log food')] };
  if (numbersOn(env) && Number.isFinite(d.targets.proteinG) && meals.left.length) {
    const share = d.totals.protein / d.targets.proteinG;
    const through = 1 - meals.left.length / Math.max(1, meals.names.length);
    if (share + 0.2 < through) return { part: fact('nextProtein', { leftG: Math.max(0, Math.round(d.left.protein)), meals: meals.left.length, meal: meals.next }, ['E7']), actions: [] };
  }
  if (meals.left.length) return { part: fact('nextMeal', { meal: meals.next }, ['J9']), actions: [] };
  return { part: fact('nextDayDone', { logged: d.entryCount }, ['J1']), actions: [] };
}

// ---------------------------------------------------------------- handlers

function status(env) {
  const { state, d, today } = env;
  const phase = state.plan.phase;
  const meals = mealsLeft(env);
  const showPhase = !!phase && d.safety.allow.targets !== false && d.plan.mode !== 'none';
  const data = {
    numbers: numbersOn(env),
    phase: showPhase ? phaseLabel(phase) : null,
    week: phase ? progressOf(phase, today).week : null,
    plannedWeeks: phase && Number.isFinite(phase.plannedWeeks) ? phase.plannedWeeks : null,
    entries: d.entryCount, mealsLogged: meals.eaten.length, mealsTotal: meals.names.length,
    kcal: Math.round(d.totals.kcal), targetKcal: d.dayTargets.kcal, leftKcal: Number.isFinite(d.left.kcal) ? Math.round(d.left.kcal) : null,
    protein: Math.round(d.totals.protein), targetProtein: d.targets.proteinG,
    mode: state.prefs.trackingMode,
  };
  const next = nextAction(env);
  return { parts: [fact('status', data, ['J1', 'J10']), next.part], actions: next.actions, chips: ['What should I eat?', 'How is my progress?'] };
}

function left(env) {
  const { d } = env;
  if (!numbersOn(env)) return { parts: [numbersOff(env)], actions: [], chips: ['Give me a habit'] };
  const meals = mealsLeft(env);
  const over = d.left.kcal < 0;
  const data = {
    leftKcal: Math.round(Math.abs(d.left.kcal)), over, targetKcal: d.dayTargets.kcal, eatenKcal: Math.round(d.totals.kcal),
    // within the band J10 calls "on target"
    inBand: Math.abs(d.left.kcal) <= d.dayTargets.kcal * 0.1 && d.entryCount > 0,
    proteinLeftG: Math.max(0, Math.round(d.left.protein)), proteinTargetG: d.targets.proteinG, proteinG: Math.round(d.totals.protein),
    proteinMet: d.totals.protein >= d.targets.proteinG * 0.9,
    mealsLeft: meals.left.length, nextMeal: meals.next, nothingLogged: !d.entryCount,
  };
  const parts = [fact(over ? 'leftOver' : 'left', data, over ? ['K7', 'J10'] : ['J10', 'E7'])];
  return { parts, actions: over ? [] : [{ type: 'plan', label: 'Plan the rest of my day' }], chips: over ? ['What do I do now?'] : ['What should I eat?'] };
}

function eatNext(env, ent) {
  const { d, state } = env;
  const meals = mealsLeft(env);
  const meal = ent.meal || meals.next || state.prefs.meals.names.slice(-1)[0];
  const planned = env.plan && env.plan.meals ? env.plan.meals.find((m) => m.meal === meal && !m.logged && m.items && m.items.length) : null;
  if (planned) {
    return {
      parts: [fact('eatPlanned', { meal, items: planned.items.map((i) => ({ name: i.food.name, amount: i.amount.text })), kcal: planned.totals.kcal, protein: planned.totals.protein, numbers: numbersOn(env) }, ['E7', 'J9'])],
      actions: [nav('/today', 'See it on Today'), { type: 'plan', label: 'Different meals', reroll: true }], chips: ['Log it when you have eaten'],
    };
  }
  if (!numbersOn(env)) {
    return { parts: [fact('eatPlate', { meal }, ['J4', 'E7'])], actions: [nav('/add', 'Log food')], chips: ['Give me a habit'] };
  }
  const perMeal = d.plan.perMeal && Number.isFinite(d.plan.perMeal.doseG) ? d.plan.perMeal.doseG : null;
  const ideas = (env.ownFoods ? env.ownFoods() : []).slice(0, 4).map((f) => f.name);
  const data = { meal, leftKcal: Math.max(0, Math.round(d.left.kcal)), proteinLeftG: Math.max(0, Math.round(d.left.protein)), mealsLeft: Math.max(1, meals.left.length), perMealProteinG: perMeal, ideas, over: d.left.kcal < 0 };
  // "I am bored of chicken and rice": variety is the ask, so the usual foods are not offered back.
  if (/\b(bored|boring|sick of|tired of|fed up|same (thing|food|meals?)|something (new|different|else)|new ideas?|variety|change it up|mix it up)\b/.test(String(env.text || '').toLowerCase())) {
    return { parts: [fact('variety', { meal, perMealProteinG: perMeal, canPlan: !!env.planAvailable }, ['F6', 'E7', 'J10'])], actions: (env.planAvailable ? [{ type: 'plan', label: 'Different meals', reroll: true }] : []).concat([nav('/add', 'Browse foods')]), chips: ['Which foods are high in protein?'] };
  }
  return { parts: [fact('eatIdeas', data, ['E7', 'F6', 'J4'])], actions: [{ type: 'plan', label: 'Plan my day' }, nav('/add', 'Search foods')], chips: [] };
}

function planDay(env) {
  if (!env.planAvailable) return { parts: [fact('planUnavailable', { mode: env.state.prefs.trackingMode, numbers: numbersOn(env) }, ['J2'])], actions: [nav('/more/tracking', 'How you track')], chips: ['What should I eat?'] };
  return { parts: [fact('planOffer', { has: !!env.plan }, ['J9', 'E7'])], actions: [{ type: 'plan', label: env.plan ? 'Re-plan my day' : 'Plan my day', reroll: !!env.plan }, nav('/today', 'Open Today')], chips: [] };
}

function logFood(env, ent) {
  const { state, d } = env;
  const meals = mealsLeft(env);
  const meal = ent.meal || mealForTime(state.prefs.meals.names, state.prefs.meals.times, minutesOf(env.now)) || meals.names[0];
  const day = ent.day === 'yesterday' ? addDays(env.today, -1) : env.today;
  if (Number.isFinite(ent.quickKcal)) {
    return { parts: [fact('logQuickConfirm', { kcal: ent.quickKcal, meal, numbers: numbersOn(env) }, ['J5'])], actions: [{ type: 'quick', label: 'Log it', kcal: ent.quickKcal, meal, day }, { type: 'cancel', label: 'Cancel' }], chips: [], pending: true };
  }
  const items = ent.items || [];
  if (!items.length) return { parts: [fact('logWhat', {}, ['J1'])], actions: [nav('/add', 'Search foods')], chips: [] };
  const found = [];
  const missing = [];
  const blocked = [];
  for (const item of items) {
    const food = env.findFood ? env.findFood(item.name) : null;
    if (!food) { missing.push(item.name); continue; }
    const verdict = checkFood(food, state.prefs.rules, meal, activeMealRules(state.prefs.mealRules, day));
    if (verdict.banned) { blocked.push({ name: food.name, why: describeReasons(verdict.reasons) }); continue; }
    const g = gramsForItem(item, food);
    const n = amountOf(food.per100, g.grams);
    found.push({ food, grams: g.grams, label: g.label, guessed: g.guessed, said: item.name, kcal: Math.round(n.kcal), protein: Math.round(n.protein) });
  }
  if (!found.length) {
    return { parts: [fact(blocked.length ? 'logBlocked' : 'logNotFound', { missing, blocked }, blocked.length ? ['S22'] : ['N12'])], actions: [nav(`/add?q=${encodeURIComponent(missing[0] || items[0].name)}`, 'Search for it'), { type: 'createFood', label: 'Add it as my own food', name: missing[0] || items[0].name }], chips: [] };
  }
  const data = {
    meal, yesterday: ent.day === 'yesterday', numbers: numbersOn(env) || d.safety.mode !== 'edSafe',
    items: found.map((f) => ({ name: f.food.name, amount: f.label, kcal: f.kcal, protein: f.protein, guessed: f.guessed })),
    totalKcal: found.reduce((s, f) => s + f.kcal, 0), totalProtein: found.reduce((s, f) => s + f.protein, 0),
    missing, blocked, anyGuessed: found.some((f) => f.guessed),
  };
  if (d.safety.mode === 'edSafe') data.numbers = false;
  return {
    parts: [fact('logConfirm', data, ['J5', 'N12'])],
    actions: [{ type: 'log', label: found.length > 1 ? `Log all ${found.length}` : 'Log it', meal, day, items: found.map((f) => ({ food: f.food, grams: f.grams })) }, { type: 'cancel', label: 'Cancel' }, ...(missing.length ? [nav(`/add?q=${encodeURIComponent(missing[0])}`, `Find "${missing[0]}"`)] : [])],
    chips: [], pending: true,
  };
}

function logWeight(env, ent) {
  const { state, d } = env;
  if (d.safety.allow.weighIn === false) return { parts: [fact('weighOff', {}, ['S9', 'D3'])], actions: [nav('/more/health', 'Health check')], chips: [] };
  if (!Number.isFinite(ent.weightKg)) return { parts: [fact('weightWhat', {}, ['B2'])], actions: [nav('/progress', 'Weigh in')], chips: [] };
  if (!inputsPlausible(state.profile.heightCm || 170, ent.weightKg)) return { parts: [fact('weightImplausible', { kg: ent.weightKg }, ['S1'])], actions: [nav('/progress', 'Enter it by hand')], chips: [] };
  const trendKg = d.latestWeight ? d.latestWeight.trend : null;
  const reading = classifyReading(ent.weightKg, trendKg);
  const day = ent.day === 'yesterday' ? addDays(env.today, -1) : env.today;
  const trendOnly = (state.prefs.weighing && state.prefs.weighing.display) === 'trendOnly' || d.safety.caution;
  return {
    parts: [fact('weightConfirm', { kg: ent.weightKg, trendKg, deltaKg: reading.deltaKg, expected: reading.expected, hasTrend: trendKg !== null, trendOnly: !!trendOnly, yesterday: ent.day === 'yesterday' }, ['B1', 'B4'])],
    actions: [{ type: 'weight', label: 'Save it', kg: ent.weightKg, day }, { type: 'cancel', label: 'Cancel' }], chips: [], pending: true,
  };
}

function logWater(env, ent) {
  if (!Number.isFinite(ent.waterMl) || ent.waterMl <= 0 || ent.waterMl > 5000) return { parts: [fact('waterWhat', {}, ['F12'])], actions: [nav('/today', 'Open Today')], chips: [] };
  return { parts: [fact('waterConfirm', { ml: ent.waterMl }, ['F12'])], actions: [{ type: 'water', label: 'Add it', ml: ent.waterMl }, { type: 'cancel', label: 'Cancel' }], chips: [], pending: true };
}

function progress(env) {
  const { state, d, today } = env;
  if (d.safety.allow.charts === false || d.safety.mode === 'edSafe') {
    const c = consistency(state.days, today);
    return { parts: [fact('progressProcess', { weeks: c.weeks, logged: c.last28.logged, of: c.last28.of }, ['K6', 'J1'])], actions: [nav('/progress', 'Open Progress')], chips: ['Give me a habit'] };
  }
  if (!d.rate.ok || !d.latestWeight) {
    return { parts: [fact('progressNoTrend', { weighIns: state.weights.length, needed: TREND.MIN_WEIGHINS_PER_WEEK }, ['B1', 'B3'])], actions: [nav('/progress', 'Weigh in')], chips: ['How often should I weigh?'] };
  }
  const startKg = state.goal.startWeightKg || (d.series[0] && d.series[0].trend);
  const since = changeSince(d.series, state.goal.startDate || d.series[0].date, today);
  const phase = state.plan.phase;
  const kind = d.phaseKind;
  const planned = d.plan.rate ? d.plan.rate.pct : 0;
  const pct = d.rate.pctPerWeek;
  let band = 'steady';
  if (DEFICIT_KINDS.includes(kind) && !noDeficit(env)) {
    const loss = -pct;
    band = phase && progressOf(phase, today).day <= SETTLE_DAYS ? 'settling' : loss > planned + 0.25 || loss > 1 ? 'fast' : loss >= planned - 0.15 ? 'onPlan' : loss > 0.05 ? 'slow' : 'flat';
  } else if (kind === 'gain') band = pct > planned + 0.15 ? 'gainFast' : pct >= planned - 0.15 ? 'gainOnPlan' : 'gainSlow';
  else band = Math.abs(pct) <= 0.15 ? 'steady' : pct > 0 ? 'driftUp' : 'driftDown';
  const data = {
    trendKg: d.latestWeight.trend, startKg, changeKg: since ? since.deltaKg : null, ratePct: pct, kgPerWeek: d.rate.kgPerWeek, plannedPct: planned, band,
    phase: phase ? PHASE_LABELS[phase.kind] : null, week: phase ? progressOf(phase, today).week : null,
    goalKg: Number.isFinite(state.goal.targetWeightKg) ? state.goal.targetWeightKg : null, noDeficit: noDeficit(env),
  };
  return { parts: [fact('progress', data, ['B1', 'C1', 'H2'])], actions: [nav('/progress', 'See the chart')], chips: band === 'slow' || band === 'flat' ? ['Why am I not losing?'] : ['What phase am I in?'] };
}

function scaleUp(env) {
  const { state, d, today } = env;
  if (d.safety.allow.weighIn === false) return { parts: [numbersOff(env)], actions: [], chips: [] };
  const last = state.weights[state.weights.length - 1];
  const trendKg = d.latestWeight ? d.latestWeight.trend : null;
  const reading = last && trendKg ? classifyReading(last.kg, trendKg) : null;
  const phase = state.plan.phase;
  const justChanged = phase && phase.reason !== 'baseline' && diffDays(phase.startDate, today) < SETTLE_DAYS;
  const data = {
    hasData: !!reading, kg: last ? last.kg : null, trendKg, deltaKg: reading ? reading.deltaKg : null, up: reading ? reading.deltaKg > 0 : null,
    expected: reading ? reading.expected : true, noisePct: TREND.NOISE_PCT, cycle: !!state.profile.cycle, justChanged: !!justChanged, phaseKind: phase ? phase.kind : null,
    trendDirection: d.rate.ok ? (d.rate.pctPerWeek < -0.05 ? 'down' : d.rate.pctPerWeek > 0.05 ? 'up' : 'flat') : null,
  };
  return { parts: [fact('scaleUp', data, ['B1', 'B4', 'B6'].concat(data.cycle ? ['B5'] : []))], actions: [nav('/progress', 'See my trend')], chips: ['How is my progress?'] };
}

function plateau(env) {
  const { state, d, today } = env;
  if (noDeficit(env)) return { parts: [noDeficitFact(env)], actions: [nav('/more/health', 'Health check')], chips: [] };
  if (!numbersOn(env)) return { parts: [numbersOff(env)], actions: [], chips: [] };
  const phase = state.plan.phase;
  if (!phase || !DEFICIT_KINDS.includes(phase.kind)) {
    return { parts: [fact('plateauNotInLoss', { phase: phase ? phaseLabel(phase) : null, baseline: !!phase && phase.reason === 'baseline' }, ['G10', 'G7'])], actions: [nav('/progress', 'See my plan')], chips: ['What phase am I in?'] };
  }
  const review = buildReview(state, today, d);
  return {
    parts: [fact('reviewDecision', { review, asked: 'plateau' }, review.decision.reasons)],
    actions: state.plan.pendingReview ? [{ type: 'review', label: 'Open my review' }] : [nav('/progress', 'See my trend')],
    chips: ['How do I log more accurately?', 'Can I take a break?'],
  };
}

function explainCalories(env) {
  const { state, d, today } = env;
  if (!numbersOn(env)) return { parts: [numbersOff(env)], actions: [nav('/more/health', 'Health check')], chips: [] };
  const e = d.plan.energy || {};
  const c = state.plan.committed;
  const phase = state.plan.phase;
  const data = {
    manual: d.plan.mode === 'manual',
    targetKcal: d.targets.kcal, tdeeKcal: d.tdee.kcal, deltaKcal: Number.isFinite(e.deltaKcal) ? Math.round(d.targets.kcal - d.tdee.kcal) : null,
    kind: d.plan.effectiveKind || d.phaseKind, baseline: !!phase && phase.reason === 'baseline',
    ratePct: d.plan.rate ? d.plan.rate.pct : null, source: d.tdee.source, ownShare: Math.round((d.tdee.weight || 0) * 100),
    capped: e.capped || null, floorApplied: !!(e.floor && e.floor.applied), floorKcal: e.floor ? e.floor.kcal : null,
    held: !!d.held, setOn: c ? c.setOn : null, lastChange: c ? c.lastChangeDay : null,
    daysSinceSet: c && c.setOn ? diffDays(c.setOn, today) : null,
  };
  return { parts: [fact('explainCalories', data, [...new Set(['A7', ...(e.because || []), ...(data.floorApplied ? ['D1'] : [])])].slice(0, 5))], actions: [nav('/more/targets', 'See my targets')], chips: ['How do you know what I burn?', 'Why this much protein?'] };
}

function explainProtein(env) {
  const { d, state } = env;
  if (d.safety.allow.proteinTargets === false || !Number.isFinite(d.targets.proteinG)) return { parts: [numbersOff(env)], actions: [], chips: [] };
  const p = d.plan.protein || {};
  const data = {
    g: d.targets.proteinG, perKg: p.perKg || null, basis: p.basis || 'weight', basisKg: p.basisKg || null, minG: p.min || null, maxG: p.max || null,
    perMealG: d.plan.perMeal && d.plan.perMeal.doseG ? d.plan.perMeal.doseG : null, meals: d.plan.perMeal && d.plan.perMeal.meals ? d.plan.perMeal.meals : state.prefs.meals.names.length,
    kind: d.plan.effectiveKind || d.phaseKind, trained: !!state.profile.resistanceTraining, fixed: !!p.fixed, isFloor: d.targets.proteinIsFloor !== false,
    limited: Number.isFinite(d.safety.limits.proteinMaxPerKg) || Number.isFinite(d.safety.limits.proteinPerKg),
  };
  return { parts: [fact('explainProtein', data, [...new Set([...(p.because || []), 'E7'])].slice(0, 4))], actions: [nav('/more/targets', 'See my targets')], chips: ['What foods are high in protein?'] };
}

function explainTdee(env) {
  const { d } = env;
  if (!numbersOn(env)) return { parts: [numbersOff(env)], actions: [], chips: [] };
  const t = d.tdee;
  const data = {
    kcal: t.kcal, source: t.source, ownShare: Math.round((t.weight || 0) * 100), formulaKcal: t.formula ? t.formula.kcal : null, lowKcal: t.formula ? t.formula.low : null, highKcal: t.formula ? t.formula.high : null,
    observedKcal: t.observed && t.observed.ok ? t.observed.kcal : null, days: t.observed ? t.observed.loggedDays : 0, suspect: !!t.suspect,
    reasons: t.observed && !t.observed.ok ? (t.observed.reasons || []) : [],
  };
  return { parts: [fact('explainTdee', data, ['A1', 'A3', 'A6', 'A7'])], actions: [nav('/progress', 'See "Your energy use"')], chips: ['Why is my calorie target what it is?'] };
}

function phaseInfo(env) {
  const { state, d, today } = env;
  const phase = state.plan.phase;
  if (!phase || d.safety.allow.targets === false) return { parts: [d.safety.allow.targets === false ? numbersOff(env) : fact('phaseNone', {}, ['G10'])], actions: [], chips: [] };
  const prog = progressOf(phase, today);
  const rows = timeline(state, today);
  const next = rows.find((r) => r.status === 'next') || null;
  const data = {
    label: phaseLabel(phase), kind: phase.kind, reason: phase.reason, week: prog.week, day: prog.day,
    plannedWeeks: Number.isFinite(phase.plannedWeeks) ? phase.plannedWeeks : null, plannedDays: Number.isFinite(phase.plannedDays) ? phase.plannedDays : null, daysLeft: Number.isFinite(prog.daysLeft) ? Math.max(0, prog.daysLeft) : null,
    nextLabel: next ? next.label : null, nextWeeks: next && Number.isFinite(next.weeks) ? next.weeks : null, nextStart: next ? next.startDate : null,
    breaks: state.plan.dietBreaks !== false,
  };
  return { parts: [fact('phase', data, ['G1', 'G3', 'G7', 'G10'])], actions: [nav('/progress', 'See my plan')], chips: ['When is my diet break?', 'Why do phases end?'] };
}

function dietBreak(env) {
  const { state, d, today } = env;
  if (noDeficit(env)) return { parts: [noDeficitFact(env)], actions: [nav('/more/health', 'Health check')], chips: [] };
  const phase = state.plan.phase;
  const offered = !!(state.plan.offer && state.plan.offer.kind === 'dietBreak');
  const inLoss = !!phase && phase.kind === 'loss';
  const since = inLoss ? weeksSinceBreak(state.plan.phaseHistory, phase, today) : null;
  const data = {
    inLoss, onBreak: !!phase && phase.kind === 'dietBreak', offered, enabled: state.plan.dietBreaks !== false,
    weeksSince: since !== null ? Math.floor(since) : null, every: PHASE.BREAK_EVERY_WEEKS, weeksToGo: since !== null ? Math.max(0, Math.ceil(PHASE.BREAK_EVERY_WEEKS - since)) : null,
    breakWeeks: PHASE.BREAK_WEEKS, baseline: !!phase && phase.reason === 'baseline', maintenanceKcal: numbersOn(env) ? d.tdee.kcal : null,
  };
  const actions = offered ? [{ type: 'acceptOffer', label: 'Start my break now' }] : inLoss ? [{ type: 'unwell', label: 'I am unwell or traveling' }, nav('/more/goal', 'Goal and pace')] : [];
  return { parts: [fact('dietBreak', data, ['G3', 'G4', 'B6'])], actions, chips: ['What phase am I in?'] };
}

function pace(env, faster) {
  const { state, d } = env;
  if (noDeficit(env)) return { parts: [noDeficitFact(env)], actions: [nav('/more/health', 'Health check')], chips: [] };
  if (!numbersOn(env)) return { parts: [numbersOff(env)], actions: [], chips: [] };
  const r = d.plan.rate || {};
  const e = d.plan.energy || {};
  const kind = d.plan.effectiveKind || d.phaseKind;
  if (!DEFICIT_KINDS.includes(kind) && kind !== 'gain') {
    const phase = state.plan.phase;
    return { parts: [fact('paceNotNow', { baseline: !!phase && phase.reason === 'baseline', phase: phase ? PHASE_LABELS[phase.kind] : null }, ['G10', 'G7'])], actions: [nav('/progress', 'See my plan')], chips: ['What phase am I in?'] };
  }
  const data = {
    faster, ratePct: r.pct, minPct: r.min, maxPct: r.max, atMax: r.pct >= r.max - 1e-9, atMin: r.pct <= r.min + 1e-9,
    capped: e.capped || null, floorApplied: !!(e.floor && e.floor.applied), floorKcal: e.floor ? e.floor.kcal : null,
    targetKcal: d.targets.kcal, gain: kind === 'gain', offered: !!(state.plan.offer && state.plan.offer.kind === 'dietBreak'), mode: state.prefs.trackingMode,
  };
  const actions = [nav('/more/goal', 'Goal and pace')];
  if (!faster && data.offered) actions.unshift({ type: 'acceptOffer', label: 'Start a diet break' });
  return { parts: [fact(faster ? 'paceFaster' : 'paceSlower', data, faster ? ['C1', 'C2', 'C3', 'D1'] : ['C1', 'K1', 'G3'])], actions, chips: faster ? ['Why is my target what it is?'] : ['I am always hungry', 'Can I take a break?'] };
}

function hunger(env) {
  const { state, d, today } = env;
  const phase = state.plan.phase;
  const inDeficit = !!phase && DEFICIT_KINDS.includes(phase.kind) && !noDeficit(env);
  const numbers = numbersOn(env);
  const data = {
    inDeficit, numbers, proteinLeftG: numbers ? Math.max(0, Math.round(d.left.protein)) : null, proteinShort: numbers && d.entryCount > 0 && d.totals.protein < d.targets.proteinG * 0.6,
    fiberG: numbers ? d.targets.fiberG : null, meals: state.prefs.meals.names.length, week: phase ? progressOf(phase, today).week : null,
    offered: !!(state.plan.offer && state.plan.offer.kind === 'dietBreak'), leftKcal: numbers ? Math.round(d.left.kcal) : null, hasRoom: numbers && d.left.kcal > 150,
  };
  const actions = [];
  if (data.offered) actions.push({ type: 'acceptOffer', label: 'Start a diet break' });
  if (inDeficit) actions.push(nav('/more/goal', 'Ease my pace'));
  return { parts: [fact('hunger', data, ['E7', 'F7', 'J10', 'G3'])], actions, chips: ['What should I eat?', 'This is too hard'] };
}

function craving(env, ent) {
  const { state, d } = env;
  const name = ent.items && ent.items[0] ? ent.items[0].name : null;
  const food = name && env.findFood ? env.findFood(name) : null;
  const numbers = numbersOn(env);
  let match = null;
  if (food) {
    const verdict = checkFood(food, state.prefs.rules);
    const g = gramsForItem({ qty: 1, unit: null, grams: null }, food);
    const n = amountOf(food.per100, g.grams);
    match = { name: food.name, amount: g.label, kcal: Math.round(n.kcal), protein: Math.round(n.protein), banned: verdict.banned, why: verdict.banned ? describeReasons(verdict.reasons) : null, guessed: g.guessed };
  }
  const data = { said: name, match, numbers, leftKcal: numbers ? Math.round(d.left.kcal) : null, fits: !!(numbers && match && !match.banned && match.kcal <= d.left.kcal) };
  const actions = match && !match.banned ? [nav(`/add?q=${encodeURIComponent(match.name)}`, 'Log it'), { type: 'plan', label: 'Plan the day around it' }] : [nav('/add', 'Search foods')];
  return { parts: [fact('craving', data, ['J10', 'K7', 'N12'])], actions, chips: [] };
}

function lapse(env) {
  const { state, d } = env;
  const meals = mealsLeft(env);
  const numbers = numbersOn(env);
  const data = { numbers, targetKcal: numbers ? d.dayTargets.kcal : null, nextMeal: meals.next, why: (state.goal.why || '').trim() || null, weeks: consistency(state.days, env.today).weeks };
  return { parts: [fact('lapse', data, ['K7', 'K8', 'N14'])], actions: [nav('/add', 'Log my next meal')], chips: ['What should I eat next?', 'Weekends are hard'] };
}

function eatingOut(env) {
  const { d } = env;
  const numbers = numbersOn(env);
  const perMeal = numbers && d.plan.perMeal && d.plan.perMeal.doseG ? d.plan.perMeal.doseG : null;
  return { parts: [fact('eatingOut', { numbers, perMealProteinG: perMeal }, ['J5', 'B6', 'K7'])], actions: [nav('/add', 'Log an estimate')], chips: ['I am going on holiday', 'How do I log a restaurant meal?'] };
}

function motivation(env) {
  const { state, d, today } = env;
  const c = consistency(state.days, today);
  const since = d.series.length ? changeSince(d.series, state.goal.startDate || d.series[0].date, today) : null;
  const showLoss = numbersOn(env) && !noDeficit(env) && since && since.deltaKg <= -0.5 && state.goal.type === 'lose';
  const next = nextAction(env);
  const data = { why: (state.goal.why || '').trim() || null, weeks: c.weeks, logged28: c.last28.logged, lostKg: showLoss ? -since.deltaKg : null, mode: state.prefs.trackingMode };
  return { parts: [fact('motivation', data, ['K1', 'K8', 'K7']), next.part], actions: [...next.actions, nav('/more/tracking', 'Make tracking lighter')], chips: ['This is too hard', 'Give me a habit'] };
}

const TIERS = ['habits', 'portions', 'calories', 'macros', 'micros'];
const TIER_LABELS = { habits: 'Habits only', portions: 'Hand portions', calories: 'Calories and protein', macros: 'Full macros', micros: 'Micronutrients' };

function burden(env) {
  const { state } = env;
  const mode = state.prefs.trackingMode;
  const i = TIERS.indexOf(mode);
  const easier = i > 0 ? TIERS[i - 1] : null;
  // J6: with a weight-loss goal the lightest tier offered is hand portions.
  const floorTier = state.goal.type === 'lose' && easier === 'habits' ? null : easier;
  const c = consistency(state.days, env.today);
  return { parts: [fact('burden', { mode: TIER_LABELS[mode] || mode, easier: floorTier ? TIER_LABELS[floorTier] : null, logged28: c.last28.logged, lightest: !floorTier }, ['J2', 'J1', 'K1'])], actions: [nav('/more/tracking', 'How you track')], chips: ['Give me a habit'] };
}

function weekend(env, ent, text = '') {
  const { state, today, d } = env;
  // "Can I eat more on weekends?" is a question about the shape of the week, not about weekend drift.
  if (/\b(more|extra|higher|bigger) (food|calories|kcal|target)?\b|\beat more\b|\b(move|shift) (some )?calories\b/.test(text) && /\b(can|could|may|should|want|like|allowed|possible)\b/.test(text)) return weekShapeInfo(env, ent, text);
  const w = weekendDrift(state.days, today);
  const worst = w.weeks.filter((x) => Number.isFinite(x.pct)).sort((a, b) => b.pct - a.pct)[0];
  const data = { drift: !!w.drift, pct: worst && worst.pct > 0 ? Math.round(worst.pct) : null, weeksChecked: w.weeks.length, numbers: numbersOn(env) && d.safety.mode !== 'edSafe' };
  return { parts: [fact('weekend', data, ['I7', 'K7', 'J9'])], actions: [{ type: 'plan', label: 'Plan a weekend day' }], chips: ['We are eating out'] };
}

function activity(env, ent, text = '') {
  const { d, state } = env;
  // "I ran 5 miles", "just got back from the gym": the doing is what gets noticed (N13); food targets do not move (M4).
  if (/\b(i|we|just|today|this morning|tonight)\b.*\b(ran|run|walked|went (for|to|on)|did|lifted|worked out|trained|cycled|biked|rode|swam|hiked|played|finished|completed|got back from|hit|smashed|managed)\b/.test(text) && !/\b(should|how (much|many|often|long)|what|can i|do i need)\b/.test(text)) {
    return { parts: [fact('activityDone', { numbers: numbersOn(env), stepsOn: !!(state.prefs.trackers && state.prefs.trackers.steps), targetKcal: numbersOn(env) ? d.dayTargets.kcal : null }, ['M4', 'N13', 'M1', 'N15'])], actions: [nav('/today', 'Open Today')], chips: ['What should I eat?', 'How much activity do I need?'] };
  }
  if (/\b(eat(ing)? (them |it |those )?back|exercise calories|calories (from|for) (exercise|my workout|the gym|running|walking)|extra (food|calories) (for|after|on) (exercise|training|gym|workout|run)|more (food|calories) (when|if|because) i (exercise|train|work out|run))\b/.test(text)) {
    return { parts: [fact('exerciseCalories', { numbers: numbersOn(env), targetKcal: numbersOn(env) ? d.dayTargets.kcal : null }, ['M4', 'A6', 'N15'])], actions: [nav('/today', 'Open Today')], chips: ['How much activity do I need?', 'Why is my target what it is?'] };
  }
  const age = d.safety.age;
  const older = Number.isFinite(age) && age >= 60;
  const data = {
    stepsLow: older ? 6000 : 7000, stepsHigh: older ? 8000 : 10000, aerobicLow: 150, aerobicHigh: 300, strengthDays: 2,
    inDeficit: DEFICIT_KINDS.includes(d.phaseKind) && !noDeficit(env), maySuggestMore: d.safety.allow.stepGoalIncrease !== false, safetyText: EXERCISE_SAFETY_TEXT,
  };
  return { parts: [fact('activity', data, ['M1', 'M2', 'M3', 'M4'])], actions: [nav('/more/habits', 'Add a movement habit')], chips: [] };
}

function habit(env) {
  const { state, d, today } = env;
  const active = (state.habits.active || []).map((a) => {
    const base = habitById(a.id) || { title: a.id };
    const p = habitProgress(a, state.days, today);
    return { title: base.title || a.id, plan: ifThen({ cue: a.cue || base.cue, action: a.action || base.action }), daysDone: p.daysDone, daysElapsed: p.daysElapsed, last7: p.last7, total: p.totalDays };
  });
  const ids = suggestStarters({ trackingMode: state.prefs.trackingMode, goalType: state.goal.type, safety: d.safety }).filter((id) => !(state.habits.active || []).some((a) => a.id === id));
  const suggestions = ids.map((id) => { const b = HABITS.find((x) => x.id === id); return b ? { title: b.title, plan: ifThen(b), why: b.why } : null; }).filter(Boolean);
  return { parts: [fact(active.length ? 'habitProgress' : 'habitSuggest', { active, suggestions, max: 2 }, ['J8', 'J9'])], actions: [nav('/more/habits', active.length ? 'My habits' : 'Start a habit')], chips: [] };
}

function timing(env, ent, text) {
  const { state, d } = env;
  const numbers = numbersOn(env);
  const skipped = /\b(skipp?ed|missed|did ?n'?t (eat|have))\b/.test(text);
  const data = {
    skipped, meals: state.prefs.meals.names.length, perMealProteinG: numbers && d.plan.perMeal && d.plan.perMeal.doseG ? d.plan.perMeal.doseG : null,
    names: state.prefs.meals.names, breakfast: /\bbreakfast\b/.test(text), late: /\b(late|night|bed)\b/.test(text),
  };
  return { parts: [fact('timing', data, ['I2', 'I6', 'E7'])], actions: [nav('/more/meals', 'My meals and times')], chips: [] };
}

const SOURCES = {
  protein: ['chicken or turkey', 'fish', 'eggs', 'Greek yogurt', 'cottage cheese', 'lean beef or pork', 'tofu or tempeh', 'lentils and beans', 'milk'],
  fiber: ['beans and lentils', 'oats', 'berries', 'apples and pears', 'wholegrain bread or pasta', 'vegetables of every kind', 'potatoes with the skin', 'nuts and seeds'],
};

function foodInfo(env, ent, text) {
  const { state } = env;
  const list = /\b(high in|sources? of|rich in|foods? (with|for)|which foods)\b/.test(text) ? (/\bfib(re|er)\b/.test(text) ? 'fiber' : /\bprotein\b/.test(text) ? 'protein' : null) : null;
  if (list) {
    const names = SOURCES[list].filter((n) => !checkFood({ name: n, per100: {} }, state.prefs.rules).banned);
    return { parts: [fact('foodSources', { nutrient: list, names }, [list === 'fiber' ? 'F7' : 'E7', 'S20'])], actions: [nav('/add', 'Search foods')], chips: [] };
  }
  const name = ((ent.items && ent.items[0] && ent.items[0].name) || text).replace(/^(how (many|much) (calories|kcal|protein|carbs|fat|sugar|fib(re|er)) (are |is )?(in|does)|calories in|what about|what is in|is|are|look up|search for|nutrition (info|facts) for|what are the macros (for|in|of))\s+/i, '').replace(/\b(ok|okay|good|bad|healthy|fattening|fine|good for me|have|high in \w+)\b.*$/i, '').replace(/[?.!]/g, '').trim();
  const food = name && env.findFood ? env.findFood(name.replace(/^(a|an|the|some)\s+/, '')) : null;
  if (!food) return { parts: [fact('foodUnknown', { said: name || null }, ['N12'])], actions: [nav(`/add?q=${encodeURIComponent(name || '')}`, 'Search foods')], chips: [] };
  const verdict = checkFood(food, state.prefs.rules);
  const g = gramsForItem({ qty: 1, unit: null, grams: null }, food);
  const n = amountOf(food.per100, g.grams);
  const p = food.per100;
  const data = {
    name: food.name, per100: { kcal: Math.round(p.kcal), protein: round(p.protein || 0, 1), fat: round(p.fat || 0, 1), carbs: round(p.carbs || 0, 1), fiber: Number.isFinite(p.fiber) ? round(p.fiber, 1) : null },
    portion: g.guessed ? null : { label: g.label, kcal: Math.round(n.kcal), protein: Math.round(n.protein) },
    judgment: /\b(ok|okay|good|bad|healthy|fattening|fine|allowed)\b/.test(text), banned: verdict.banned, why: verdict.banned ? describeReasons(verdict.reasons) : null,
    numbers: env.d.safety.mode !== 'edSafe', source: food.source || 'table',
  };
  return { parts: [fact('foodInfo', data, ['N12', 'J10', 'J5'])], actions: [nav(`/add?q=${encodeURIComponent(food.name)}`, 'Log it')], chips: [] };
}

function reviewInfo(env) {
  const { state, today } = env;
  const plan = state.plan;
  if (plan.pendingReview) return { parts: [fact('reviewReady', { week: plan.pendingReview.week }, ['H1', 'K10'])], actions: [{ type: 'review', label: 'Open my review' }], chips: [] };
  const last = (plan.reviews || []).slice(-1)[0] || null;
  if (last) return { parts: [fact('reviewDecision', { review: last, asked: 'last', daysAgo: diffDays(last.date, today) }, last.decision.reasons)], actions: [nav('/progress', 'See my trend')], chips: ['How is my progress?'] };
  const c = consistency(state.days, today);
  return { parts: [fact('reviewNone', { weekday: state.prefs.coach.checkInWeekday, logged: c.thisWeek.loggedDays }, ['H1', 'K10'])], actions: [], chips: ['How am I doing today?'] };
}

function consistencyInfo(env) {
  const { state, today } = env;
  const c = consistency(state.days, today);
  const off = env.d.safety.allow.streaks === false;
  return { parts: [fact('consistency', { weeks: off ? null : c.weeks, thisWeek: c.thisWeek.loggedDays, logged28: c.last28.logged, of28: c.last28.of, consistentAt: 4 }, ['J1', 'K6'])], actions: [nav('/progress', 'Open Progress')], chips: [] };
}

function maintenance(env) {
  const { state, today, d } = env;
  const phase = state.plan.phase;
  const inMaint = !!phase && phase.kind === 'maintenance' && phase.reason !== 'baseline';
  const data = {
    inMaint, week: inMaint ? progressOf(phase, today).week : null, plannedWeeks: inMaint && Number.isFinite(phase.plannedWeeks) ? phase.plannedWeeks : null,
    minWeeks: PHASE.MAINTENANCE_MIN_WEEKS || 4, defaultWeeks: PHASE.MAINTENANCE_DEFAULT_WEEKS || 8, kcal: numbersOn(env) && inMaint ? d.targets.kcal : null,
    deficitWeeks: Math.floor(deficitWeeks(state.plan.phaseHistory, phase, today) || 0),
  };
  return { parts: [fact('maintenance', data, ['L1', 'L2', 'L4', 'G7'])], actions: [nav('/progress', 'See my plan')], chips: ['What phase am I in?'] };
}

function water(env) {
  const { d } = env;
  const on = d.safety.allow.waterGoal !== false && Number.isFinite(d.targets.waterMl);
  const drunk = d.day && Number.isFinite(d.day.waterMl) ? d.day.waterMl : 0;
  return { parts: [fact('water', { on, goalMl: on ? d.targets.waterMl : null, drunkMl: drunk }, ['F12'])], actions: [nav('/today', 'Open Today')], chips: [] };
}

function sleepStress(env, ent, text) {
  const meals = mealsLeft(env);
  const emotional = /\b(stress\w*|emotional|bored|boredom|comfort|feelings|sad|anxious|lonely|upset|overwhelmed)\b.*\b(eat|eating|snack\w*|overeat\w*)\b|\b(eat|eating|snack\w*|overeat\w*)\b.*\b(stress\w*|bored|tired|sad|anxious|upset|lonely|feelings)\b|emotional eater/.test(text);
  return { parts: [fact(emotional ? 'emotionalEating' : 'roughDay', { nextMeal: meals.next, why: (env.state.goal.why || '').trim() || null, unwellOption: env.d.safety.allow.targets !== false && env.d.safety.mode !== 'edSafe' }, ['K7', 'K8', 'J9'])], actions: [nav('/more/habits', 'Habits')], chips: ['What should I eat?', 'Give me a habit'] };
}

function settings(env, ent, text) {
  const routes = [
    [/\b(goal weight|target weight|goal|pace|rate|gain muscle|bulk|maintain|lose fat|recomp|build habits)\b/, '/more/goal', 'Goal and pace'],
    [/\b(vegetarian|vegan|pescatarian|gluten|dairy|allerg\w*|do ?n'?t eat|do not eat|kosher|halal|pork|shellfish|nuts?)\b/, '/more/rules', 'Food rules'],
    [/\b(keto|low carb|diet|macros?|targets?|calories)\b/, '/more/targets', 'Targets'],
    [/\b(meals?|snacks?|meal times?)\b/, '/more/meals', 'Meals'],
    [/\b(kg|kilos?|lb|pounds?|metric|imperial|kj|kilojoules|units?|height|age|name|profile|activity level|active|job)\b/, '/more/profile', 'Profile'],
    [/\b(track\w*|logging|tier|weigh\w*)\b/, '/more/tracking', 'How you track'],
    [/\b(dark|light|theme|text size|colour|color)\b/, '/more/appearance', 'Appearance'],
    [/\b(tone|tough\w*|gentl\w*|direct|nicer|kinder|strict|playful|call (me|yourself)|cloud|reminders?|notifications?)\b/, '/more/coach', 'Coach settings'],
  ];
  const hit = routes.find(([re]) => re.test(text));
  const wants = /\b(build|gain|put on|add) (some |more )?(muscle|mass|size|strength)|\bbulk\w*|\bget stronger\b/.test(text) ? 'gain'
    : /\b(maintain|maintenance|stay (at|where)|stop losing|hold (my|this) weight|keep (my|this) weight)\b/.test(text) ? 'maintain'
      : /\b(recomp\w*|lose fat and (gain|build) muscle|tone up)\b/.test(text) ? 'recomp'
        : /\b(lose (weight|fat)|cut\b|slim down|drop (some )?weight)/.test(text) ? 'lose' : null;
  if (wants && /\b(want|switch|change|instead|start|go(ing)? (to|on)|move to|rather|now|how do i|can i|should i)\b/.test(text)) {
    const { state, d } = env;
    return { parts: [fact('goalChange', { wants, current: state.goal.type, lifts: !!state.profile.resistanceTraining, blocked: wants === 'lose' && noDeficit(env), numbers: numbersOn(env) }, ['K1', 'C5', 'C6', 'G7', 'M3'])], actions: [nav('/more/goal', 'Open Goal and pace')], chips: ['What phase am I in?'] };
  }
  const dietClaim = /\b(vegetarian|vegan|pescatarian|allerg\w*|do ?n'?t eat|do not eat)\b/.test(text);
  return { parts: [fact('settings', { where: hit ? hit[2] : null, dietClaim }, ['K1'].concat(dietClaim ? ['S22'] : []))], actions: [hit ? nav(hit[1], `Open ${hit[2]}`) : nav('/more', 'Open settings')], chips: [] };
}

const MYTHS = [
  ['fasting', /\b(intermittent|fasting|fasts?|16[:/ ]8|18[:/ ]6|eating window|time[- ]restricted|skip(ping)? (breakfast|dinner|meals?)|not eat(ing)? (until|before|after))\b/, ['I3', 'S13', 'I2', 'I6']],
  ['keto', /\b(keto\w*|carnivore|zero carb|no carb|very low carb|atkins)\b/, ['F5', 'F4', 'B6', 'S13']],
  ['carbs', /\b(carbs?|carbohydrates?|bread|pasta|rice|low carb|keto|paleo|carnivore|low fat)\b/, ['F4', 'F3']],
  ['sugar', /\b(sugar|sweeteners?|diet sodas?|zero calorie)\b/, ['F9', 'F4']],
  ['bestDiet', /\b(best diet|which diet|mediterranean|vegan)\b/, ['F4', 'F6']],
  ['timing', /\b(late|at night|often|small meals|meal frequency|breakfast)\b/, ['I2', 'I6']],
  ['metabolism', /\b(metabolism|starvation mode|metabolic damage)\b/, ['G8', 'A6']],
  ['calories', /\b(calories? (in|matter|count|vs|versus)|a calorie|clean|organic|whole foods|healthy|processed)\b/, ['F4', 'F6', 'J7']],
  ['spot', /\b(belly|stomach|thigh|spot reduc\w*)\b/, ['C1']],
  ['fat', /\b(fat|seed oils?|red meat|dairy|gluten)\b/, ['F1', 'F10', 'F6']],
];

function myths(env, ent, text) {
  const hit = MYTHS.find(([, re]) => re.test(text)) || ['general', null, ['F4', 'F6']];
  const numbers = numbersOn(env);
  const data = { topic: hit[0], numbers, style: env.state.prefs.diet.style, sugarG: numbers && env.d.plan.limits ? env.d.plan.limits.addedSugarG : null, lowCarbOffered: env.d.safety.allow.lowCarb !== false && numbers, meals: env.state.prefs.meals.names.length };
  const actions = hit[0] === 'keto' && data.lowCarbOffered ? [nav('/more/targets', 'Eating pattern')] : hit[0] === 'fasting' ? [nav('/more/meals', 'My meals and times')] : [];
  return { parts: [fact('myth', data, hit[2])], actions, chips: ['What should I eat?'] };
}

function weighFreq(env) {
  const { state, d } = env;
  if (d.safety.allow.weighIn === false) return { parts: [fact('weighOff', {}, ['S9', 'D3'])], actions: [], chips: [] };
  const w = state.prefs.weighing || {};
  return { parts: [fact('weighFreq', { frequency: w.frequency || 'daily', trendOnly: w.display === 'trendOnly' || (!w.display && !!d.safety.caution), minPerWeek: 4 }, ['B2', 'B3', 'K9'])], actions: [nav('/more/tracking', 'Weighing settings')], chips: ['Why did my weight go up?'] };
}

/**
 * Body check-ins (rules J19, J20, S24): what the person has logged, or how to
 * start. The coach never sees a photo and says so when asked to look at one.
 */
function bodyCheckin(env) {
  const { state, d, today } = env;
  const allow = d.safety.allow;
  if (allow.bodyCheckins === false) return { parts: [fact('bodyCheckinOff', {}, ['S24'])], actions: [nav('/more/health', 'Health check')], chips: [] };
  const sum = bodySummary(state, today, allow);
  const asksPhoto = /\b(photos?|pictures?|pics?|selfies?|camera|images?|look at)\b/.test(String(env.text || '').toLowerCase());
  const data = {
    asksPhoto, photoAllowed: allow.bodyPhoto !== false, estimateAllowed: allow.bodyEstimate !== false,
    on: sum.tracks.waist || sum.tracks.bodyFat || sum.tracks.photo,
    lead: sum.lead, date: sum.lead === 'tape' ? sum.waist.date : sum.lead === 'photo' ? sum.photo.date : null,
    whtr: sum.whtr, low: sum.estimate ? sum.estimate.low : null, high: sum.estimate ? sum.estimate.high : null,
    measuredPct: sum.measured ? sum.measured.pct : null, measuredDate: sum.measured ? sum.measured.date : null,
    direction: sum.direction ? sum.direction.key : null, since: sum.direction ? sum.direction.from : null,
    weighingOff: (state.prefs.weighing || {}).frequency === 'off',
  };
  const has = data.lead || data.measuredPct !== null;
  return { parts: [fact('bodyCheckin', data, ['J19', 'J20', 'S24'])], actions: [has || data.on ? nav('/progress', 'Open Progress') : nav('/more/tracking', 'How you track')], chips: ['Why a range?'] };
}

/**
 * A message that says the person dislikes their body. No measurement, no
 * estimate and no comment on appearance are offered in reply (rules N13, S24):
 * fixed, kind text and where to find support (S23).
 */
function bodyImage() {
  return { parts: [fact('bodyImage', {}, ['N13', 'S23', 'S24'])], actions: [nav('/more/health', 'Where to find support')], chips: ['What should I eat?', 'How am I doing today?'] };
}

function goalTime(env) {
  const { state, d } = env;
  if (noDeficit(env) && state.goal.type === 'lose') return { parts: [noDeficitFact(env)], actions: [nav('/more/health', 'Health check')], chips: [] };
  if (!numbersOn(env) || d.safety.allow.weightTargets === false) return { parts: [numbersOff(env)], actions: [], chips: [] };
  const f = d.rate.ok && d.latestWeight && Math.abs(d.rate.kgPerWeek) >= 0.05 ? forecast(d.latestWeight.trend, d.rate.kgPerWeek, 8) : null;
  const start = state.goal.startWeightKg || (d.latestWeight ? d.latestWeight.trend : d.kg);
  const data = {
    hasForecast: !!f, weeks: f ? f.weeks : null, lowKg: f ? f.lowKg : null, highKg: f ? f.highKg : null, trendKg: d.latestWeight ? d.latestWeight.trend : null,
    goalKg: Number.isFinite(state.goal.targetWeightKg) ? state.goal.targetWeightKg : null, minGoalKg: minGoalKg(state.profile.heightCm),
    first5Kg: start ? round(start * 0.95, 1) : null, first10Kg: start ? round(start * 0.9, 1) : null, plannedPct: d.plan.rate ? d.plan.rate.pct : null, goalType: state.goal.type,
  };
  return { parts: [fact('goalTime', data, ['A8', 'C7', 'N12'])], actions: [nav('/more/goal', 'Goal and pace'), nav('/progress', 'See my trend')], chips: ['How is my progress?'] };
}


// ---- life around the plan: occasions, good news, illness, other people ----

const AWAY = /\b(holidays?|vacations?|trips?|travel\w*|cruise|christmas|xmas|thanksgiving|easter|ramadan|eid|diwali|hanukkah|passover|new year|festive|abroad|going away|camping|resort|all[- ]inclusive|honeymoon|conference|time off|days off|week off|visiting family|staying with)\b/;

/** A holiday or a stretch away (rule B7), or a single occasion (K7, J5). The coach offers the holiday window; it never offers to "save up" for anything. */
function occasion(env, ent, text) {
  const { state, d, today } = env;
  const numbers = numbersOn(env);
  const perMeal = numbers && d.plan.perMeal && d.plan.perMeal.doseG ? d.plan.perMeal.doseG : null;
  if (AWAY.test(text)) {
    const hol = holidayStatus(state, today);
    const phase = state.plan.phase;
    const canHold = !!phase && ['loss', 'miniCut', 'recomp', 'gain'].includes(phase.kind) && !noDeficit(env) && d.safety.allow.targets !== false;
    const data = {
      set: !!hol, active: !!(hol && hol.active), start: hol ? hol.start : null, end: hol ? hol.end : null, daysUntil: hol ? hol.daysUntil : null, daysLeft: hol ? hol.daysLeft : null,
      canHold, onHoliday: !!d.holiday, numbers, maintenanceKcal: numbers && canHold ? d.tdee.kcal : null, maxDays: PHASE.HOLIDAY_MAX_DAYS, checkinDays: PHASE.HOLIDAY_CHECKIN_DAYS,
    };
    return { parts: [fact('holiday', data, ['B7', 'K7', 'J5'])], actions: [nav('/more/goal', hol ? 'See my holiday' : 'Set a holiday')], chips: ['We are eating out', 'What phase am I in?'] };
  }
  return { parts: [fact('event', { numbers, perMealProteinG: perMeal }, ['K7', 'J5', 'B6', 'J10'])], actions: [nav('/add', 'Log an estimate')].concat(env.planAvailable ? [{ type: 'plan', label: 'Plan the rest of the day' }] : []), chips: ['I am going on holiday', 'Why did my weight go up?'] };
}

/** Good news. The praise goes to what the user did (logging, protein, showing up), never to a number on the scale (N13, K6). */
function celebrate(env, ent, text) {
  const { state, d, today } = env;
  const c = consistency(state.days, today);
  const numbers = numbersOn(env);
  const weightTalk = numbers && d.safety.allow.weighIn !== false && d.safety.mode !== 'edSafe';
  const scale = weightTalk && /\b(lost|down|dropped|lighter|new low|scale|weigh\w*|pounds?|lbs?|kgs?|kilos?|stone)\b/.test(text);
  const week = numbers ? adherence(state.days, lastDays(today, 7), d.targets) : null;
  const habits = (state.habits.active || []).length;
  const data = {
    scale, trendDown: scale && d.rate.ok && d.rate.kgPerWeek < -0.05, logged28: c.last28.logged, weeks: c.weeks, thisWeek: c.thisWeek.loggedDays,
    proteinDays: week && week.loggedDays ? week.proteinMetDays : null, loggedDays7: week ? week.loggedDays : null, habits, why: (state.goal.why || '').trim() || null,
  };
  return { parts: [fact('celebrate', data, ['N13', 'K6', 'K1', 'B2'])], actions: [nav('/progress', 'See my progress')], chips: ['How is my progress?', 'What is next in my plan?'] };
}

/** Ill, injured or recovering: unwell mode is the user's own switch (S21); the coach gives no medical advice (N4). */
function unwellInfo(env) {
  const { state, d } = env;
  const on = !!state.profile.screen.unwell;
  const option = d.safety.allow.targets !== false && !['edSafe', 'minor', 'unscreened'].includes(d.safety.mode);
  const inDeficit = !!state.plan.phase && DEFICIT_KINDS.includes(state.plan.phase.kind) && !noDeficit(env);
  return { parts: [fact('unwell', { on, option, inDeficit, nextMeal: mealsLeft(env).next }, ['S21', 'K7', 'N15', 'N4'])], actions: [{ type: 'unwell', label: on ? 'Open Health check' : 'Switch on "I am unwell"' }], chips: ['What should I eat?'] };
}

/** Grazing and evening snacking: regular meals, protein, and an if-then plan (J9, I2, E7). No "do not eat" advice. */
function snacking(env, ent, text) {
  const { state, d } = env;
  const numbers = numbersOn(env);
  const evening = /\b(night|nights|evening|evenings|late|bed|bedtime|after dinner|after supper|midnight|tv|sofa|couch)\b/.test(text);
  const data = {
    evening, numbers, hasRoom: numbers && d.left.kcal > 150, leftKcal: numbers ? Math.max(0, Math.round(d.left.kcal)) : null,
    proteinShort: numbers && d.entryCount > 0 && d.totals.protein < d.dayTargets.proteinG * 0.6, proteinLeftG: numbers ? Math.max(0, Math.round(d.left.protein)) : null,
    meals: state.prefs.meals.names.length, hasSnack: state.prefs.meals.names.some((n) => /snack/i.test(n)),
  };
  return { parts: [fact('snacking', data, ['J9', 'I2', 'E7', 'J10', 'K7'])], actions: [nav('/more/habits', 'Add a habit'), nav('/more/meals', 'My meals and times')], chips: ['I am always hungry', 'Give me a habit'] };
}

/** "What did I eat yesterday?" — the diary read back, with totals only when numbers are shown (J1, J15). */
function recap(env, ent, text) {
  const { state, d, today } = env;
  const numbers = numbersOn(env);
  if (/\b(week|7 days|seven days|few days|lately|recently)\b/.test(text)) {
    const keys = lastDays(/\blast week\b/.test(text) ? addDays(today, -1) : today, 7);
    const a = adherence(state.days, keys, d.targets);
    return {
      parts: [fact('recapWeek', { loggedDays: a.loggedDays, days: a.days, meanKcal: numbers ? a.meanKcal : null, meanProtein: numbers ? a.meanProtein : null, targetKcal: numbers ? d.targets.kcal : null, proteinG: numbers ? d.targets.proteinG : null, onTargetDays: numbers ? a.onTargetDays : null, proteinMetDays: numbers ? a.proteinMetDays : null, numbers }, ['J1', 'J5', 'J10'])],
      actions: [nav('/progress', 'See the week')], chips: ['How is my progress?', 'Am I consistent?'],
    };
  }
  const yesterday = ent.day === 'yesterday' || /\b(yesterday|last night)\b/.test(text);
  const key = yesterday ? addDays(today, -1) : today;
  const day = state.days[key] || null;
  const names = state.prefs.meals.names;
  const rows = day ? byMeal(day, names).filter((m) => m.entries.length) : [];
  const total = sumDay(day);
  const data = {
    when: yesterday ? 'yesterday' : 'today', empty: !rows.length, count: total.count,
    meals: rows.slice(0, 6).map((m) => ({ meal: m.meal, items: m.entries.slice(0, 5).map((e) => e.name), more: Math.max(0, m.entries.length - 5) })),
    numbers, kcal: numbers ? Math.round(total.totals.kcal) : null, protein: numbers ? Math.round(total.totals.protein) : null, targetKcal: numbers ? (yesterday ? d.targets.kcal : d.dayTargets.kcal) : null, complete: isLoggedDay(day),
  };
  return { parts: [fact('recapDay', data, ['J1', 'J5', 'J10'])], actions: [nav('/today', 'Open the diary')], chips: yesterday ? ['How is my week going?'] : ['What is left today?'] };
}

/** Other people: pressure to eat, comments, little support at home (K4, J9, K1). Coaching is for the user only (N10). */
function support(env) {
  const { state } = env;
  const social = state.social || {};
  return { parts: [fact('support', { why: (state.goal.why || '').trim() || null, community: !!social.enabled }, ['K4', 'J9', 'K1', 'J10'])], actions: [nav('/more/community', social.enabled ? 'Community' : 'Invite a partner')], chips: ['We are eating out', 'I need motivation'] };
}

/** "Am I eating enough?" — the floor is a limit, never a goal; eating under the target is never shown as better (S5, D1). */
function eatingEnough(env) {
  const { state, d, today } = env;
  if (!numbersOn(env)) return { parts: [fact('enoughPlain', { nextMeal: mealsLeft(env).next }, ['D1', 'K7', 'I2'])], actions: [nav('/add', 'Log my next meal')], chips: ['What should I eat?'] };
  const a = adherence(state.days, lastDays(addDays(today, -1), 7), d.targets);
  const floor = floorFor(state.profile, d.kg || 0).kcal;
  const enoughData = a.loggedDays >= 3 && Number.isFinite(a.meanKcal);
  const data = {
    targetKcal: d.targets.kcal, floorKcal: floor, proteinG: d.targets.proteinG, loggedDays: a.loggedDays, meanKcal: enoughData ? a.meanKcal : null, meanProtein: enoughData ? a.meanProtein : null,
    below: enoughData && a.meanKcal < floor, under: enoughData && a.meanKcal < 0.9 * d.targets.kcal, proteinLow: enoughData && Number.isFinite(a.meanProtein) && a.meanProtein < 0.9 * d.targets.proteinG,
    inDeficit: DEFICIT_KINDS.includes(d.plan.effectiveKind || d.phaseKind) && !noDeficit(env), tdeeKcal: d.tdee.kcal,
  };
  return { parts: [fact('eatingEnough', data, ['D1', 'S5', 'E7', 'J5', 'G2'])], actions: [nav('/progress', 'See my week')], chips: ['Why is my target what it is?', 'This is too hard'] };
}

// How to do things in the app. Each row: [topic, pattern, route, button]. The wording lives in templates.js (howTo).
const HOW_TO = [
  // The verified mark and offering a food to everyone (SCIENCE.md Q1–Q8). First, so "is this entry correct" is not read as "edit".
  ['verified', /\b(verif\w*|check ?marks?|green checks?|ticks?|accura\w*|reliable|trust\w*|(share|offer|submit)\w* (a |my |this |the )?(own |custom |new )?(foods?|products?)|(shared|public|main) database|against (the |my )?(label|package))\b/, '/add', 'Open Add', ['Q1', 'Q8']],
  ['reminder', /\b(remind\w*|notifications?|alarms?|nudge|forget\w*|forgot)\b/, '/more/meals', 'Meals'],
  ['barcode', /\b(bar ?codes?|scan\w*|upc|qr)\b/, '/add', 'Open Add'],
  ['bodyCheckin', /\b(waist|tape measure|measurements?|body ?fat|photo check-?ins?|check-?in photos?|(body|progress|physique) (photos?|pictures?|pics?)|(photos?|pictures?) of (my ?self|me|my body))\b/, '/progress', 'Open Progress'],
  ['photo', /\b(photos?|pictures?|camera|snap|image)\b/, '/add', 'Open Add'],
  ['recipe', /\b(recipes?|home ?made|homecooked|home cooked|batch cook\w*|ingredients)\b/, '/more/foods', 'My foods and meals'],
  ['copy', /\b(copy|repeat|duplicate|same (as|thing|meal|breakfast|lunch|dinner)|again)\b/, '/today', 'Open Today'],
  ['savedMeal', /\b(save[ds]? (a |my |this |the )?meals?|saved meals?|meal templates?|favou?rites?|star)\b/, '/add', 'Open Add'],
  ['edit', /\b(edit|change|fix|correct|delete|remove|undo|wrong|mistake|typo)\b/, '/today', 'Open Today'],
  ['custom', /\b(create|make|add) (a |my |an )?(own |custom |new )?foods?\b|\b(custom foods?|my own foods?|not in the (database|list|search)|can'?t find|cannot find|missing food|is ?n'?t (there|listed))\b/, '/add', 'Open Add'],
  ['quick', /\b(quick ?add|just (the )?calories|only (the )?calories|without (a )?food|rough number)\b/, '/add', 'Open Add'],
  ['describe', /\b(describe|type (out )?what i ate|typing|free text|dictat\w*|voice|speak|say what)\b/, '/add', 'Open Add'],
  ['backup', /\b(back ?ups?|export\w*|download\w*|csv|spreadsheet|transfer|new phone|another (phone|device)|other device|sync|restore)\b/, '/more/data', 'Backup and data'],
  ['install', /\b(install|home ?screen|app store|play store|offline|download the app|on my phone)\b/, '/more/about', 'About'],
  ['weigh', /\b(weigh\w*|weight|scale)\b/, '/progress', 'Open Progress'],
  ['water', /\b(water|drinks?|hydration)\b/, '/today', 'Open Today'],
  ['steps', /\b(steps?|activity|walk\w*|active calories)\b/, '/today', 'Open Today'],
  ['notes', /\b(notes?|journal|diary entry|write (down|about)|reflect\w*)\b/, '/today', 'Open Today'],
  ['report', /\b(reports?|averages?|nutrition (summary|report)|breakdown|stats|statistics|charts?|graphs?)\b/, '/progress', 'Open Progress'],
  ['log', /\b(log|add|enter|record|track)\b/, '/add', 'Open Add'],
];

function howTo(env, ent, text) {
  const hit = HOW_TO.find(([, re]) => re.test(text));
  const numbers = numbersOn(env);
  if (!hit) return { parts: [fact('howTo', { topic: 'general', numbers }, ['J2', 'N17'])], actions: [nav('/add', 'Open Add'), nav('/more', 'Open More')], chips: ['How do I scan a barcode?', 'How do I save a meal?', 'How do I back up my data?'] };
  return { parts: [fact('howTo', { topic: hit[0], numbers }, hit[4] || ['J2', 'N17'])], actions: [nav(hit[2], hit[3])], chips: [] };
}

/** Higher days, refeed days, "calorie cycling": the engine's facts. The coach explains the option; it does not recommend it (I1, G5). */
function weekShapeInfo(env, ent, text) {
  const { state, d } = env;
  if (!numbersOn(env)) return { parts: [numbersOff(env)], actions: [], chips: [] };
  const refeed = /\b(refeeds?|re-feeds?|carb (up|load\w*)|high carb days?)\b/.test(text);
  const args = { safety: d.safety, phaseKind: d.plan.effectiveKind || d.phaseKind, profile: state.profile, mode: d.plan.mode, holiday: d.holiday };
  const off = shapeOff({ ...args, kind: refeed ? 'refeed' : 'flex' });
  const rows = d.shape ? weekRows(d.targets, d.shape) : [];
  const data = {
    asked: refeed ? 'refeed' : 'flex', off, on: !!d.shape, kind: d.shape ? d.shape.kind : null, highKcal: d.shape ? d.shape.highKcal : null, lowKcal: d.shape ? d.shape.lowKcal : null,
    highNames: rows.filter((r) => r.high).map((r) => r.name), averageKcal: d.targets.kcal, todayHigh: !!d.highDay, todayKcal: d.dayTargets.kcal,
  };
  return { parts: [fact('weekShape', data, ['I1', 'G5', 'S5', 'D1'])], actions: [nav('/more/goal', 'Shape of your week')], chips: ['Why is my target what it is?'] };
}

const HANDLERS = {
  greet: (env) => { const n = nextAction(env); return { parts: [fact('greet', { partOfDay: partOfDay(env.now), name: env.state.prefs.coach.name }, []), n.part], actions: n.actions, chips: ['How am I doing?', 'What should I eat?', 'What can you do?'] }; },
  thanks: () => ({ parts: [fact('thanks')], actions: [], chips: [] }),
  bye: () => ({ parts: [fact('bye')], actions: [], chips: [] }),
  help: () => ({ parts: [fact('help', {}, ['N2', 'N17'])], actions: [], chips: ['How am I doing today?', 'What should I eat?', 'I had 2 eggs and toast', 'Why is my target what it is?', 'What phase am I in?', 'Give me a habit'] }),
  identity: (env) => ({ parts: [fact('identity', { name: env.state.prefs.coach.name, cloud: cloudOn(env) }, ['N17', 'N2'])], actions: [], chips: ['What can you do?', 'Where is my data stored?'] }),
  status, left, eat_next: eatNext, plan_day: planDay, log_food: logFood, log_weight: logWeight, log_water: logWater,
  progress, scale_up: scaleUp, plateau, explain_calories: explainCalories, explain_protein: explainProtein, explain_tdee: explainTdee,
  phase: phaseInfo, diet_break: dietBreak, pace_faster: (env) => pace(env, true), pace_slower: (env) => pace(env, false),
  hunger, craving, lapse, eating_out: eatingOut, motivation, burden, weekend, activity, habit, timing, food_info: foodInfo,
  review: reviewInfo, consistency: consistencyInfo, maintenance, water, sleep_stress: sleepStress,
  evidence: () => ({ parts: [fact('evidence', {}, ['N5', 'N17'])], actions: [nav('/more/about', 'About and the science')], chips: ['Why is my target what it is?'] }),
  privacy: (env) => ({ parts: [fact('privacy', { cloud: cloudOn(env), backup: !!env.state.prefs.cloudBackup, account: !!env.signedIn }, ['N20', 'N6'])], actions: [nav('/more/data', 'Backup and data')], chips: [] }),
  settings, diet_myths: myths, weigh_freq: weighFreq, body_checkin: bodyCheckin, body_image: bodyImage, goal_time: goalTime,
  occasion, celebrate, unwell: unwellInfo, snacking, recap, support, eating_enough: eatingEnough, how_to: howTo, week_shape: weekShapeInfo,
  other: () => ({ parts: [fact('offTopic', {}, ['N17'])], actions: [], chips: ['How am I doing today?', 'What should I eat?', 'What can you do?'] }),
};

export const INTENT_LABELS = {
  status: 'How today is going', left: 'What is left today', eat_next: 'What to eat', plan_day: 'Plan my day', log_food: 'Log some food', log_weight: 'Log my weight', log_water: 'Log water',
  progress: 'My progress', scale_up: 'Why the scale went up', plateau: 'Why I am not losing', explain_calories: 'My calorie target', explain_protein: 'My protein target', explain_tdee: 'How much energy I use',
  phase: 'My plan and phases', diet_break: 'Diet breaks', pace_faster: 'Going faster', pace_slower: 'Making it easier', hunger: 'Feeling hungry', craving: 'A food I want', lapse: 'A day that went over',
  eating_out: 'Eating out', motivation: 'Staying motivated', burden: 'Making tracking lighter', weekend: 'Weekends', activity: 'Activity', habit: 'Habits', timing: 'When to eat', food_info: 'A food\'s nutrition',
  review: 'My weekly review', consistency: 'My consistency', maintenance: 'Keeping it off', water: 'Water', sleep_stress: 'Sleep and stress', evidence: 'The evidence', privacy: 'My data',
  settings: 'Changing a setting', diet_myths: 'A diet question', weigh_freq: 'Weighing', goal_time: 'Goals and timing', help: 'What I can do', identity: 'Who I am',
  occasion: 'A holiday or an occasion', celebrate: 'Some good news', unwell: 'Being unwell', snacking: 'Snacking', recap: 'What I ate', support: 'Other people',
  eating_enough: 'Am I eating enough', how_to: 'How to use the app', week_shape: 'Higher and lower days', body_checkin: 'Waist, body fat and photo check-ins', body_image: 'How I feel about my body',
};

/**
 * Facts for one turn.
 *   intent:   from coach/nlu.js (or null)
 *   ent:      { items, meal, day, weightKg, waterMl, quickKcal }
 *   env:      { state, d, today, now, text, plan, planAvailable, findFood(name), ownFoods() }
 */
export function respond(intent, ent, env) {
  const handler = HANDLERS[intent];
  if (!handler) return { parts: [fact('offTopic', {}, ['N17'])], actions: [], chips: ['What can you do?'], topic: 'other' };
  const out = handler(env, ent || {}, String(env.text || '').toLowerCase());
  return { ...out, topic: intent };
}

/** When the model is not sure: offer its two best guesses as choices. */
export function clarify(ranked) {
  const options = (ranked || []).map((r) => r.intent).filter((i) => INTENT_LABELS[i]).slice(0, 3);
  return { parts: [fact('clarify', { options: options.map((i) => INTENT_LABELS[i]) }, [])], actions: [], chips: options.map((i) => INTENT_LABELS[i]), topic: 'clarify', choices: options };
}

/**
 * The opening card of the Coach screen: where things stand and the next step.
 * What it leads with follows what the user said keeps them going (rule K2):
 * their own reason, their pledge, their partners, or the numbers.
 */
export function dailyBrief(env) {
  const s = status(env);
  const { state, d, today } = env;
  const first = lead(state, d.safety);
  let opener = null;
  if (first === 'why') opener = fact('briefWhy', { why: String(state.goal.why).trim() }, ['K8']);
  else if (first === 'pledge') {
    const p = (state.money.stakes || []).find((x) => x.status === 'active');
    const t = p ? tally(p, state, today) : null;
    if (t && t.thisWeek) opener = fact('briefPledge', { done: t.thisWeek.done, needed: t.thisWeek.needed, what: p.target }, ['K3']);
  } else if (first === 'partner') {
    const c = consistency(state.days, today);
    opener = fact('briefPartner', { logged: c.thisWeek.loggedDays }, ['K4']);
  }
  return { ...s, parts: opener ? [opener, ...s.parts] : s.parts, topic: 'status' };
}
