// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — what the keeper has to tell the user, shown on the Today
// screen: notices (a phase changed, a safety check paused the plan), the
// "is your log complete?" question, the weekly review, and standing offers
// (a diet break, a new loss phase). Every decision is shown with its reason
// and its rule id, and the user chooses whether to apply a calorie change.

import { h, card, banner, openSheet, segmented, toast, icon } from './dom.js';
import { applyReview, acceptOffer, tick } from '../engine/keeper.js';
import { PHASE_LABELS, progressOf, timeline, phaseLabel } from '../engine/phases.js';
import { addDays } from '../core/dates.js';
import * as fmt from './fmt.js';
import { decisionText } from '../coach/review-text.js';
import { ladderSuggestion, ladderText, levelFor, acceptLadder, snoozeLadder } from '../engine/ladder.js';

export { decisionText };

const RATINGS = [
  ['hunger', 'Hunger', 'Easy', 'Constant'],
  ['energy', 'Energy', 'Good', 'Drained'],
  ['sleep', 'Sleep', 'Good', 'Poor'],
  ['mood', 'Mood', 'Good', 'Low'],
  ['training', 'Training or daily activity', 'Strong', 'Struggling'],
];

function reviewSheet(ctx, review) {
  const state = ctx.state;
  const s = review.stats;
  const ratings = {};
  const changes = review.decision.action === 'raise' || review.decision.action === 'lower';
  const stat = (value, label) => h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: value }), h('span', { class: 'stat-label', text: label }));
  const finish = (close, accept) => {
    ctx.update((st) => { applyReview(st, ctx.today(), { ratings: Object.keys(ratings).length ? ratings : null, accept }); tick(st, ctx.today()); });
    close();
    toast(changes && accept ? 'Target updated.' : 'Review saved.');
  };
  openSheet({
    title: `Weekly review · week ${review.week}`,
    content: h('div', { class: 'stack' },
      h('div', { class: 'stat-row' },
        stat(`${s.loggedDays}/${s.days}`, 'days logged'),
        s.ratePct !== null ? stat(`${s.ratePct > 0 ? '+' : s.ratePct < 0 ? '−' : ''}${Math.abs(s.ratePct)}%`, 'per week') : stat('—', 'per week'),
        s.meanKcal && fmt.numbersShown(state, ctx.derived().safety) ? stat(fmt.energyNum(state, s.meanKcal), `avg ${fmt.energyUnit(state)}`) : null),
      h('p', { text: decisionText(state, review) }),
      h('p', { class: 'small muted', text: `Rules: ${review.decision.reasons.join(', ')}.` }),
      h('div', { class: 'card card-flat stack' },
        h('p', { class: 'list-title', text: 'How has the week felt? (optional)' }),
        h('p', { class: 'small muted', text: '1 is easy, 5 is rough. If things stay rough for two weeks, the plan eases off.' }),
        RATINGS.map(([key, label, low, high]) => h('div', { class: 'field' },
          h('p', { class: 'field-label', text: `${label}: ${low} → ${high}` }),
          segmented({ label, small: true, options: [1, 2, 3, 4, 5].map((n) => ({ label: String(n), value: n })), value: null, onChange: (v) => { ratings[key] = v; } }))))),
    actions: changes
      ? [{ label: 'Keep current', kind: 'secondary', run: (close) => finish(close, false) }, { label: 'Apply', kind: 'primary', run: (close) => finish(close, true) }]
      : [{ label: 'Done', kind: 'primary', run: (close) => finish(close, true) }],
  });
}

/** Open the weekly review that is waiting. Returns false when there is none. */
export function openReview(ctx) {
  const review = ctx.state.plan.pendingReview;
  if (!review) return false;
  reviewSheet(ctx, review);
  return true;
}

