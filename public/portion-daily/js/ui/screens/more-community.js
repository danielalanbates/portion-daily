// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — More → Community: an accountability partner or a small
// circle (SCIENCE.md K4, K5, S16).
//
// Opt-in, with no account. What others can ever see: a display name, an
// emoji, and this week's counts of things DONE (days logged, weigh-ins,
// habit days, weeks of consistency). Never weight, calories, food, health
// settings or free text; reactions come from a fixed list. The server drops
// anything else (workers/portion-daily/src/social.js).

import { h, card, banner, field, switchRow, toast, confirmSheet, chooseSheet } from '../dom.js';
import { startOfWeek, addDays } from '../../core/dates.js';
import { loggingWeek, consistency } from '../../engine/insights.js';

const EMOJI = ['🌱', '🍎', '🥦', '🥕', '🍋', '🥑', '🍓', '🫐', '🍊', '🥗', '🍳', '🏃', '🚴', '🧘', '🚶', '⭐', '🌟', '🔥', '🌊', '🌻', '🐢', '🦊', '🐝', '🦉'];
const CHEERS = [['cheer', 'Cheering you on'], ['highFive', 'High five'], ['niceWork', 'Nice work'], ['youGotThis', 'You have got this'], ['welcomeBack', 'Welcome back'], ['thinkingOfYou', 'Thinking of you']];
const CHEER_TEXT = Object.fromEntries(CHEERS);

const ui = { feed: null, loading: false, error: null, loadedFor: null, adult: false, handle: '', emoji: '🌱', busy: false };

/** This week's process counts: the only thing that is ever shared. */
export function weeklyStatus(state, today) {
  const week = startOfWeek(today, 1);
  let weighIns = 0;
  let habitDays = 0;
  for (let i = 0; i < 7; i++) {
    const day = addDays(week, i);
    if (state.weights.some((w) => w.date === day)) weighIns += 1;
    const d = state.days[day];
    if (d && d.habits && Object.values(d.habits).some(Boolean)) habitDays += 1;
  }
  return { week, loggedDays: loggingWeek(state.days, today).loggedDays, weighIns, habitDays, consistencyWeeks: consistency(state.days, today).weeks };
}

const statusLine = (s) => (s ? [`${s.loggedDays ?? 0} of 7 days logged`, Number.isFinite(s.weighIns) ? `${s.weighIns} weigh-ins` : null, Number.isFinite(s.habitDays) && s.habitDays ? `${s.habitDays} habit days` : null, s.consistencyWeeks ? `${s.consistencyWeeks} consistent ${s.consistencyWeeks === 1 ? 'week' : 'weeks'}` : null].filter(Boolean).join(' · ') : 'Nothing shared yet this week');

const ERRORS = {
  offline: 'No connection. The community needs one.', 'code not found': 'That code was not found.', 'team is full': 'That team is full (five people at most).',
  'bad handle': 'Please choose a name of 2 to 20 letters or digits.', 'that is your own code': 'That is your own code.', 'team not found': 'That team code was not found.',
  'slow down': 'Too many tries. Please wait a little.', 'no profile': 'Your community profile was not found. Join again.',
  'you are in the most teams allowed': 'You are already in three teams, the most allowed.', 'too many open invitations': 'You have ten invitations waiting already.',
};
const explain = (e) => ERRORS[e && e.message] || 'That did not work. Please try again.';

/** One thing the user asked for (join, add, cheer, leave). A second tap while it runs is ignored. */
async function call(ctx, fn) {
  if (ui.busy) return null;
  ui.busy = true;
  try {
    return await fn();
  } catch (e) {
    toast(explain(e));
    return null;
  } finally {
    ui.busy = false;
  }
}

/**
 * Send this week's counts and fetch the feed. Never runs twice at once, and
 * records that it tried (ui.loadedFor) whether or not it worked, so a failure
 * shows "Try again" instead of retrying by itself for ever.
 */
async function load(ctx, { share = true } = {}) {
  if (ui.loading) return;
  const state = ctx.state;
  const device = state.meta.deviceId;
  const today = ctx.today();
  ui.loading = true;
  ui.error = null;
  ui.loadedFor = today;
  try {
    if (share) { try { await ctx.api.social.status(device, weeklyStatus(state, today)); } catch (e) { /* the feed below reports a real problem */ } }
    const feed = await ctx.api.social.feed(device);
    ui.feed = feed;
    if (feed && !feed.me && ctx.state.social.enabled) ctx.update((s) => { s.social.enabled = false; s.social.code = null; }, { silent: true });
  } catch (e) {
    ui.error = explain(e);
  }
  ui.loading = false;
  ctx.refresh({ force: true });
}

