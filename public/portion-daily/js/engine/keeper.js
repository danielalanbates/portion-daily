// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the keeper: once a day (and after any change) it runs the
// parts of the plan that should not wait for the user to open a screen.
//
//   1. safety monitors  → pause the deficit or enter ED-safe mode (rules D6, S10)
//   2. phases           → start the baseline, move on when a phase ends, offer a diet break (section G)
//   3. targets          → commit a calorie figure and hold it until the weekly review (H1, H4)
//   4. weekly review    → work out this week's decision for the user to see (section H)
//
// tick() mutates the state it is given (the app calls it inside store.update)
// and returns the events that happened, so the UI can tell the user what
// changed and why. It is deterministic: same state and day, same result.

import { addDays, diffDays, lastDays, startOfWeek, weekdayOf } from '../core/dates.js';
import { PHASE, REVIEW, SAFETY, TREND } from './constants.js';
import { deriveNow, signatureOf } from './derive.js';
import { nextTransition, applyTransition, progressOf, makePhase, PHASE_LABELS, phaseLabel, holidayPhase, holidayWindow, HOLIDAY_FROM } from './phases.js';
import { monitor, startPause, enterEdSafe, floorFor } from './safety.js';
import { decide, reviewDue, weeksTooFast, fatigueScore } from './review.js';
import { adherence, intakeSeries, isLoggedDay } from './insights.js';
import { trendOn, weighInCoverage } from './trend.js';
import { entryTotals } from './nutrition.js';
import { keepPledges } from './money.js';
import { weightOut, round } from './units.js';
import { bodyRows, waistChangePct } from './body.js';

/** Percent change of the trend over each of the last `weeks` weeks, oldest first; null where there is no trend. */
export function weeklyRates(series, today, weeks = 4) {
  const out = [];
  for (let k = weeks; k >= 1; k--) {
    const a = trendOn(series, addDays(today, -7 * k));
    const b = trendOn(series, addDays(today, -7 * (k - 1)));
    out.push(a && b ? Math.round(((b - a) / a) * 10000) / 100 : null);
  }
  return out;
}

/** The facts the phase rules and the review need about the last few weeks. */
export function weeklyFacts(state, today, series) {
  const rates = weeklyRates(series, today, 4);
  let stableWeeks = 0;
  for (let i = rates.length - 1; i >= 0; i--) {
    if (rates[i] !== null && Math.abs(rates[i]) < PHASE.STABLE_RATE_PCT) stableWeeks += 1; else break;
  }
  const thisWeek = startOfWeek(today, 1);
  const adherenceWeeks = [2, 1].map((k) => {
    const start = addDays(thisWeek, -7 * k);
    let n = 0;
    for (let i = 0; i < 7; i++) if (isLoggedDay(state.days[addDays(start, i)])) n += 1;
    return n / 7;
  });
  // Weeks from before the user started are not evidence of poor logging.
  const begun = state.goal && state.goal.startDate ? state.goal.startDate : null;
  const counted = adherenceWeeks.filter((_, i) => !begun || addDays(thisWeek, -7 * (2 - i)) >= begun);
  const fatigueWeeks = (state.plan.reviews || []).slice(-3).map((r) => (r && Number.isFinite(r.fatigue) ? r.fatigue : null)).filter((x) => x !== null);
  // G9: in a gain phase, a tape-measured waist that has grown since the phase began (only for people who log one).
  const phase = state.plan.phase;
  const waist = phase && phase.startDate ? waistChangePct(bodyRows(state), phase.startDate, today) : null;
  return { weeklyRatesPct: rates.filter((r) => r !== null), stableWeeks, adherenceWeeks: counted, fatigueWeeks, waistChangePct: waist };
}

function alcoholKcal(day) {
  let g = 0;
  for (const e of (day && day.entries) || []) g += entryTotals(e).alcohol || 0;
  return g * 7;
}

function notice(state, today, kind, text, rule) {
  state.plan.notices = Array.isArray(state.plan.notices) ? state.plan.notices : [];
  state.plan.notices.push({ id: `${today}-${state.plan.notices.length}`, date: today, kind, text, rule });
  if (state.plan.notices.length > 20) state.plan.notices = state.plan.notices.slice(-20);
}

