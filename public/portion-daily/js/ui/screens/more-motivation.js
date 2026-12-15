// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — More → What keeps you going, and More → Pledge.
//
// The first lists the optional features in the order that fits what the user
// said motivates them (engine/motivation.js; it changes order and emphasis
// only). The second is the "something on the line" feature: a pledge on a
// process behavior, tallied by the app, with the money always in the user's
// own hands (engine/money.js; SCIENCE.md K3, S15).

import { h, card, banner, field, segmented, stepper, listRow, toast, confirmSheet } from '../dom.js';
import { MOTIVES, featureMix } from '../../engine/motivation.js';
import { PLEDGE, maxPerWeek, pledgeAllowed, makePledge, weeksOf, tally } from '../../engine/money.js';
import { HABITS } from '../../engine/habits.js';
import { tick } from '../../engine/keeper.js';
import { uid } from '../../core/schema.js';
import * as fmt from '../fmt.js';

const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF', 'JPY', 'INR', 'MXN', 'BRL', 'ZAR', 'SEK', 'NOK', 'DKK'];
const money = (amount, currency) => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount); } catch (e) { return `${amount} ${currency}`; } };

function motivation(ctx) {
  const state = ctx.state;
  const d = ctx.derived();
  const picked = state.prefs.motivation.scores || {};
  const toggle = (key) => ctx.update((s) => {
    const m = s.prefs.motivation;
    m.scores = { social: 0, fiscal: 0, self: 0, data: 0, ...(m.scores || {}) };
    m.scores[key] = m.scores[key] ? 0 : 1;
    const on = MOTIVES.map((x) => x.key).filter((k) => m.scores[k]);
    if (!on.includes(m.primary)) m.primary = on[0] || null;
    if (!on.includes(m.secondary) || m.secondary === m.primary) m.secondary = on.find((k) => k !== m.primary) || null;
    m.answeredAt = new Date().toISOString();
  });
  const mix = featureMix(state, d.safety);
  return h('div', { class: 'stack' },
    card({ title: 'What keeps you going?' },
      h('p', { class: 'muted', text: 'Pick any that fit. It changes which optional features are suggested first and what your coach leads with. It never changes your targets.' }),
      h('div', { class: 'list' }, MOTIVES.map((m) => h('button', {
        class: ['list-row', picked[m.key] ? 'is-on' : ''], type: 'button', role: 'switch', 'aria-checked': String(!!picked[m.key]), onClick: () => toggle(m.key),
      }, h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: m.title }), h('span', { class: 'list-sub', text: m.sub })), h('span', { class: ['badge', picked[m.key] ? '' : 'badge-muted'], text: picked[m.key] ? 'On' : 'Off' }))))),
    card({ title: 'Suggested for you' },
      h('div', { class: 'list' }, mix.map((f) => (f.available
        ? listRow({ title: `${f.title}${f.fits ? ' · fits what you picked' : ''}`, sub: f.text, iconName: { partner: 'users', pledge: 'wallet', values: 'heart', numbers: 'progress', habits: 'repeat' }[f.id], href: `#${f.to}` })
        : h('div', { class: 'list-row is-off' }, h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: f.title }), h('span', { class: 'list-sub', text: f.why })))))),
      h('p', { class: 'small muted', text: 'Every feature is open to you whatever you picked, unless a health setting has switched it off. Matching features to a "type" of person has not been shown to improve results, so this is a starting order, not a prescription.' })));
}