function joinCard(ctx) {
  const name = h('input', { class: 'input', type: 'text', maxlength: '20', value: ui.handle, autocomplete: 'off', placeholder: 'A first name or nickname', onInput: (e) => { ui.handle = e.target.value; } });
  const join = async () => {
    if (!ui.adult) { toast('Please confirm that you are 18 or over.'); return; }
    const handle = ui.handle.replace(/\s+/g, ' ').trim();
    if (handle.length < 2) { toast('Please choose a name of 2 to 20 letters or digits.'); return; }
    const res = await call(ctx, () => ctx.api.social.profile(ctx.state.meta.deviceId, { handle, emoji: ui.emoji }));
    if (!res) return;
    ui.loadedFor = null;          // the screen loads the feed when it next draws
    ui.feed = null;
    ctx.update((s) => { s.social = { ...s.social, enabled: true, handle: res.handle, emoji: res.emoji || '', code: res.code, adultConfirmedAt: new Date().toISOString() }; });
    toast('You are in. Share your code with someone you trust.');
  };
  return card({ title: 'Do it with someone' },
    h('p', { text: 'Invite one partner, or a team of up to five. People who do this with others tend to stick with it.' }),
    h('ul', { class: 'stack muted' },
      h('li', { text: 'They see: the name you choose, and how many days you logged, weighed in and kept a habit this week.' }),
      h('li', { text: 'They never see: your weight, your calories, your food, or anything about your health.' }),
      h('li', { text: 'No sign-in needed. You can leave at any time, and everything the server holds is deleted.' })),
    field({ label: 'Display name', hint: 'Not your full name.' }, name),
    h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'Emoji' }),
      h('div', { class: 'chat-suggest', role: 'radiogroup', 'aria-label': 'Emoji' }, EMOJI.map((e) => h('button', { class: 'chip-btn', type: 'button', role: 'radio', 'aria-checked': String(ui.emoji === e), 'aria-pressed': String(ui.emoji === e), 'aria-label': `Emoji ${e}`, onClick: () => { ui.emoji = e; ctx.refresh({ force: true }); } }, e)))),
    switchRow({ label: 'I am 18 or over', checked: ui.adult, onChange: (v) => { ui.adult = v; } }),
    h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: join }, 'Join'));
}

function person(ctx, p, { cheer = false } = {}) {
  const device = ctx.state.meta.deviceId;
  return h('div', { class: 'list-row' },
    h('span', { class: 'list-icon', 'aria-hidden': 'true' }, p.emoji || '🙂'),
    h('span', { class: 'list-main' },
      h('span', { class: 'list-title', text: `${p.handle}${p.you ? ' (you)' : ''}` }),
      h('span', { class: 'list-sub', text: p.state === 'pending' ? 'Invitation sent, waiting for them to add your code' : statusLine(p.status) })),
    cheer && !p.you && p.state !== 'pending'
      ? h('button', { class: 'btn btn-secondary btn-small', type: 'button', onClick: async () => {
          const picked = await chooseSheet({ title: `Send ${p.handle} a cheer`, options: CHEERS.map(([value, label]) => ({ value, label })) });
          const kind = picked && typeof picked === 'object' ? picked.value : picked;
          if (!kind) return;
          if (await call(ctx, () => ctx.api.social.cheer(device, p.code, kind))) toast('Sent.');
        } }, 'Cheer')
      : null);
}