/**
 * Build this week's review for the user: the numbers, and the decision the
 * rules reach. Nothing is changed here; applyReview() does that.
 */
export function buildReview(state, today, d = deriveNow(state, today)) {
  const plan = state.plan;
  const phase = plan.phase;
  const facts = weeklyFacts(state, today, d.series);
  const yesterday = addDays(today, -1);
  const days14 = lastDays(yesterday, 14);
  const adh = adherence(state.days, days14, d.targets);
  const cover = weighInCoverage(state.weights, yesterday, { weeks: 2 });
  const window = state.profile.cycle ? REVIEW.PLATEAU_DAYS_CYCLE : REVIEW.PLATEAU_DAYS;
  const from = trendOn(d.series, addDays(today, -window));
  const to = trendOn(d.series, today);
  const change21Pct = from && to ? Math.round(((to - from) / from) * 10000) / 100 : null;
  const pct14 = d.rate.ok ? d.rate.pctPerWeek : null;
  const t28from = trendOn(d.series, addDays(today, -28));
  const pct28 = t28from && to ? Math.round((((to - t28from) / t28from) * 100 / 4) * 100) / 100 : null;
  const plannedRate = d.plan.rate ? d.plan.rate.pct : 0;
  const lastChange = plan.committed && plan.committed.lastChangeDay ? plan.committed.lastChangeDay : null;
  const floor = floorFor(state.profile, d.kg || 0).kcal;
  const decision = decide({
    phase, today,
    target: { kcal: d.targets.kcal, ratePct: plannedRate },
    candidateKcal: d.candidate.targets.kcal,
    floorKcal: floor,
    rate: { pct14, pct28, weeksTooFast: weeksTooFast(facts.weeklyRatesPct, plannedRate), change21Pct },
    adherence: { loggedShare: adh.loggedShare, withinBand: adh.withinBand, weighInsOk: cover.enough },
    lastChangeDay: lastChange,
    flags: { auditDone: !!(plan.audit && plan.audit.phaseId === (phase && phase.id)), stepsDropped: false, breakAvailable: plan.dietBreaks !== false && phase.kind === 'loss', cycle: !!state.profile.cycle },
  });
  return {
    date: today, phaseId: phase.id, phaseKind: phase.kind, week: progressOf(phase, today).week,
    stats: {
      trendKg: to, ratePct: pct14, plannedRatePct: plannedRate, change21Pct,
      loggedDays: adh.loggedDays, days: adh.days, meanKcal: adh.meanKcal, meanVsTargetPct: adh.meanVsTargetPct,
      proteinMetDays: adh.proteinMetDays, weighInsOk: cover.enough, targetKcal: d.targets.kcal, tdeeKcal: d.tdee.kcal,
    },
    decision, fatigue: null, applied: false,
  };
}

/**
 * Record the weekly review and apply its decision.
 *   ratings: { hunger, energy, sleep, mood, training } each 1–5, or null
 *   accept:  false keeps the current calories even when the review proposes a change
 */
export function applyReview(state, today, { ratings = null, accept = true } = {}) {
  const plan = state.plan;
  const review = plan.pendingReview;
  if (!review) return null;
  review.fatigue = fatigueScore(ratings);
  review.ratings = ratings;
  const changes = review.decision.action === 'raise' || review.decision.action === 'lower';
  review.applied = !!(changes && accept);
  if (review.applied && plan.committed) {
    plan.committed.kcal = review.decision.toKcal;
    plan.committed.lastChangeDay = today;
  }
  if (review.decision.action === 'audit') plan.audit = { phaseId: review.phaseId, since: today };
  plan.reviews = [...(plan.reviews || []), review].slice(-60);
  plan.pendingReview = null;
  return review;
}

