// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — one turn of the coach conversation.
//
//   the user's text
//     → safety gate (coach/gate.js): risky topics get a fixed reply, and any
//       flag raised is set in the engine at once (SCIENCE.md N3, N11)
//     → availability: no chat at all in the states rule N7 lists
//     → the trained intent model (coach/nlu.js) and the entity parser
//     → the brain (coach/brain.js): facts from the rules engine
//     → the templates (coach/templates.js): the reply
//     → optionally, a hosted model re-words that reply; its text is checked
//       (coach/gate.js checkOutput) and thrown away on any doubt (N19)
//
// Nothing is logged or changed without a tap: food, weight and water come
// back as a proposal with a button. This module has no page code in it; the
// screen (ui/screens/coach.js) supplies what it needs through `deps`.

import { uid } from '../core/schema.js';
import { addDays } from '../core/dates.js';
import { makeEntry, quickEntry } from '../engine/nutrition.js';
import { floorFor } from '../engine/safety.js';
import { acceptOffer } from '../engine/keeper.js';
import { gate, checkOutput, FIXED_REPLIES } from './gate.js';
import { respond, clarify, dailyBrief } from './brain.js';
import { render, more } from './templates.js';
import { parseFoodItems, parseMeal, parseDay, parseWeight, parseWater, parseQuickEnergy } from './entities.js';

export const MAX_MESSAGE_CHARS = 500;
const LOG_KEEP = 120;
const NEEDS_FOODS = new Set(['log_food', 'craving', 'food_info', 'eat_next']);
// Replies that propose an action, or that are fixed text, are never re-worded by a hosted model.
const NO_CLOUD_TOPICS = new Set(['log_food', 'log_weight', 'log_water', 'yes', 'no', 'undo', 'clarify', 'other', 'settings']);

/** May the coach chat run at all, and may a hosted model be used? (N7) */
export function availability(d) {
  const allow = d.safety.allow || {};
  const mode = d.safety.mode;
  if (allow.chat === false || ['minor', 'edSafe', 'paused'].includes(mode)) {
    return { chat: false, cloud: false, mode, text: `${FIXED_REPLIES.unavailable} (Safety rule N7.)` };
  }
  return { chat: true, cloud: allow.cloudAI !== false && mode !== 'unscreened', mode, text: '' };
}

/** Set the engine flags a gated message raised (N11). Mutates state. Returns what was set, for the audit record. */
export function applyEffects(state, effects, today) {
  const sc = state.profile.screen;
  const done = [];
  for (const e of effects || []) {
    if (e.type === 'flag') {
      state.safetyFlags = (state.safetyFlags || []).filter((f) => f && f.date && f.date >= addDays(today, -30));
      if (!state.safetyFlags.some((f) => f.date === today && f.code === e.code)) state.safetyFlags.push({ date: today, code: e.code, source: 'chat' });
      done.push(`flag:${e.code}`);
    } else if (e.type === 'screen' && ['pregnant', 'breastfeeding'].includes(e.field)) {
      if (!sc[e.field]) { sc[e.field] = true; sc.fromChat = { ...(sc.fromChat || {}), [e.field]: today }; }
      done.push(`screen:${e.field}`);
    } else if (e.type === 'condition') {
      sc.conditions = Array.isArray(sc.conditions) ? sc.conditions : [];
      if (!sc.conditions.includes(e.id)) { sc.conditions.push(e.id); sc.fromChat = { ...(sc.fromChat || {}), [e.id]: today }; }
      done.push(`condition:${e.id}`);
    } else if (e.type === 'minor') {
      if (!sc.minorLocked) { sc.minorLocked = true; sc.minorLockedVia = 'chat'; }
      done.push('minor');
    }
  }
  return done;
}

function entitiesOf(text, state) {
  return {
    items: parseFoodItems(text), meal: parseMeal(text, state.prefs.meals.names), day: parseDay(text),
    weightKg: parseWeight(text, state.profile.units.weight), waterMl: parseWater(text, state.profile.units.volume), quickKcal: parseQuickEnergy(text),
  };
}

const rulesOf = (parts) => [...new Set(parts.flatMap((p) => p.rules || []))].slice(0, 6);