function pledgeForm(ctx) {
  const state = ctx.state;
  const today = ctx.today();
  const draft = { kind: 'reward', target: 'loggedDays', perWeek: PLEDGE.TARGETS.loggedDays.default, amount: 5, currency: state.money.currency || 'USD', weeks: PLEDGE.WEEKS[0], payee: '', habitId: (state.habits.active[0] || {}).id || null };
  const body = h('div', { class: 'stack' });
  const paint = () => {
    const range = PLEDGE.TARGETS[draft.target];
    draft.perWeek = Math.max(range.min, Math.min(range.max, draft.perWeek));
    draft.amount = Math.max(1, Math.min(maxPerWeek(draft.currency), draft.amount));
    const payee = h('input', { class: 'input', type: 'text', maxlength: '60', value: draft.payee, placeholder: draft.kind === 'reward' ? 'New running shoes' : 'My sister; a charity I choose', onInput: (e) => { draft.payee = e.target.value; } });
    const currency = h('select', { class: 'input', 'aria-label': 'Currency' }, CURRENCIES.map((c) => h('option', { value: c, selected: c === draft.currency }, c)));
    currency.addEventListener('change', () => { draft.currency = currency.value; paint(); });
    body.replaceChildren(
      h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'Kind' }),
        segmented({ label: 'Kind of pledge', options: [{ label: 'Earn a reward', value: 'reward' }, { label: 'Give if I miss', value: 'forfeit' }], value: draft.kind, onChange: (v) => { draft.kind = v; paint(); } }),
        h('p', { class: 'field-hint', text: draft.kind === 'reward' ? 'Each week you keep it, you set the amount aside for something you want.' : 'Each week you miss it, you give the amount to a person or cause you name. Never to this app.' })),
      h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'On what' }),
        segmented({ label: 'Pledge target', small: true, options: Object.entries(PLEDGE.TARGETS).filter(([k]) => k !== 'habitDays' || state.habits.active.length).map(([k, t]) => ({ label: t.label, value: k })), value: draft.target, onChange: (v) => { draft.target = v; draft.perWeek = PLEDGE.TARGETS[v].default; paint(); } }),
        h('p', { class: 'field-hint', text: 'Only things you do, never your weight or how little you eat.' })),
      stepper({ label: 'Times a week', value: draft.perWeek, min: range.min, max: range.max, step: 1, onChange: (v) => { draft.perWeek = v; } }),
      h('div', { class: 'row' },
        h('div', { class: 'grow' }, stepper({ label: `Amount a week (up to ${money(maxPerWeek(draft.currency), draft.currency)})`, value: draft.amount, min: 1, max: maxPerWeek(draft.currency), step: 1, onChange: (v) => { draft.amount = v; } })),
        currency),
      stepper({ label: 'Weeks', value: draft.weeks, min: PLEDGE.WEEKS[1], max: PLEDGE.WEEKS[2], step: 1, onChange: (v) => { draft.weeks = v; } }),
      field({ label: draft.kind === 'reward' ? 'What is the reward?' : 'Who gets it if you miss?' }, payee),
      h('p', { class: 'small muted', text: PLEDGE.FADE_NOTE }),
      h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: () => {
        const p = makePledge({ id: uid(), today, ...draft });
        ctx.update((s) => { s.money.currency = draft.currency; s.money.stakes = [...(s.money.stakes || []).filter((x) => x.status !== 'active'), p]; tick(s, today); });
        toast(p.startDate === today ? 'Pledge started.' : `Pledge set. It starts ${fmt.dayLabel(p.startDate, today)}.`);
      } }, 'Start this pledge'));
  };
  paint();
  return card({ title: 'Make a pledge' }, body);
}