/** Accept the standing offer (a diet break, or a new loss phase). */
export function acceptOffer(state, today) {
  const d = deriveNow(state, today);
  const t = nextTransition(state, today, { kg: d.kg, safety: d.safety, ...weeklyFacts(state, today, d.series) });
  if (!t || t.auto || !state.plan.offer || t.offer !== state.plan.offer.kind) return false;
  applyTransition(state.plan, t, today);
  state.plan.offer = null;
  state.plan.committed = null;
  return true;
}

/**
 * Set a holiday at maintenance (rule B7). Nothing changes until the first day;
 * the daily upkeep then holds the plan at energy use and resumes the phase
 * afterwards. Returns { ok, days, reason }.
 */
export function setHoliday(state, today, { start, end, label = '' }) {
  const w = holidayWindow(start, end, today);
  if (!w.ok) return w;
  state.plan.holiday = { start: start < today ? today : start, end, label: String(label || '').slice(0, 40), startKg: null };
  return w;
}

/** End a holiday now (or cancel one that has not begun). The interrupted phase resumes at the next upkeep. */
export function endHoliday(state, today) {
  const plan = state.plan;
  const hol = plan.holiday;
  if (!hol) return false;
  if (today < hol.start) { plan.holiday = null; return true; }
  hol.end = addDays(today, -1);
  if (plan.phase && plan.phase.reason === 'holiday') plan.phase.plannedDays = Math.max(0, diffDays(plan.phase.startDate, today));
  return true;
}

/** The holiday in force or scheduled: { start, end, label, active, upcoming, daysLeft, daysUntil } or null. */
export function holidayStatus(state, today) {
  const hol = state.plan && state.plan.holiday;
  if (!hol || !hol.start || !hol.end || today > hol.end) return null;
  const active = today >= hol.start;
  return { start: hol.start, end: hol.end, label: hol.label || '', active, upcoming: !active, daysLeft: active ? diffDays(today, hol.end) + 1 : null, daysUntil: active ? 0 : diffDays(today, hol.start) };
}

/** The holiday upkeep: start the window, close it, and check in two weeks later. @science B7 */
function keepHoliday(state, today, d, events) {
  const plan = state.plan;
  const hol = plan.holiday;
  if (hol && hol.start && hol.end) {
    const active = !!plan.phase && plan.phase.reason === 'holiday';
    if (today > hol.end) {
      if (!active) {
        plan.holidayCheck = { due: addDays(hol.end, PHASE.HOLIDAY_CHECKIN_DAYS), end: hol.end, startKg: Number.isFinite(hol.startKg) ? hol.startKg : null };
        plan.holiday = null;
      }
    } else if (today >= hol.start && !active) {
      // The trend weight going in is kept once, for the check-in afterwards.
      if (!Number.isFinite(hol.startKg)) hol.startKg = Number.isFinite(d.kg) ? d.kg : null;
      // A baseline that ends during the holiday hands over to a loss or gain phase: the holiday takes that over too.
      if (plan.phase && HOLIDAY_FROM.includes(plan.phase.kind)) {
        const from = plan.phase.kind;
        applyTransition(plan, { auto: true, end: { rule: 'B7', code: 'holiday', message: '' }, next: holidayPhase(today, hol.end, plan.phase, d.kg) }, today);
        plan.offer = null;
        plan.committed = null;
        plan.pendingReview = null;
        events.push({ type: 'phase', from, to: 'dietBreak', reason: 'holiday' });
        const days = diffDays(today, hol.end) + 1;
        notice(state, today, 'phase', `Your holiday at maintenance has begun: ${days} ${days === 1 ? 'day' : 'days'} at the energy you use, then ${PHASE_LABELS[from].toLowerCase()} resumes where it left off. Log what you can; an estimate is enough.`, 'B7');
      }
    }
  }
  const check = plan.holidayCheck;
  if (check && check.due && today >= check.due) {
    if (diffDays(check.due, today) <= 30) {
      const showWeight = d.safety.allow.targets !== false && d.safety.allow.weightTargets !== false && d.safety.allow.weighIn !== false && d.safety.mode !== 'edSafe';
      const delta = showWeight && Number.isFinite(check.startKg) && d.latestWeight && d.latestWeight.date > check.end ? d.latestWeight.trend - check.startKg : null;
      const unit = state.profile.units.weight === 'kg' ? 'kg' : 'lb';
      const amount = delta === null ? null : `${round(Math.abs(weightOut(delta, unit)), 1)} ${unit}`;
      const text = delta === null
        ? 'Holiday check-in: two weeks on, how are your usual meals and your logging going? The plan carries on as it was, and nothing from the holiday needs paying back.'
        : delta >= 0.3 ? `Holiday check-in: two weeks on, your trend is ${amount} above where it was before the holiday. Part of that is water and food volume. Nothing needs paying back: the plan carries on as it was.`
          : delta <= -0.3 ? `Holiday check-in: two weeks on, your trend is ${amount} below where it was before the holiday. The plan carries on as it was.`
            : 'Holiday check-in: two weeks on, your trend is about where it was before the holiday. The plan carries on as it was.';
      notice(state, today, 'holiday', text, 'B7');
      events.push({ type: 'holidayCheck' });
    }
    plan.holidayCheck = null;
  }
}