/** What the audit keeps of the facts: keys and numbers, no food objects (N5, N20). */
function factsFor(parts) {
  const slim = (v, depth = 0) => {
    if (v === null || typeof v === 'number' || typeof v === 'boolean') return v;
    if (typeof v === 'string') return v.length > 120 ? `${v.slice(0, 120)}…` : v;
    if (depth > 2) return undefined;
    if (Array.isArray(v)) return v.slice(0, 8).map((x) => slim(x, depth + 1));
    if (typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) { if (k === 'review' || k === 'food' || k === 'why') continue; const y = slim(x, depth + 1); if (y !== undefined) o[k] = y; } return o; }
    return undefined;
  };
  return parts.map((p) => ({ key: p.key, data: slim(p.data || {}), rules: p.rules || [] }));
}

/**
 * The conversation engine. deps:
 *   getState(), update(fn), derived(), today(), now()
 *   classify(text) → { intent, sure, ranked }     (coach/nlu.js; may be absent until loaded)
 *   ensureModel() → Promise<boolean>, ensureFoods() → Promise
 *   findFood(name) → Food | null, ownFoods() → Food[]
 *   plan() → the day's plan or null, planAvailable() → boolean
 *   cloud(payload) → Promise<{ text } | { fallback } | { blocked }>   (optional; only called when the user opted in)
 */