/** Cards for the top of the Today screen. Returns an array of nodes (possibly empty). */
export function keeperCards(ctx, d) {
  const state = ctx.state;
  const plan = state.plan;
  const sc = state.profile.screen;
  const today = ctx.today();
  const out = [];

  for (const n of (plan.notices || []).filter((x) => !x.seen).slice(-2)) {
    out.push(h('div', { class: 'stack' },
      banner({ tone: n.kind === 'safety' ? 'warn' : 'info', title: n.kind === 'safety' ? 'A safety check' : n.kind === 'phase' ? 'Your plan moved on' : 'Your plan', text: `${n.text}${n.rule ? ` (rule ${n.rule})` : ''}`,
        action: { label: n.kind === 'safety' ? 'What this means' : 'Got it', run: () => { ctx.update((s) => { const x = (s.plan.notices || []).find((y) => y.id === n.id); if (x) x.seen = true; }); if (n.kind === 'safety') ctx.navigate('/more/health'); } } })));
  }

  if (sc.logCheck && sc.logCheck.answer === null && !(sc.paused && sc.paused.since)) {
    out.push(card({ title: 'A quick question' },
      h('p', { text: 'Several days this week were logged well below the minimum the app plans for. Is your log for those days complete?' }),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-secondary grow', type: 'button', onClick: () => { ctx.update((s) => { s.profile.screen.logCheck.answer = 'incomplete'; }); toast('Thanks. No change; log what you can.'); } }, 'No, I missed things'),
        h('button', { class: 'btn btn-secondary grow', type: 'button', onClick: () => ctx.update((s) => { s.profile.screen.logCheck.answer = 'complete'; tick(s, today); }) }, 'Yes, it is complete'))));
  }

  if (plan.pendingReview) {
    const r = plan.pendingReview;
    out.push(h('section', { class: 'card stack' },
      h('div', { class: 'row' },
        h('span', { class: 'list-icon' }, icon('calendar')),
        h('div', { class: 'grow' }, h('p', { class: 'list-title', text: 'Your weekly review is ready' }), h('p', { class: 'list-sub', text: `${PHASE_LABELS[r.phaseKind] || 'Plan'} · week ${r.week}` }))),
      h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: () => reviewSheet(ctx, r) }, 'Open review')));
  }

  if (plan.offer && plan.offer.kind && d.safety.allow.targets !== false) {
    const label = plan.offer.kind === 'dietBreak' ? 'Start a week at maintenance' : 'Start a loss phase';
    out.push(card({ title: plan.offer.kind === 'dietBreak' ? 'Time for a break?' : 'Ready when you are' },
      h('p', { text: plan.offer.message }),
      h('p', { class: 'small muted', text: `Rule ${plan.offer.rule}. Your choice either way.` }),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-secondary', type: 'button', onClick: () => ctx.update((s) => { s.plan.offer = null; s.plan.offerSnoozedUntil = addDays(today, 7); }) }, 'Not now'),
        h('button', { class: 'btn btn-primary grow', type: 'button', onClick: () => { const kind = plan.offer.kind; ctx.update((s) => { acceptOffer(s, today); tick(s, today); }); toast(kind === 'dietBreak' ? 'Break started. Enjoy the week.' : 'Phase started.'); } }, label))));
  }
  const step = ladderSuggestion(state, d, today);
  if (step) {
    const to = levelFor(step.to).title;
    out.push(card({ title: step.direction === 'up' ? 'A step up?' : 'A lighter way to track?' },
      h('p', { text: ladderText(step) }),
      step.key === 'lossNeedsTracking' && state.prefs.weighing && state.prefs.weighing.frequency === 'off' ? h('p', { class: 'small', text: 'Weighing is off; switching also sets it to once a week.' }) : null,
      h('p', { class: 'small muted', text: `Rules ${step.rules.join(', ')}. Your choice either way; you can change it any time in More → How you track.` }),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-secondary', type: 'button', onClick: () => ctx.update((s) => snoozeLadder(s, today)) }, 'Not now'),
        h('button', { class: 'btn btn-primary grow', type: 'button', onClick: () => { ctx.update((s) => acceptLadder(s, today, step)); toast(`Switched to ${to.toLowerCase()}.`); } }, `Switch to ${to.toLowerCase()}`))));
  }
  return out;
}

/** The plan card on the Progress screen: where the user is, and what comes next. */
export function planTimelineCard(ctx, d) {
  const state = ctx.state;
  const phase = state.plan.phase;
  if (!phase || d.safety.allow.targets === false) return null;
  const today = ctx.today();
  const rows = timeline(state, today);
  const prog = progressOf(phase, today);
  const label = phaseLabel(phase);
  const why = phase.reason === 'baseline'
    ? 'Two weeks at maintenance, logging and weighing in, so the app can learn how much energy you really use.'
    : phase.reason === 'holiday' ? 'The dates you set, at the energy you use. Your plan resumes afterwards where it left off, and the app checks in two weeks later.'
    : phase.kind === 'loss' ? 'A steady deficit, with a week at maintenance after every six. Phases end so that dieting never becomes the permanent state.'
      : phase.kind === 'maintenance' ? 'Holding your weight is a skill and a phase of its own. Without it, most lost weight comes back.'
        : phase.kind === 'dietBreak' ? 'A planned week at maintenance. It does not cost progress and often eases hunger.'
          : phase.kind === 'gain' ? 'A small surplus alongside strength training, kept slow so the gain is mostly muscle.'
            : phase.kind === 'recomp' ? 'Close to maintenance with high protein and strength training: slow, steady change in shape.'
              : '';
  return card({ title: 'Your plan' },
    h('p', { class: 'list-title', text: `${label} · ${Number.isFinite(phase.plannedDays) ? `day ${Math.min(prog.day, phase.plannedDays)} of ${phase.plannedDays}` : Number.isFinite(phase.plannedWeeks) ? `week ${Math.min(prog.week, phase.plannedWeeks)} of ${phase.plannedWeeks}` : `week ${prog.week}`}` }),
    why ? h('p', { class: 'muted', text: why }) : null,
    h('ol', { class: 'timeline' }, rows.map((r) => {
      const when = r.status === 'next' && r.startDate ? `from about ${fmt.dayLabel(r.startDate, today)}` : null;
      const length = Number.isFinite(r.weeks) ? `${r.weeks} ${r.weeks === 1 ? 'week' : 'weeks'}` : r.status === 'next' ? 'as long as you like' : null;
      return h('li', { class: ['timeline-item', `is-${r.status}`] },
        h('span', { class: 'timeline-dot', 'aria-hidden': 'true' }),
        h('span', { class: 'list-main' },
          h('span', { class: 'list-title', text: `${r.label}${r.status === 'now' ? ' (now)' : ''}` }),
          h('span', { class: 'list-sub', text: (r.status === 'now' ? [r.note || null] : [when, length, r.note || null]).filter(Boolean).join(' · ') })));
    })),
    h('p', { class: 'small muted', text: 'Dates ahead are estimates. Phases end early if you reach your goal, lose 10% of your starting weight, or need a rest.' }));
}
