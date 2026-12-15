// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — nutrition periodization: the "mesocycles" of a diet. A plan
// is a sequence of phases, each with a job and an end:
//
//   baseline (2 weeks at maintenance, to learn the user's real energy use)
//   → loss (default 12 weeks, with a week at maintenance after every 6)
//   → maintenance (at least 4 weeks; default the longer of 8 weeks or half the loss phase)
//   → loss again only when weight has been stable and the user feels recovered
//   or gain (default 16 weeks, optional 2–6 week mini-cut), or recomposition.
//
// This module decides which phase is in force, when one ends and what comes
// next. Rule ids refer to docs/portion-daily/SCIENCE.md section G. Pure functions.

import { addDays, diffDays } from '../core/dates.js';
import { PHASE } from './constants.js';

export const PHASE_LABELS = {
  maintenance: 'Maintenance', loss: 'Fat loss', dietBreak: 'Diet break', gain: 'Muscle gain',
  miniCut: 'Mini-cut', recomp: 'Recomposition', habits: 'Habit building',
};

/** The name shown for a phase record: a baseline, a holiday and a stability spell have their own. */
export function phaseLabel(phase) {
  if (!phase) return '';
  if (phase.reason === 'baseline') return 'Baseline';
  if (phase.reason === 'stabilityFirst') return 'Stability first';
  if (phase.reason === 'holiday') return 'Holiday at maintenance';
  return PHASE_LABELS[phase.kind] || 'Maintenance';
}

const GOAL_KIND = { lose: 'loss', gain: 'gain', recomp: 'recomp', maintain: 'maintenance', habits: 'habits' };

let counter = 0;
function phaseId(kind, startDate) {
  counter += 1;
  return `${kind}-${startDate}-${counter}`;
}

/** Build a phase record. plannedWeeks null = open-ended. */
export function makePhase(kind, startDate, { plannedWeeks = null, reason = 'goal', resumeOf = null, startKg = null, plannedDays = null } = {}) {
  const phase = { id: phaseId(kind, startDate), kind, startDate, plannedWeeks, reason, resumeOf, startKg };
  if (Number.isFinite(plannedDays)) phase.plannedDays = plannedDays;   // a holiday is counted in days, not whole weeks
  return phase;
}

/** The phases a holiday at maintenance can interrupt (and that resume afterwards). */
export const HOLIDAY_FROM = ['loss', 'miniCut', 'recomp', 'gain'];

/**
 * Is a holiday window acceptable? Start today or later, end on or after the
 * start, at most PHASE.HOLIDAY_MAX_DAYS long. Returns { ok, days, reason }.
 * @science B7
 */