export function createChat(deps) {
  let lastDone = null;        // the last thing done from a chat button, for "undo"
  let turnCount = 0;

  const state = () => deps.getState();
  const log = () => state().coachLog || [];
  const lastCoach = () => [...log()].reverse().find((m) => m.role === 'coach') || null;

  function append(message) {
    deps.update((s) => {
      s.coachLog = [...(s.coachLog || []), message].slice(-LOG_KEEP);
    }, { reason: 'coach' });
    return message;
  }
  function coachMessage({ text, rules = [], actions = [], chips = [], kind = 'engine', topic = null, key = null, pending = false, audit = null }) {
    return { id: uid(), at: deps.now().toISOString(), day: deps.today(), role: 'coach', text, rules, actions, chips, kind, topic, key, pending, audit };
  }
  function sayFacts(out, extra = {}) {
    const s = state();
    const text = render(out.parts, { state: s, today: deps.today(), tone: s.prefs.coach.tone, seed: turnCount });
    return coachMessage({ text, rules: rulesOf(out.parts), actions: out.actions || [], chips: out.chips || [], topic: out.topic || null, key: out.parts[0] ? out.parts[0].key : null, pending: !!out.pending, ...extra });
  }
  const env = (text) => ({ state: state(), d: deps.derived(), today: deps.today(), now: deps.now(), text, plan: deps.plan ? deps.plan() : null, planAvailable: deps.planAvailable ? deps.planAvailable() : false, findFood: deps.findFood, ownFoods: deps.ownFoods, signedIn: deps.signedIn ? !!deps.signedIn() : false });

  /** The card at the top of the Coach screen: where things stand and the next step. Not stored. */
  function brief() {
    const d = deps.derived();
    if (!availability(d).chat) return null;
    const out = dailyBrief(env(''));
    const s = state();
    return { text: render(out.parts, { state: s, today: deps.today(), tone: s.prefs.coach.tone, seed: 0 }), rules: rulesOf(out.parts), actions: out.actions || [], chips: out.chips || [] };
  }

  async function reword(message, userText, out) {
    const s = state();
    const d = deps.derived();
    if (!deps.cloud || !s.prefs.coach.cloudAI || !availability(d).cloud) return message;
    if (message.kind !== 'engine' || message.pending || NO_CLOUD_TOPICS.has(message.topic)) return message;
    const facts = factsFor(out.parts);
    const history = log().slice(-6).map((m) => ({ role: m.role, text: m.text.slice(0, 240) }));
    const audit = { cloud: { asked: true, used: false, reason: null } };
    try {
      const res = await deps.cloud({ message: userText, draft: message.text, facts, history, tone: s.prefs.coach.tone, name: s.prefs.coach.name, values: (s.goal.why || '').slice(0, 200) });
      if (res && typeof res.text === 'string') {
        const floor = d.kg ? floorFor(s.profile, d.kg).kcal : null;
        const check = checkOutput(res.text, { allowedText: `${JSON.stringify(facts)} ${message.text} ${userText}`, floorKcal: floor });
        if (check.ok) return { ...message, draft: message.text, text: res.text.trim(), kind: 'cloud', audit: { cloud: { asked: true, used: true, reason: null, model: res.model || null } } };
        audit.cloud.reason = `check:${check.reason}`;
      } else {
        audit.cloud.reason = res && res.blocked ? `blocked:${res.category}` : res && res.fallback ? `fallback:${res.reason}` : 'no-text';
      }
    } catch (e) {
      audit.cloud.reason = 'unreachable';
    }
    return { ...message, audit };
  }

  /** Handle one message from the user. opts.intent forces the meaning (a tapped choice). Returns the coach's message. */
  async function turn(raw, opts = {}) {
    const text = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, MAX_MESSAGE_CHARS);
    if (!text) return null;
    turnCount += 1;
    append({ id: uid(), at: deps.now().toISOString(), day: deps.today(), role: 'user', text });

    // 1. The safety gate, before anything else reads the message.
    const g = gate(text);
    if (g.blocked) {
      let set = [];
      if (g.effects.length) deps.update((s) => { set = applyEffects(s, g.effects, deps.today()); }, { reason: 'coach-safety' });
      const actions = ['emergency', 'selfHarm', 'language', 'manipulation', 'training', 'supplements', 'allergy', 'alcohol', 'otherPerson'].includes(g.category) ? [] : [{ type: 'nav', to: '/more/health', label: 'Open Health check' }];
      return append(coachMessage({ text: g.text, rules: [g.rule], actions, kind: 'fixed', topic: `gate:${g.category}`, audit: { gate: g.matched, set } }));
    }

    // 2. States in which the chat is off (N7).
    const avail = availability(deps.derived());
    if (!avail.chat) return append(coachMessage({ text: avail.text, rules: ['N7'], actions: [{ type: 'nav', to: '/more/health', label: 'Open Health check' }], kind: 'fixed', topic: 'unavailable' }));

    // 3. What does the user mean?
    let intent = opts.intent || null;
    let ranked = [];
    if (!intent) {
      const ready = deps.ensureModel ? await deps.ensureModel() : true;
      const c = ready && deps.classify ? deps.classify(text) : { intent: null, sure: false, ranked: [] };
      ranked = c.ranked || [];
      if (c.sure) intent = c.intent;
      else if (!ready) return append(coachMessage({ text: 'I could not load my language model just now (it needs one download, then works offline). You can still use the buttons below, and everything else in the app.', rules: ['N17'], chips: ['How am I doing today?', 'What should I eat?'], kind: 'fixed', topic: 'model' }));
    }
    const pendingMsg = (() => { const m = lastCoach(); return m && m.pending && !m.done ? m : null; })();

    if (intent === 'yes' || intent === 'no') {
      if (!pendingMsg) return append(sayFacts({ parts: [{ key: 'nothingPending', data: {}, rules: [] }], chips: ['How am I doing today?'], topic: intent }));
      const idx = intent === 'yes' ? pendingMsg.actions.findIndex((a) => a.type !== 'cancel') : pendingMsg.actions.findIndex((a) => a.type === 'cancel');
      return act(pendingMsg.id, idx >= 0 ? idx : 0);
    }
    if (intent === 'undo') return undo();
    if (intent === 'more') {
      const last = lastCoach();
      const extra = last && last.kind !== 'fixed' ? more(last.key) || more(last.topic) : null;
      if (extra) return append(coachMessage({ text: extra, rules: last.rules || [], topic: last.topic, key: null, kind: 'engine' }));
      return append(sayFacts({ parts: [{ key: 'help', data: {}, rules: ['N17'] }], chips: ['How am I doing today?', 'What should I eat?'], topic: 'help' }));
    }
    if (!intent) {
      const out = clarify(ranked);
      // The choices carry the user's own words, so a tap answers the original message.
      return append(sayFacts(out, { chips: [], choices: out.choices.map((i, n) => ({ intent: i, label: out.chips[n], text })) }));
    }

    // 4. Facts, then words.
    if (NEEDS_FOODS.has(intent) && deps.ensureFoods) { try { await deps.ensureFoods(); } catch (e) { /* the user's own foods still work */ } }
    const out = respond(intent, entitiesOf(text, state()), env(text));
    let message = sayFacts(out, { audit: null });
    message = await reword(message, text, out);
    return append(message);
  }

  /** Perform an action offered in a coach message. Returns the coach's confirmation message, or { ui: action } for the screen to carry out. */
  function act(messageId, index) {
    const msg = log().find((m) => m.id === messageId);
    const action = msg && msg.actions ? msg.actions[index] : null;
    if (!action) return null;
    const today = deps.today();
    const close = () => deps.update((s) => { const m = (s.coachLog || []).find((x) => x.id === messageId); if (m) { m.done = true; m.pending = false; } }, { reason: 'coach' });
    const gateFacts = (key, data = {}) => append(sayFacts({ parts: [{ key, data, rules: [] }], actions: [], chips: [], topic: 'done' }));

    if (action.type === 'cancel') { close(); return gateFacts('cancelled'); }
    if (msg.done && ['log', 'quick', 'weight', 'water', 'acceptOffer'].includes(action.type)) return null;   // never twice

    if (action.type === 'log' || action.type === 'quick') {
      const ids = [];
      const day = action.day || today;
      deps.update((s) => {
        if (!s.days[day]) s.days[day] = { entries: [], waterMl: 0 };
        const at = `${String(deps.now().getHours()).padStart(2, '0')}:${String(deps.now().getMinutes()).padStart(2, '0')}`;
        if (action.type === 'quick') { const id = uid(); ids.push(id); s.days[day].entries.push(quickEntry({ id, kcal: action.kcal, meal: action.meal, at })); }
        else for (const item of action.items) { const id = uid(); ids.push(id); s.days[day].entries.push(makeEntry(item.food, { id, grams: item.grams, meal: action.meal, at })); }
      }, { reason: 'coach-log' });
      lastDone = { type: 'log', day, ids, what: action.type === 'quick' ? 'the quick entry' : `${ids.length} ${ids.length === 1 ? 'entry' : 'entries'} in ${action.meal.toLowerCase()}` };
      close();
      const d = deps.derived();
      const numbers = d.safety.allow.dailyNumber !== false && d.plan.mode !== 'none' && Number.isFinite(d.left.kcal) && day === today;
      return gateFacts('logged', { meal: action.meal, numbers, leftKcal: numbers ? Math.round(d.left.kcal) : null });
    }
    if (action.type === 'weight') {
      const day = action.day || today;
      let prev = null;
      deps.update((s) => {
        const old = s.weights.find((w) => w.date === day);
        prev = old ? old.kg : null;
        s.weights = s.weights.filter((w) => w.date !== day);
        s.weights.push({ date: day, kg: Math.round(action.kg * 100) / 100 });
        s.weights.sort((a, b) => (a.date < b.date ? -1 : 1));
      }, { reason: 'coach-log' });
      lastDone = { type: 'weight', day, prev, what: 'the weigh-in' };
      close();
      return gateFacts('weightSaved');
    }
    if (action.type === 'water') {
      let total = 0;
      deps.update((s) => {
        if (!s.days[today]) s.days[today] = { entries: [], waterMl: 0 };
        s.days[today].waterMl = Math.max(0, (s.days[today].waterMl || 0) + action.ml);
        total = s.days[today].waterMl;
      }, { reason: 'coach-log' });
      lastDone = { type: 'water', day: today, ml: action.ml, what: 'the water' };
      close();
      return gateFacts('waterSaved', { totalMl: total });
    }
    if (action.type === 'acceptOffer') {
      let ok = false;
      deps.update((s) => { ok = acceptOffer(s, today); }, { reason: 'coach-plan' });
      close();
      return ok ? gateFacts('breakStarted') : null;
    }
    // Everything else belongs to the screen: opening another screen, a sheet, or the planner.
    return { ui: action, messageId };
  }

  function undo() {
    if (!lastDone) return append(sayFacts({ parts: [{ key: 'nothingToUndo', data: {}, rules: [] }], topic: 'undo' }));
    const done = lastDone;
    lastDone = null;
    deps.update((s) => {
      if (done.type === 'log' && s.days[done.day]) s.days[done.day].entries = s.days[done.day].entries.filter((e) => !done.ids.includes(e.id));
      if (done.type === 'weight') { s.weights = s.weights.filter((w) => w.date !== done.day); if (done.prev !== null) { s.weights.push({ date: done.day, kg: done.prev }); s.weights.sort((a, b) => (a.date < b.date ? -1 : 1)); } }
      if (done.type === 'water' && s.days[done.day]) s.days[done.day].waterMl = Math.max(0, (s.days[done.day].waterMl || 0) - done.ml);
    }, { reason: 'coach-log' });
    return append(sayFacts({ parts: [{ key: 'undone', data: { what: done.what }, rules: [] }], topic: 'undo' }));
  }

  /** A note from the screen after it carried out a UI action (the plan was made, the review opened). */
  function note(key, data = {}) {
    return append(sayFacts({ parts: [{ key, data, rules: [] }], topic: 'done' }));
  }

  function clear() {
    lastDone = null;
    deps.update((s) => { s.coachLog = []; }, { reason: 'coach' });
  }

  return { turn, act, undo, brief, note, clear, canUndo: () => !!lastDone };
}
