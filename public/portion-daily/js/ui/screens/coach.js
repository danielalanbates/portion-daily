// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the Coach screen: a conversation with the app's assistant.
//
// What the user types goes through coach/chat.js (safety gate → trained
// intent model → rules engine → templates). This file only draws the
// conversation and carries out the taps: every proposal to log something is a
// button, and every coach message shows that it comes from an AI assistant
// and which rules it rests on (SCIENCE.md N5, N17).

import { h, card, banner, icon, toast } from '../dom.js';
import { createChat, availability, MAX_MESSAGE_CHARS } from '../../coach/chat.js';
import { loadModel, classify } from '../../coach/nlu.js';
import { loadGeneric, genericLoaded, searchGeneric, searchMine, recentToFood } from '../../data/foods.js';
import { recentFoods } from '../../engine/insights.js';
import { proteinPer100Kcal } from '../../engine/nutrition.js';
import { checkFood } from '../../engine/rules.js';
import { HELP_RESOURCES } from '../../engine/safety.js';
import { currentPlan, planAvailable, generatePlan } from '../plan.js';
import { openReview } from '../review.js';
import { openCreateFood, openQuickAdd, numbersOn } from '../food-sheet.js';
import { tokenize } from '../../data/foods.js';

let chat = null;
const ui = { busy: false, draft: '', showDraft: {}, scroll: false, focus: false };

/**
 * The food the user most likely means, or null when nothing matches well
 * enough to propose. The coach would rather say "I could not find it" than
 * offer the wrong food: a match from the common-foods table counts only when
 * it is one of the everyday foods, or when its name starts with a word the
 * user typed ("banana" is not "Melon, banana").
 */
export function pickFood(name, mine, generic) {
  const words = tokenize(name);
  if (!words.length) return null;
  // Same word, allowing for a plural: "eggs" is "Egg", "potato" is "Potatoes"; "toast" is not "Toaster".
  const stem = (w) => (w.length > 3 ? w.replace(/(es|s)$/, '') : w);
  const starts = (food) => {
    const first = stem(tokenize(food.name)[0] || '');
    return words.some((w) => stem(w) === first);
  };
  const good = generic && (generic.common || starts(generic)) ? generic : null;
  // A food of the user's own wins when its name is about as short as what they typed ("my usual oats").
  if (mine && (!good || tokenize(mine.name).length <= words.length + 2)) return mine;
  return good || null;
}

function findFood(ctx, name) {
  const state = ctx.state;
  const recents = recentFoods(state.days, ctx.today(), 60, 80);
  const mine = searchMine(state, recents, name, 1)[0] || null;
  const generic = genericLoaded() ? searchGeneric(name, 1)[0] || null : null;
  return pickFood(name, mine, generic);
}

/** A few of the user's own foods that are rich in protein and allowed by their rules, for meal ideas. */
function ownFoods(ctx) {
  const state = ctx.state;
  return recentFoods(state.days, ctx.today(), 45, 40).map(recentToFood)
    .filter((f) => f.per100 && f.per100.kcal > 0 && !checkFood(f, state.prefs.rules).banned)
    .sort((a, b) => proteinPer100Kcal(b.per100) - proteinPer100Kcal(a.per100))
    .slice(0, 4);
}

function chatFor(ctx) {
  if (chat) return chat;
  chat = createChat({
    getState: () => ctx.state,
    update: (fn, opts) => ctx.update(fn, opts),
    derived: () => ctx.derived(),
    today: () => ctx.today(),
    now: () => ctx.now(),
    classify,
    ensureModel: () => loadModel(),
    ensureFoods: () => loadGeneric(),
    findFood: (name) => findFood(ctx, name),
    ownFoods: () => ownFoods(ctx),
    plan: () => currentPlan(ctx, ctx.derived(), ctx.today()),
    planAvailable: () => planAvailable(ctx, ctx.derived()),
    signedIn: () => !!(ctx.account && ctx.account.status.signedIn),
    cloud: (payload) => ctx.api.coachCloud(ctx.state.meta.deviceId, payload),
  });
  return chat;
}