export function holidayWindow(start, end, today) {
  if (!start || !end || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return { ok: false, days: 0, reason: 'dates' };
  const days = diffDays(start, end) + 1;
  if (days < 1) return { ok: false, days, reason: 'order' };
  if (end < today) return { ok: false, days, reason: 'past' };
  if (days > PHASE.HOLIDAY_MAX_DAYS) return { ok: false, days, reason: 'long' };
  return { ok: true, days, reason: null };
}

/**
 * A holiday at maintenance: the plan holds at energy use from `startDate` to
 * `endDate` and the interrupted phase resumes afterwards with its remaining
 * weeks, exactly as after a diet break. No claim that it speeds anything up.
 * @science B7 G3
 */
export function holidayPhase(startDate, endDate, current, kg = null) {
  const days = Math.max(1, diffDays(startDate, endDate) + 1);
  return makePhase('dietBreak', startDate, { plannedWeeks: Math.ceil(days / 7), plannedDays: days, reason: 'holiday', resumeOf: current ? current.id : null, startKg: kg });
}

/** Default length in weeks for a phase kind (null = open-ended). @science G1 G3 G7 G9 */
export function defaultWeeks(kind, { afterLossWeeks = 0 } = {}) {
  if (kind === 'loss' || kind === 'recomp') return PHASE.LOSS_WEEKS[0];
  if (kind === 'gain') return PHASE.GAIN_WEEKS[0];
  if (kind === 'miniCut') return PHASE.MINICUT_WEEKS[0];
  if (kind === 'dietBreak') return PHASE.BREAK_WEEKS;
  if (kind === 'maintenance' && afterLossWeeks > 0) return Math.max(PHASE.MAINTENANCE_DEFAULT_WEEKS, Math.ceil(afterLossWeeks / 2));
  return null;
}

/** Allowed length range in weeks for a phase kind: [min, max] (max null = no limit). */
export function weeksRange(kind) {
  if (kind === 'loss' || kind === 'recomp') return [PHASE.LOSS_WEEKS[1], PHASE.LOSS_WEEKS[2]];
  if (kind === 'gain') return [PHASE.GAIN_WEEKS[1], PHASE.GAIN_WEEKS[2]];
  if (kind === 'miniCut') return [PHASE.MINICUT_WEEKS[1], PHASE.MINICUT_WEEKS[2]];
  if (kind === 'dietBreak') return [1, 2];
  return [PHASE.MAINTENANCE_MIN_WEEKS, null];
}

/**
 * The first phase of a new user: two weeks at estimated maintenance, logging
 * and weighing in. It supplies the data the first real energy estimate is
 * made from. Users who regained after earlier diets may choose eight weeks
 * ("stability first").
 * @science G10
 */
export function baselinePhase(startDate, { stabilityFirst = false, startKg = null } = {}) {
  return makePhase('maintenance', startDate, {
    plannedWeeks: stabilityFirst ? PHASE.STABILITY_FIRST_WEEKS : PHASE.BASELINE_DAYS / 7,
    reason: stabilityFirst ? 'stabilityFirst' : 'baseline', startKg,
  });
}

/** The phase a goal asks for once the baseline is done. */
export function goalPhase(goalType, startDate, { startKg = null } = {}) {
  const kind = GOAL_KIND[goalType] || 'maintenance';
  return makePhase(kind, startDate, { plannedWeeks: defaultWeeks(kind), reason: 'goal', startKg });
}

/** Whole weeks and days into a phase on `today`: { day (1-based), week (1-based), daysLeft, weeksLeft, over }. */
export function progressOf(phase, today) {
  const day = Math.max(1, diffDays(phase.startDate, today) + 1);
  const week = Math.ceil(day / 7);
  const total = Number.isFinite(phase.plannedDays) ? phase.plannedDays : Number.isFinite(phase.plannedWeeks) ? phase.plannedWeeks * 7 : null;
  const daysLeft = total === null ? null : total - day + 1;
  return { day, week, daysLeft, weeksLeft: daysLeft === null ? null : Math.max(0, Math.ceil(daysLeft / 7)), over: daysLeft !== null && daysLeft <= 0 };
}

/**
 * Weeks spent in an energy deficit in the current run of dieting: the loss
 * phases since the last proper maintenance phase, break weeks not counted.
 * @science G1
 */
export function deficitWeeks(history, current, today) {
  let days = 0;
  const all = [...(history || []), current].filter(Boolean);
  for (let i = all.length - 1; i >= 0; i--) {
    const p = all[i];
    if (p.kind === 'loss' || p.kind === 'miniCut') {
      const end = p === current ? today : (p.endDate || today);
      days += Math.max(0, diffDays(p.startDate, end)); // whole days completed: today is not over yet
    } else if (p.kind === 'dietBreak') {
      continue;
    } else {
      break; // a maintenance, gain or baseline phase ends the run
    }
  }
  return Math.floor(days / 7);
}

/** Weeks of deficit since the last diet break (or since the run began). @science G3 */
export function weeksSinceBreak(history, current, today) {
  let days = 0;
  const all = [...(history || []), current].filter(Boolean);
  for (let i = all.length - 1; i >= 0; i--) {
    const p = all[i];
    if (p.kind !== 'loss' && p.kind !== 'miniCut') break;
    const end = p === current ? today : (p.endDate || today);
    days += Math.max(0, diffDays(p.startDate, end)); // whole days completed: today is not over yet
  }
  return Math.floor(days / 7);
}

/**
 * Should the current phase end, and why? Checked in order; the first that
 * applies is returned. `facts`:
 *   kg:            trend weight now
 *   goal:          state.goal
 *   safety:        safety.evaluate(...) result
 *   fatigueWeeks:  the last weekly fatigue scores, newest last (1–5, or null when not rated)
 *   adherenceWeeks: the last weekly logged-day shares, newest last (0–1)
 *   waistChangePct: change in waist since phase start, % (gain phases), or null
 *   gainRateRatio: observed / target rate over the last 4 weeks (gain phases), or null
 * Returns { rule, code, message } or null.
 * @science G1 G2 G9
 */
export function endTrigger(phase, history, today, facts = {}) {
  const { kg = null, goal = {}, safety = null, fatigueWeeks = [], adherenceWeeks = [], waistChangePct = null, gainRateRatio = null } = facts;
  const prog = progressOf(phase, today);
  const out = (rule, code, message) => ({ rule, code, message });
  const deficit = phase.kind === 'loss' || phase.kind === 'miniCut' || phase.kind === 'recomp';

  if (deficit && safety && safety.allow && safety.allow.deficit === false) {
    return out('D', 'safety', 'A safety check has paused the deficit, so this phase ends and you move to maintenance.');
  }
  if (phase.kind === 'loss' || phase.kind === 'miniCut') {
    if (Number.isFinite(goal.targetWeightKg) && Number.isFinite(kg) && kg <= goal.targetWeightKg) {
      return out('G2', 'goalReached', 'You have reached your goal weight. The next job is to hold it: a maintenance phase starts now.');
    }
    if (Number.isFinite(phase.startKg) && Number.isFinite(kg) && phase.startKg > 0 && ((phase.startKg - kg) / phase.startKg) * 100 >= PHASE.LOSS_MAX_PCT) {
      return out('G2', 'tenPercent', 'You have lost 10% of your starting weight in this phase. That is the point to bank it with a maintenance phase before going further.');
    }
    if (deficitWeeks(history, phase, today) >= PHASE.LOSS_HARD_STOP_WEEKS) {
      return out('G1', 'hardStop', 'You have spent 24 weeks in a deficit. A maintenance phase is due before any more dieting.');
    }
    const lastTwo = (list) => list.slice(-2);
    const f = lastTwo(fatigueWeeks);
    if (f.length === 2 && f.every((x) => Number.isFinite(x) && x >= 4)) {
      return out('G2', 'fatigue', 'Hunger, energy, sleep and mood have been rough for two weeks running. Time for maintenance: recovery is part of the plan, not a detour.');
    }
    const a = lastTwo(adherenceWeeks);
    if (a.length === 2 && a.every((x) => Number.isFinite(x) && x < 0.5)) {
      return out('G2', 'adherence', 'Logging has dropped under half the days for two weeks. A spell at maintenance takes the pressure off; the loss phase will keep.');
    }
  }
  if (phase.kind === 'gain') {
    if (Number.isFinite(waistChangePct) && waistChangePct > 5) return out('G9', 'waist', 'Your waist has grown more than 5% since this phase began, a sign the gain is turning to fat. Time to hold at maintenance or run a short mini-cut.');
    if (Number.isFinite(gainRateRatio) && gainRateRatio > 2) return out('G9', 'tooFast', 'You have been gaining at more than twice the planned pace for four weeks even after adjustments. Ending the gain phase here keeps it lean.');
  }
  if (prog.over) {
    if (phase.reason === 'baseline' || phase.reason === 'stabilityFirst') return out('G10', 'baselineDone', 'Your baseline weeks are done. The app now has your own numbers to work from.');
    if (phase.kind === 'dietBreak' && phase.reason === 'holiday') return out('B7', 'breakDone', 'Your holiday at maintenance is over, and the plan picks up where it left off. Nothing needs paying back. The app checks in with you in two weeks.');
    if (phase.kind === 'dietBreak') return out('G3', 'breakDone', 'Your break at maintenance is over. Expect the scale to dip a little as water settles; the plan picks up where it left off.');
    if (phase.kind === 'maintenance') return null; // maintenance never ends by itself
    return out(phase.kind === 'gain' ? 'G9' : 'G1', 'planned', `You have completed the ${phase.plannedWeeks} weeks planned for this phase.`);
  }
  return null;
}

/**
 * Is a diet break due? After every six weeks of deficit, in loss phases
 * planned for twelve weeks or more, unless the phase is about to end anyway.
 * @science G3
 */
export function breakDue(phase, history, today, { enabled = true } = {}) {
  if (!enabled || phase.kind !== 'loss') return false;
  if (!(phase.plannedWeeks >= 12) && !(deficitWeeks(history, phase, today) >= PHASE.BREAK_EVERY_WEEKS * 2)) return false;
  const since = weeksSinceBreak(history, phase, today);
  const prog = progressOf(phase, today);
  return since >= PHASE.BREAK_EVERY_WEEKS && (prog.weeksLeft === null || prog.weeksLeft > 1);
}

/**
 * May a new loss phase start? Only after at least four weeks of maintenance
 * with a stable trend and a recovered fatigue score.
 *   maintenanceWeeks: weeks in the current maintenance phase
 *   stableWeeks:      consecutive weeks with |trend rate| under 0.15 %/week
 *   fatigue:          latest weekly fatigue score (1–5) or null
 * Returns { ok, reasons: [text] }.
 * @science G7
 */
export function canStartLoss({ maintenanceWeeks, stableWeeks, fatigue }) {
  const reasons = [];
  if (!(maintenanceWeeks >= PHASE.MAINTENANCE_MIN_WEEKS)) reasons.push(`at least ${PHASE.MAINTENANCE_MIN_WEEKS} weeks at maintenance (you are in week ${Math.max(1, Math.floor(maintenanceWeeks || 0) + 1)})`);
  if (!(stableWeeks >= 4)) reasons.push('a steady weight trend for four weeks');
  if (Number.isFinite(fatigue) && fatigue > 2.5) reasons.push('hunger, energy and mood back to normal');
  return { ok: reasons.length === 0, reasons };
}

/**
 * What should happen to the plan today? Returns the transition to make, or
 * null. `auto` transitions are applied by the app at once (they are the plan
 * running as designed, or a safety action); the others are offered to the
 * user in the weekly review.
 *   { auto, end: { rule, code, message } | null, next: phase, offer?: 'dietBreak' | 'newLoss' }
 * @science G1 G2 G3 G4 G6 G7 G9 G10 L1
 */
export function nextTransition(state, today, facts = {}) {
  const plan = state.plan || {};
  const phase = plan.phase;
  const history = plan.phaseHistory || [];
  const goal = state.goal || {};
  const kg = Number.isFinite(facts.kg) ? facts.kg : null;
  if (!phase) {
    const start = goal.startDate && goal.startDate <= today ? goal.startDate : today;
    return { auto: true, end: null, next: baselinePhase(start, { stabilityFirst: !!goal.stabilityFirst, startKg: kg }) };
  }
  const trigger = endTrigger(phase, history, today, { ...facts, goal });
  if (trigger) {
    let next;
    if (trigger.code === 'baselineDone') next = goalPhase(goal.type, today, { startKg: kg });
    else if (trigger.code === 'breakDone') {
      // Resume the loss phase the break interrupted, with its remaining weeks.
      const resumed = [...history].reverse().find((p) => p.id === phase.resumeOf);
      const used = resumed ? Math.floor((diffDays(resumed.startDate, resumed.endDate || today)) / 7) : 0;
      // A diet break only ever interrupts a loss phase; a holiday can also interrupt a mini-cut, a recomposition or a gain phase.
      const kind = resumed && HOLIDAY_FROM.includes(resumed.kind) ? resumed.kind : 'loss';
      const left = resumed && Number.isFinite(resumed.plannedWeeks) ? Math.max(1, resumed.plannedWeeks - used) : (kind === 'loss' ? PHASE.BREAK_EVERY_WEEKS : defaultWeeks(kind));
      next = makePhase(kind, today, { plannedWeeks: left, reason: 'resume', startKg: resumed ? resumed.startKg : kg });
    } else if (phase.kind === 'loss' || phase.kind === 'recomp') {
      const weeks = deficitWeeks(history, phase, today);
      next = makePhase('maintenance', today, { plannedWeeks: defaultWeeks('maintenance', { afterLossWeeks: weeks }), reason: trigger.code === 'safety' ? 'safety' : 'afterLoss', startKg: kg });
    } else if (phase.kind === 'miniCut') {
      next = makePhase('gain', today, { plannedWeeks: defaultWeeks('gain'), reason: 'resume', startKg: kg });
    } else {
      next = makePhase('maintenance', today, { plannedWeeks: null, reason: phase.kind === 'gain' ? 'afterGain' : 'user', startKg: kg });
    }
    return { auto: true, end: trigger, next };
  }
  if (breakDue(phase, history, today, { enabled: plan.dietBreaks !== false })) {
    return { auto: false, offer: 'dietBreak', end: { rule: 'G3', code: 'breakDue', message: 'You have dieted for six weeks. A week at maintenance now does not cost you progress, often eases hunger, and makes the next stretch easier to stick to.' }, next: makePhase('dietBreak', today, { plannedWeeks: PHASE.BREAK_WEEKS, reason: 'break', resumeOf: phase.id, startKg: kg }) };
  }
  if (phase.kind === 'maintenance' && goal.type === 'lose' && phase.reason !== 'baseline' && phase.reason !== 'stabilityFirst') {
    const reached = Number.isFinite(goal.targetWeightKg) && Number.isFinite(kg) && kg <= goal.targetWeightKg;
    const ready = canStartLoss({ maintenanceWeeks: (diffDays(phase.startDate, today) + 1) / 7 - 1e-9, stableWeeks: facts.stableWeeks, fatigue: (facts.fatigueWeeks || []).slice(-1)[0] });
    const plannedDone = Number.isFinite(phase.plannedWeeks) ? progressOf(phase, today).over : false;
    if (!reached && ready.ok && plannedDone && safetyAllowsDeficit(facts.safety)) {
      return { auto: false, offer: 'newLoss', end: { rule: 'G7', code: 'readyForLoss', message: 'Your weight has held steady and you have had a proper break from dieting. If you want to, you can start another loss phase.' }, next: makePhase('loss', today, { plannedWeeks: defaultWeeks('loss'), reason: 'goal', startKg: kg }) };
    }
  }
  return null;
}

function safetyAllowsDeficit(safety) {
  return !safety || !safety.allow || safety.allow.deficit !== false;
}

/** Apply a transition to the plan (mutates `plan`): close the current phase and start the next. */
export function applyTransition(plan, transition, today) {
  if (plan.phase) {
    plan.phaseHistory = plan.phaseHistory || [];
    plan.phaseHistory.push({ ...plan.phase, endDate: today, endReason: transition.end ? transition.end.code : 'user' });
    if (plan.phaseHistory.length > 60) plan.phaseHistory = plan.phaseHistory.slice(-60);
  }
  // Ids are set here, from the plan's own history, so they are unique and repeatable.
  plan.phase = { ...transition.next, id: `${transition.next.kind}-${today}-${(plan.phaseHistory || []).length}` };
  return plan;
}

/**
 * The road ahead, for the plan screen: the current phase and what is expected
 * to follow it. Dates are estimates and are labeled as such by the UI.
 * Returns [{ kind, label, startDate, weeks, status: 'done' | 'now' | 'next', note }].
 * @science G1 G3 G7
 */
export function timeline(state, today) {
  const plan = state.plan || {};
  const out = [];
  for (const p of (plan.phaseHistory || []).slice(-4)) {
    out.push({ kind: p.kind, label: phaseLabel(p), startDate: p.startDate, weeks: Math.max(1, Math.round(diffDays(p.startDate, p.endDate || today) / 7)), status: 'done', note: '' });
  }
  const phase = plan.phase;
  if (!phase) return out;
  const prog = progressOf(phase, today);
  out.push({ kind: phase.kind, label: phaseLabel(phase), startDate: phase.startDate, weeks: phase.plannedWeeks, status: 'now',
    note: Number.isFinite(phase.plannedDays) ? `Day ${Math.min(prog.day, phase.plannedDays)} of ${phase.plannedDays}`
      : Number.isFinite(phase.plannedWeeks) ? `Week ${Math.min(prog.week, phase.plannedWeeks)} of ${phase.plannedWeeks}` : `Week ${prog.week}` });
  const end = Number.isFinite(phase.plannedDays) ? addDays(phase.startDate, phase.plannedDays) : Number.isFinite(phase.plannedWeeks) ? addDays(phase.startDate, phase.plannedWeeks * 7) : null;
  const goalType = (state.goal || {}).type;
  if (phase.reason === 'baseline' || phase.reason === 'stabilityFirst') {
    const kind = GOAL_KIND[goalType] || 'maintenance';
    out.push({ kind, label: PHASE_LABELS[kind], startDate: end, weeks: defaultWeeks(kind), status: 'next', note: kind === 'loss' ? 'With a week at maintenance after every six' : '' });
  } else if (phase.kind === 'loss' || phase.kind === 'recomp') {
    const weeks = defaultWeeks('maintenance', { afterLossWeeks: deficitWeeks(plan.phaseHistory, phase, end || today) });
    out.push({ kind: 'maintenance', label: 'Maintenance', startDate: end, weeks, status: 'next', note: 'Holding the new weight is part of the plan' });
  } else if (phase.kind === 'dietBreak') {
    const back = (plan.phaseHistory || []).find((p) => p.id === phase.resumeOf);
    const kind = back && HOLIDAY_FROM.includes(back.kind) ? back.kind : 'loss';
    out.push({ kind, label: `${PHASE_LABELS[kind]} resumes`, startDate: end, weeks: null, status: 'next', note: '' });
  } else if (phase.kind === 'gain') {
    out.push({ kind: 'maintenance', label: 'Maintenance', startDate: end, weeks: null, status: 'next', note: 'Or a short mini-cut, if you choose' });
  }
  return out;
}