function joined(ctx) {
  const state = ctx.state;
  const device = state.meta.deviceId;
  const today = ctx.today();
  const feed = ui.feed || { buddies: [], requests: [], circles: [], cheers: [] };
  const mine = weeklyStatus(state, today);
  const code = h('input', { class: 'input', type: 'text', maxlength: '8', placeholder: 'Their 8-letter code', autocomplete: 'off', autocapitalize: 'characters', 'aria-label': 'A partner\'s code' });
  const team = h('input', { class: 'input', type: 'text', maxlength: '24', placeholder: 'A team code, or a name for a new team', autocomplete: 'off', 'aria-label': 'Team code or new team name' });
  const add = async (value) => {
    const c = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (c.length !== 8) { toast('A code has 8 letters and digits.'); return; }
    const res = await call(ctx, () => ctx.api.social.addBuddy(device, c));
    if (res) { toast(res.state === 'accepted' ? 'You are connected.' : 'Invitation sent. They need to add your code too.'); load(ctx, { share: false }); }
  };
  const circle = async () => {
    const v = team.value.replace(/\s+/g, ' ').trim();
    if (v.length < 2) { toast('Type a team code to join, or a name to start a team.'); return; }
    const isCode = /^[A-Za-z0-9]{8}$/.test(v) && v === v.toUpperCase();
    const res = await call(ctx, () => ctx.api.social.circle(device, isCode ? 'join' : 'create', isCode ? { id: v } : { name: v }));
    if (res) { toast(isCode ? `Joined ${res.name}.` : `Team "${res.name}" started. Its code is ${res.id}.`); load(ctx, { share: false }); }
  };
  const leave = async () => {
    if (!(await confirmSheet({ title: 'Leave the community?', message: 'Your name, your code, your connections and your weekly counts are deleted from the server. Your diary on this device is not affected.', confirmLabel: 'Leave', danger: true }))) return;
    if (await call(ctx, () => ctx.api.social.leave(device))) {
      ctx.update((s) => { s.social = { ...s.social, enabled: false, code: null, buddies: [], circles: [] }; });
      ui.feed = null;
      toast('You have left. Everything on the server is deleted.');
    }
  };
  return [
    card({ title: `${state.social.emoji || ''} ${state.social.handle}`.trim() },
      h('p', { class: 'muted', text: 'Your code. Give it to someone you trust; you are connected when you have each added the other.' }),
      h('p', { class: 'code-big', 'aria-label': `Your code is ${state.social.code}` }, state.social.code),
      h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: async () => { try { await navigator.clipboard.writeText(state.social.code); toast('Copied.'); } catch (e) { toast('Copy it by hand: it is shown above.'); } } }, 'Copy my code'),
      h('p', { class: 'small muted', text: `What they see for this week: ${statusLine(mine)}.` })),
    feed.cheers && feed.cheers.length ? card({ title: 'Cheers for you' }, h('ul', { class: 'stack' }, feed.cheers.slice(0, 5).map((c) => h('li', { text: `${c.emoji || ''} ${c.from}: ${CHEER_TEXT[c.kind] || 'A cheer'}`.trim() })))) : null,
    feed.requests && feed.requests.length ? card({ title: 'Wants to connect' }, h('div', { class: 'list' }, feed.requests.map((r) => h('div', { class: 'list-row' },
      h('span', { class: 'list-icon', 'aria-hidden': 'true' }, r.emoji || '🙂'),
      h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: r.handle }), h('span', { class: 'list-sub', text: 'Add them only if you know who this is.' })),
      h('button', { class: 'btn btn-primary btn-small', type: 'button', onClick: () => add(r.code) }, 'Add'))))) : null,
    card({ title: 'Partners' },
      feed.buddies && feed.buddies.length ? h('div', { class: 'list' }, feed.buddies.map((b) => person(ctx, b, { cheer: true }))) : h('p', { class: 'muted', text: ui.loading ? 'Loading.' : 'No one yet.' }),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, code), h('button', { class: 'btn btn-primary', type: 'button', onClick: () => add(code.value) }, 'Add'))),
    card({ title: 'Teams' },
      (feed.circles || []).map((c) => h('div', { class: 'stack' },
        h('p', { class: 'list-title', text: `${c.name} · code ${c.id}` }),
        h('div', { class: 'list' }, c.members.map((m) => person(ctx, m, { cheer: true }))),
        h('button', { class: 'btn btn-ghost btn-small', type: 'button', onClick: async () => { if (await call(ctx, () => ctx.api.social.circle(device, 'leave', { id: c.id }))) { toast('You left the team.'); load(ctx, { share: false }); } } }, `Leave ${c.name}`))),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, team), h('button', { class: 'btn btn-secondary', type: 'button', onClick: circle }, 'Join or start')),
      h('p', { class: 'small muted', text: 'A team has up to five people. There are no rankings: everyone sees the same weekly counts.' })),
    ui.error ? banner({ tone: 'info', text: ui.error, action: { label: 'Try again', run: () => load(ctx) } }) : null,
    h('button', { class: 'btn btn-ghost btn-block', type: 'button', onClick: leave }, 'Leave the community'),
  ];
}

function community(ctx) {
  const state = ctx.state;
  const d = ctx.derived();
  const allowed = d.safety.allow.social !== false;
  if (state.social.enabled && allowed && ui.loadedFor !== ctx.today() && !ui.loading) load(ctx);
  return h('div', { class: 'stack' },
    !allowed ? banner({ tone: 'info', title: 'The community is not available', text: 'It is switched off with your current health settings. Nothing about those settings is ever shown to anyone.' }) : null,
    allowed && !state.social.enabled ? joinCard(ctx) : null,
    allowed && state.social.enabled ? joined(ctx) : null,
    !allowed && state.social.enabled ? h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: async () => {
      if (await call(ctx, () => ctx.api.social.leave(state.meta.deviceId))) { ctx.update((s) => { s.social = { ...s.social, enabled: false, code: null }; }); toast('Your community profile is deleted.'); }
    } }, 'Delete my community profile') : null);
}

export function communitySections(ctx) {
  const s = ctx.state.social;
  return [{ id: 'community', group: 'What keeps you going', title: 'Community', sub: () => (s.enabled ? `${s.handle} · code ${s.code}` : 'A partner or a small team'), icon: 'users', render: community }];
}