function pledgeCard(ctx, p) {
  const state = ctx.state;
  const today = ctx.today();
  const t = tally(p, state, today);
  const weeks = weeksOf(p, state, today);
  const what = { loggedDays: `food logged on ${p.perWeek} or more days`, weighIns: `${p.perWeek} or more weigh-ins`, habitDays: `your habit done on ${p.perWeek} or more days` }[p.target];
  const mark = { kept: 'Kept', missed: 'Missed', paused: 'Paused (does not count)', running: 'This week' };
  const end = async () => {
    if (!(await confirmSheet({ title: 'End this pledge?', message: 'It stops counting today. What it has tallied so far is kept.', confirmLabel: 'End it' }))) return;
    ctx.update((s) => { const x = (s.money.stakes || []).find((y) => y.id === p.id); if (x) { x.status = 'ended'; x.endedAt = today; x.stopReason = 'user'; } });
    toast('Pledge ended.');
  };
  return card({ title: p.status === 'active' ? (today < p.startDate ? `Starts ${fmt.dayLabel(p.startDate, today)}` : 'Your pledge') : p.status === 'done' ? 'Finished pledge' : p.status === 'stopped' ? 'Stopped for your safety, at no cost' : 'Ended pledge' },
    h('p', { text: p.kind === 'reward'
      ? `${money(p.amount, p.currency)} toward ${p.payee || 'a reward'} for each week with ${what}.`
      : `${money(p.amount, p.currency)} to ${p.payee || 'someone you choose'} for each week that falls short of ${what}.` }),
    h('div', { class: 'stat-row' },
      h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: String(t.kept) }), h('span', { class: 'stat-label', text: 'weeks kept' })),
      h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: p.kind === 'reward' ? money(t.earned, p.currency) : money(t.owed, p.currency) }), h('span', { class: 'stat-label', text: p.kind === 'reward' ? 'earned' : 'to give' })),
      h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: String(t.weeksLeft) }), h('span', { class: 'stat-label', text: 'weeks left' }))),
    t.thisWeek && p.status === 'active' ? h('p', { class: 'muted', text: `This week: ${t.thisWeek.done} of ${t.thisWeek.needed} so far.` }) : null,
    weeks.length ? h('ul', { class: 'stack small muted' }, weeks.slice(-6).map((w) => h('li', { text: `Week ${w.week}: ${w.done} of ${w.needed}. ${mark[w.result]}` }))) : null,
    h('p', { class: 'small muted', text: 'The app only keeps the tally. The money stays with you, and paying up is on your honor.' }),
    p.status === 'active' ? h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: end }, 'End this pledge') : null);
}

function pledge(ctx) {
  const state = ctx.state;
  const d = ctx.derived();
  const allowed = pledgeAllowed(d.safety);
  const list = state.money.stakes || [];
  const active = list.find((p) => p.status === 'active');
  const past = list.filter((p) => p.status !== 'active').slice(-3).reverse();
  return h('div', { class: 'stack' },
    !allowed.ok ? banner({ tone: 'info', title: 'Pledges are not available', text: `${allowed.why} Nothing is lost: a pledge that was running has stopped at no cost.` }) : null,
    active ? pledgeCard(ctx, active) : null,
    allowed.ok && !active ? pledgeForm(ctx) : null,
    past.map((p) => pledgeCard(ctx, p)),
    card({ title: 'How pledges work here' },
      h('ul', { class: 'stack muted' },
        h('li', { text: 'A pledge is on showing up (logging, weighing in, a habit), never on your weight or on eating less.' }),
        h('li', { text: `It runs for a set time, ${PLEDGE.WEEKS[1]} to ${PLEDGE.WEEKS[2]} weeks, and is capped at about three dollars a day.` }),
        h('li', { text: 'Weeks when you are unwell, or when the app has paused your plan, do not count either way.' }),
        h('li', { text: 'The app never takes or holds money, and nothing ever goes to the app.' }))));
}

export function motivationSections(ctx) {
  const state = ctx.state;
  const on = MOTIVES.filter((m) => (state.prefs.motivation.scores || {})[m.key]).map((m) => m.title.toLowerCase());
  const active = (state.money.stakes || []).find((p) => p.status === 'active');
  return [
    { id: 'motivation', group: 'What keeps you going', title: 'Your motivation', sub: () => (on.length ? on.join(', ') : 'Pick what fits you'), icon: 'sparkle', render: motivation },
    { id: 'pledge', group: 'What keeps you going', title: 'Pledge', sub: () => (active ? `${PLEDGE.TARGETS[active.target].label}, ${active.perWeek} a week` : 'Something on the line, on showing up'), icon: 'wallet', render: pledge },
  ];
}