/** The safety triggers that fire today (engine/safety.js monitor), from the data on this device. */
export function triggersNow(state, today, d = deriveNow(state, today)) {
  const facts = weeklyFacts(state, today, d.series);
  const phase = state.plan.phase;
  const last7 = lastDays(addDays(today, -1), 7);
  const intake = intakeSeries(state.days, last7).map((r) => ({ ...r, alcoholKcal: alcoholKcal(state.days[r.date]) }));
  const last3 = state.weights.slice(-3);
  const last3Recent = last3.length === 3 && diffDays(last3[0].date, today) <= 6;
  return monitor({
    state, today, bmi: d.safety.bmi, weeklyRates: facts.weeklyRatesPct,
    dayInPhase: phase ? progressOf(phase, today).day : null,
    intakeLast7: intake, floorKcal: d.kg ? floorFor(state.profile, d.kg).kcal : null,
    last3MeanKg: last3Recent ? last3.reduce((sum, w) => sum + w.kg, 0) / 3 : null,
    phaseStartKg: phase && ['loss', 'miniCut', 'recomp'].includes(phase.kind) ? phase.startKg : null,
    flags: state.safetyFlags,
  });
}

/**
 * Run the daily upkeep. Mutates `state`. Returns [{ type, ... }]:
 *   { type: 'edSafe' } | { type: 'pause', codes } | { type: 'askLog' } | { type: 'prescriber' }
 *   { type: 'phase', from, to, reason } | { type: 'offer', kind } | { type: 'targets', kcal } | { type: 'review' }
 */