async function say(ctx, text, opts = {}) {
  if (ui.busy) return;
  const clean = String(text || '').trim();
  if (!clean) return;
  ui.busy = true;
  ui.draft = '';
  ui.scroll = true;
  ui.focus = !opts.fromChip;
  ctx.refresh({ force: true });
  try {
    await chatFor(ctx).turn(clean, opts);
  } catch (e) {
    console.error('Portion Daily: coach turn failed', e);
    toast('The coach hit a problem with that message. Nothing was changed.');
  }
  ui.busy = false;
  ui.scroll = true;
  ctx.refresh({ force: true });
}

async function tap(ctx, message, index) {
  const result = chatFor(ctx).act(message.id, index);
  ui.scroll = true;
  if (!result || !result.ui) { ctx.refresh({ force: true }); return; }
  const action = result.ui;
  if (action.type === 'nav') { ctx.navigate(action.to); return; }
  if (action.type === 'unwell') { ctx.navigate('/more/health'); return; }
  if (action.type === 'review') { if (!openReview(ctx)) toast('There is no review waiting.'); return; }
  if (action.type === 'createFood') { if (numbersOn(ctx)) openCreateFood(ctx, { prefill: { name: action.name || '' } }); else openQuickAdd(ctx, { name: action.name || '' }); return; }
  if (action.type === 'plan') {
    ui.busy = true;
    ctx.refresh({ force: true });
    const plan = await generatePlan(ctx, ctx.today(), { seed: action.reroll ? Math.floor(ctx.now().getTime() / 1000) % 997 : 0 });
    ui.busy = false;
    if (plan) chatFor(ctx).note('planStarted');
    ui.scroll = true;
    ctx.refresh({ force: true });
  }
}

function bubble(ctx, m, isLast) {
  if (m.role === 'user') return h('div', { class: 'bubble bubble-user' }, m.text);
  const showDraft = !!ui.showDraft[m.id];
  const liveActions = (m.actions || []).map((a, i) => ({ a, i })).filter(({ a }) => (['log', 'quick', 'weight', 'water', 'acceptOffer', 'cancel'].includes(a.type) ? !m.done && isLast : isLast));
  const source = m.kind === 'fixed' ? 'Fixed safety text' : m.kind === 'cloud' ? 'AI assistant, cloud voice' : 'AI assistant';
  return h('div', { class: 'chat-turn' },
    h('div', { class: ['bubble', 'bubble-coach', m.kind === 'fixed' ? 'bubble-fixed' : ''] }, showDraft && m.draft ? m.draft : m.text),
    h('p', { class: 'chat-meta' },
      `${source}${m.rules && m.rules.length ? ` · ${m.rules.length === 1 ? 'Rule' : 'Rules'} ${m.rules.join(', ')}` : ''}`,
      m.kind === 'cloud' && m.draft
        ? h('button', { class: 'link-btn', type: 'button', onClick: () => { ui.showDraft[m.id] = !showDraft; ctx.refresh({ force: true }); } }, showDraft ? 'Show the cloud wording' : 'Show the app\'s own wording')
        : null),
    liveActions.length
      ? h('div', { class: 'chat-actions' }, liveActions.map(({ a, i }) => h('button', {
          class: ['btn', 'btn-small', a.type === 'cancel' || a.type === 'nav' ? 'btn-secondary' : 'btn-primary'], type: 'button', disabled: ui.busy, onClick: () => tap(ctx, m, i),
        }, a.label)))
      : null,
    isLast && m.choices && m.choices.length
      ? h('div', { class: 'chat-suggest', role: 'group', 'aria-label': 'Did you mean' }, m.choices.map((c) => h('button', { class: 'chip-btn', type: 'button', disabled: ui.busy, onClick: () => say(ctx, c.text, { intent: c.intent, fromChip: true }) }, c.label)))
      : null,
    isLast && m.chips && m.chips.length
      ? h('div', { class: 'chat-suggest', role: 'group', 'aria-label': 'Suggestions' }, m.chips.map((c) => h('button', { class: 'chip-btn', type: 'button', disabled: ui.busy, onClick: () => say(ctx, c, { fromChip: true }) }, c)))
      : null);
}

function offCard(ctx, avail) {
  return h('div', { class: 'stack', dataset: { screen: 'coach' } },
    banner({ tone: 'info', title: 'The coach chat is switched off', text: avail.text }),
    card({ title: 'What still works' },
      h('p', { class: 'muted', text: 'The food diary, your habits and everything under More work as before.' }),
      h('div', { class: 'row' },
        h('a', { class: 'btn btn-secondary grow', href: '#/add' }, 'Log food'),
        h('a', { class: 'btn btn-secondary grow', href: '#/more/habits' }, 'Habits'),
        h('a', { class: 'btn btn-secondary grow', href: '#/more/health' }, 'Health check'))),
    card({ title: 'If you need support' }, h('ul', { class: 'stack muted' }, HELP_RESOURCES.map((text) => h('li', { text })))));
}

function render(ctx) {
  const state = ctx.state;
  const d = ctx.derived();
  const avail = availability(d);
  if (!avail.chat) return offCard(ctx, avail);
  const c = chatFor(ctx);
  loadModel();                // warm up: one small download, then it works offline
  const today = ctx.today();
  const log = (state.coachLog || []).filter((m) => m && m.text);
  const brief = c.brief();
  const lastId = log.length ? log[log.length - 1].id : null;

  const input = h('input', {
    class: 'input', type: 'text', maxlength: String(MAX_MESSAGE_CHARS), autocomplete: 'off', enterkeyhint: 'send',
    placeholder: 'Ask, or tell me what you ate', 'aria-label': 'Message to the coach', value: ui.draft, disabled: ui.busy,
    onInput: (e) => { ui.draft = e.target.value; },
  });
  const form = h('form', { class: 'chat-input', onSubmit: (e) => { e.preventDefault(); say(ctx, input.value); } },
    input,
    h('button', { class: 'icon-btn icon-btn-accent', type: 'submit', 'aria-label': 'Send', disabled: ui.busy }, icon('send')));

  const messages = [];
  let shownDay = null;
  for (const m of log) {
    if (m.day && m.day !== shownDay && m.day !== today) messages.push(h('p', { class: 'chat-day', text: m.day }));
    if (m.day === today && shownDay !== today && shownDay !== null) messages.push(h('p', { class: 'chat-day', text: 'Today' }));
    shownDay = m.day || shownDay;
    messages.push(bubble(ctx, m, m.id === lastId));
  }

  const node = h('div', { class: 'stack', dataset: { screen: 'coach' } },
    h('div', { class: 'row coach-head' },
      h('div', { class: 'grow' },
        h('p', { class: 'list-title' }, state.prefs.coach.name || 'Coach', ' ', h('span', { class: 'badge', text: 'AI assistant' })),
        h('p', { class: 'small muted', text: 'Explains your plan and helps you stick to it. Not a doctor or dietitian.' }),
        avail.cloud && state.prefs.coach.cloudAI
          ? h('p', { class: 'small muted', dataset: { part: 'cloud-note' } }, 'Cloud voice is on: messages are reworded on our server, not stored. ', h('a', { href: '#/more/coach', text: 'Turn off' }))
          : null),
      h('a', { class: 'icon-btn', href: '#/more/coach', 'aria-label': 'Coach settings' }, icon('settings'))),
    brief ? h('section', { class: 'card stack', dataset: { part: 'brief' } },
      h('p', { text: brief.text }),
      brief.rules.length ? h('p', { class: 'chat-meta', text: `Rules ${brief.rules.join(', ')}` }) : null,
      !log.length ? h('div', { class: 'chat-suggest', role: 'group', 'aria-label': 'Suggestions' }, ['What should I eat?', 'What is left today?', 'Why is my target what it is?', 'What can you do?'].map((t) => h('button', { class: 'chip-btn', type: 'button', disabled: ui.busy, onClick: () => say(ctx, t, { fromChip: true }) }, t))) : null) : null,
    h('div', { class: 'chat', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversation' },
      messages,
      ui.busy ? h('div', { class: 'bubble bubble-coach bubble-busy', 'aria-label': 'The coach is replying' }, '…') : null),
    form);

  if (ui.scroll || ui.focus) {
    const wantFocus = ui.focus;
    ui.scroll = false;
    ui.focus = false;
    requestAnimationFrame(() => {
      const main = document.getElementById('main');   // the part of the page that scrolls
      if (main) main.scrollTop = main.scrollHeight;
      if (wantFocus && !ui.busy && document.contains(input)) input.focus({ preventScroll: true });
    });
  }
  return node;
}

export function register(define) {
  define('/coach', { title: 'Coach', tab: 'coach', render: (ctx) => render(ctx), leave: () => { ui.showDraft = {}; } });
}

/** For More → Coach: wipe the conversation. */
export function clearChat(ctx) {
  chatFor(ctx).clear();
  ui.draft = '';
}