export function tick(state, today) {
  const events = [];
  if (!state.meta || !state.meta.onboardedAt) return events;
  const plan = state.plan;
  const sc = state.profile.screen;
  let d = deriveNow(state, today);
  // ED-safe mode (a past diagnosis, S9) is latched the first time the verdict says so, so that
  // answering the questions again cannot switch it off. A positive screen alone is extra care
  // (S9a) and is not latched: answering again with fewer than two "yes" lifts it.
  if (d.safety.mode === 'edSafe' && !(sc.edSafe && sc.edSafe.since)) {
    enterEdSafe(sc, today, sc.edHistory ? 'history' : 'scoff');
    if (sc.fromChat && sc.fromChat.edHistory && sc.edSafe) sc.edSafe.source = 'chat';
    events.push({ type: 'edSafe' });
  }
  if (['unscreened', 'minor', 'unavailable'].includes(d.safety.mode)) { plan.committed = null; plan.pendingReview = null; plan.offer = null; return events; }

  // ---- 1. safety monitors ----
  if (d.safety.mode !== 'edSafe') {
    const triggers = triggersNow(state, today, d);
    // The monitors run in every phase and with hand-entered targets too (D6: "active from the
    // first day of use in every phase"). The only thing a deficit decides is the wording.
    if (triggers.some((t) => t.action === 'edSafe')) {
      enterEdSafe(sc, today, 'compensatory');
      // Where the only evidence is something typed in the coach chat, the user may correct a
      // misunderstanding in More → Health check (rule N11); a flag from anywhere else is final.
      const comp = (state.safetyFlags || []).filter((f) => ['purging', 'laxatives', 'diuretics', 'dietPills'].includes(f.code) && diffDays(f.date, today) <= 6);
      if (sc.edSafe && comp.length && comp.every((f) => f.source === 'chat')) sc.edSafe.source = 'chat';
      events.push({ type: 'edSafe' });
    } else {
      const pauses = triggers.filter((t) => t.action === 'pause');
      // Rate and intake triggers matter while a deficit is running; the others always do.
      const relevant = pauses;
      const ask = triggers.find((t) => t.action === 'askLog');
      const check = sc.logCheck;
      let pauseCodes = relevant.map((t) => t.code);
      if (ask) {
        if (!check || diffDays(check.askedAt, today) > 7) { sc.logCheck = { askedAt: today, answer: null }; events.push({ type: 'askLog', message: ask.message }); }
        else if (check.answer === 'complete' || (check.answer === null && diffDays(check.askedAt, today) >= 2)) pauseCodes.push('lowIntake');
      }
      if (pauseCodes.length && !(sc.paused && sc.paused.since)) {
        const chatCodes = { redFlag: 'redFlag', longFast: 'fast24' };
        const recentFlags = (state.safetyFlags || []).filter((f) => diffDays(f.date, today) <= 6);
        const fromChat = pauseCodes.every((c) => chatCodes[c] && recentFlags.some((f) => f.code === chatCodes[c]) && recentFlags.filter((f) => f.code === chatCodes[c]).every((f) => f.source === 'chat'));
        const earlierFromChat = (sc.pauses || []).filter((p) => p !== today).every((p) => (sc.pausesFromChat || []).includes(p));
        const outcome = startPause(sc, today, pauseCodes);
        if (fromChat) sc.pausesFromChat = [...new Set([...(sc.pausesFromChat || []), today])].slice(-10);
        // A second pause switches the numbers off. When both came only from chat messages, the
        // user can still correct a misunderstanding in More → Health check (N11).
        if (outcome === 'guarded' && sc.edSafe && fromChat && earlierFromChat) sc.edSafe.source = 'chat';
        if (sc.paused) {
          sc.paused.messages = triggers.filter((t) => pauseCodes.includes(t.code)).map((t) => t.message);
          if (fromChat) sc.paused.source = 'chat';
        }
        events.push({ type: 'pause', codes: pauseCodes });
        const why = relevant.concat(ask && pauseCodes.includes('lowIntake') ? [ask] : []).map((t) => t.message).join(' ');
        notice(state, today, 'safety', outcome === 'guarded'
          ? `The app has paused your deficit and moved you to maintenance: ${why} This is the second pause in three months, so extra care stays on afterwards (a gentle pace and a higher calorie minimum). Your doctor can help if food or weight feels hard right now.`
          : `The app has paused your deficit and moved you to maintenance: ${why}`, 'S10');
      }
      const rx = triggers.find((t) => t.action === 'prescriber');
      if (rx && (!sc.prescriberNoticeAt || diffDays(sc.prescriberNoticeAt, today) >= 7)) {
        sc.prescriberNoticeAt = today;
        notice(state, today, 'safety', rx.message, rx.rule);
        events.push({ type: 'prescriber' });
      }
    }
    if (events.length) d = deriveNow(state, today);
  }
  if (d.safety.mode === 'edSafe') {
    // No targets of any kind in ED-safe mode (S9): a deficit or surplus phase ends here, quietly.
    if (plan.phase && ['loss', 'miniCut', 'recomp', 'gain', 'dietBreak'].includes(plan.phase.kind)) {
      const from = plan.phase.kind;
      applyTransition(plan, { auto: true, end: { rule: 'S9', code: 'safety', message: '' }, next: makePhase('maintenance', today, { plannedWeeks: null, reason: 'safety', startKg: d.kg }) }, today);
      events.push({ type: 'phase', from, to: 'maintenance', reason: 'safety' });
    }
    plan.committed = null; plan.pendingReview = null; plan.offer = null;
    for (const e of keepPledges(state, today, d.safety)) events.push(e);
    return events;
  }

  // ---- pledges: pause days, end of term, stop without loss when no longer allowed (K3, S15) ----
  for (const e of keepPledges(state, today, d.safety)) events.push(e);

  // ---- holidays at maintenance (B7): start, close, and the check-in two weeks later ----
  {
    const before = events.length;
    keepHoliday(state, today, d, events);
    if (events.length !== before) d = deriveNow(state, today);
  }

  // ---- 2. phases ----
  {
    const facts = weeklyFacts(state, today, d.series);
    // Several automatic steps can be due at once (a long absence): take them one at a time, a few at most.
    for (let i = 0; i < 3; i++) {
      const t = nextTransition(state, today, { kg: d.kg, safety: d.safety, ...facts });
      if (!t) { if (plan.offer && plan.offer.kind) plan.offer = null; break; }
      if (!t.auto) {
        const snoozed = plan.offerSnoozedUntil && plan.offerSnoozedUntil > today;
        if (!snoozed && (!plan.offer || plan.offer.kind !== t.offer)) { plan.offer = { kind: t.offer, since: today, message: t.end.message, rule: t.end.rule }; events.push({ type: 'offer', kind: t.offer }); }
        break;
      }
      const from = plan.phase ? plan.phase.kind : null;
      applyTransition(plan, t, today);
      plan.offer = null;
      plan.committed = null;
      events.push({ type: 'phase', from, to: plan.phase.kind, reason: t.end ? t.end.code : 'start' });
      if (t.end && from) notice(state, today, 'phase', `${t.end.message} Now: ${phaseLabel(plan.phase).toLowerCase()}${Number.isFinite(plan.phase.plannedWeeks) ? `, planned for ${plan.phase.plannedWeeks} weeks` : ''}.`, t.end.rule);
      d = deriveNow(state, today);
    }
  }

  // A holiday that ended today has just handed back to its phase above: close it and set the check-in.
  {
    const before = events.length;
    keepHoliday(state, today, d, events);
    if (events.length !== before) d = deriveNow(state, today);
  }

  // ---- 3. the calorie figure in force ----
  if (d.candidate.mode === 'auto' && Number.isFinite(d.candidate.targets.kcal)) {
    const signature = signatureOf(state, d.safety);
    const phaseId = plan.phase ? plan.phase.id : null;
    const c = plan.committed;
    if (!c || c.signature !== signature || c.phaseId !== phaseId || !Number.isFinite(c.kcal)) {
      plan.committed = { signature, phaseId, setOn: today, kcal: d.candidate.targets.kcal, lastChangeDay: null };
      events.push({ type: 'targets', kcal: d.candidate.targets.kcal });
      d = deriveNow(state, today);
    }
  } else {
    plan.committed = null;
  }

  // ---- 4. weekly review ----
  if (plan.phase && d.plan.mode === 'auto' && Number.isFinite(d.targets.kcal)) {
    const stale = plan.pendingReview && (plan.pendingReview.phaseId !== plan.phase.id || diffDays(plan.pendingReview.date, today) > 6);
    if (stale) plan.pendingReview = null;
    const begun = diffDays(plan.phase.startDate, today) >= 6 || (plan.reviews || []).length > 0;
    if (!plan.pendingReview && begun && reviewDue(plan.reviews, today, weekdayOf(today), state.prefs.coach.checkInWeekday)) {
      plan.pendingReview = buildReview(state, today, d);
      events.push({ type: 'review' });
      // Losing too fast is a safety matter: the increase is applied at once, and shown.
      if (plan.pendingReview.decision.key === 'tooFast') {
        const r = applyReview(state, today, {});
        notice(state, today, 'review', `You have been losing faster than is wise, so your calories go up by ${r.decision.deltaKcal} to ${r.decision.toKcal} a day.`, 'H6');
      }
    }
  } else {
    plan.pendingReview = null;
  }
  return events;
}

export { SAFETY, TREND };
