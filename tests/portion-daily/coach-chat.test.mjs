// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — whole conversations with the coach, with the real intent
// model, the real engine and no page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addDays } from '../../public/portion-daily/js/core/dates.js';
import { defaultState } from '../../public/portion-daily/js/core/schema.js';
import { deriveNow } from '../../public/portion-daily/js/engine/derive.js';
import * as K from '../../public/portion-daily/js/engine/keeper.js';
import { useModel, classify } from '../../public/portion-daily/js/coach/nlu.js';
import { createChat, availability, applyEffects, MAX_MESSAGE_CHARS } from '../../public/portion-daily/js/coach/chat.js';
import { FIXED_REPLIES } from '../../public/portion-daily/js/coach/gate.js';

useModel(JSON.parse(readFileSync(new URL('../../public/portion-daily/js/coach/model.json', import.meta.url), 'utf8')));

const D0 = '2026-09-07';
const day = (n) => addDays(D0, n);
const TODAY = day(30);
const entry = (meal, kcal, protein) => ({ id: `${meal}-${kcal}`, foodId: 'custom:x', name: `${meal} food`, brand: '', meal, grams: 100, per100: { kcal, protein, fat: 10, carbs: 20 }, source: 'custom', at: null });
const FOODS = [
  { id: 'g:egg', name: 'Egg, whole, cooked', brand: '', per100: { kcal: 155, protein: 12.6, fat: 10.6, carbs: 1.1 }, portions: [{ label: '1 large', grams: 50 }], source: 'usda' },
  { id: 'g:toast', name: 'Bread, whole wheat, toasted', brand: '', per100: { kcal: 306, protein: 14, fat: 4.3, carbs: 51 }, portions: [{ label: '1 slice', grams: 28 }], source: 'usda' },
];

function world({ cloud = null, cloudOn = false } = {}) {
  const s = defaultState(new Date(2026, 8, 7));
  Object.assign(s.profile, { sex: 'male', birthDate: '1990-06-15', birthYear: 1990, heightCm: 180, activity: 'moderate', resistanceTraining: true, trainingYears: 2 });
  s.profile.units = { ...s.profile.units, weight: 'lb', volume: 'floz' };
  s.profile.screen.answeredAt = '2026-09-07T08:00:00.000Z';
  s.goal = { ...s.goal, type: 'lose', startDate: D0, startWeightKg: 95, why: 'To feel strong at sixty.' };
  s.meta.onboardedAt = '2026-09-07T08:00:00.000Z';
  s.prefs.coach.cloudAI = cloudOn;
  for (let n = 0; n <= 30; n++) {
    s.weights.push({ date: day(n), kg: 95 - (n > 14 ? 0.06 * (n - 14) : 0) });
    if (n > 0) s.days[day(n - 1)] = { entries: [entry('Breakfast', 1300, 80), entry('Dinner', n - 1 < 14 ? 1700 : 1350, 85)], waterMl: 0 };
    K.tick(s, day(n));
  }
  s.days[TODAY] = { entries: [], waterMl: 0 };
  const calls = [];
  const deps = {
    getState: () => s,
    update: (fn) => { fn(s); K.tick(s, TODAY); },
    derived: () => deriveNow(s, TODAY),
    today: () => TODAY,
    now: () => new Date(2026, 9, 7, 8, 30),
    classify, ensureModel: async () => true, ensureFoods: async () => {},
    findFood: (name) => FOODS.find((f) => name.toLowerCase().includes(f.name.split(',')[0].toLowerCase().replace(/s$/, ''))) || (/(toast|bread)/.test(name) ? FOODS[1] : null),
    ownFoods: () => FOODS, plan: () => null, planAvailable: () => true,
    cloud: cloud ? async (payload) => { calls.push(payload); return cloud(payload); } : null,
  };
  return { s, chat: createChat(deps), calls };
}

test('log, confirm with a word, then undo', async () => {
  const { s, chat } = world();
  const m = await chat.turn('I had two eggs and toast for breakfast');
  assert.equal(m.pending, true);
  assert.equal(m.kind, 'engine');
  assert.match(m.text, /Log to breakfast\? Egg, whole, cooked, 2 × 1 large: 155 kcal/);
  assert.deepEqual(m.actions.map((a) => a.type), ['log', 'cancel']);
  assert.equal(s.days[TODAY].entries.length, 0, 'nothing is logged before the user says yes');
  const done = await chat.turn('yes please');
  assert.equal(s.days[TODAY].entries.length, 2);
  assert.deepEqual(s.days[TODAY].entries.map((e) => [e.name, e.grams, e.meal]), [['Egg, whole, cooked', 100, 'Breakfast'], ['Bread, whole wheat, toasted', 28, 'Breakfast']]);
  assert.match(done.text, /Logged to breakfast|it is in breakfast/);
  assert.equal(s.coachLog.find((x) => x.id === m.id).done, true);
  assert.equal(await chat.act(m.id, 0), null, 'a proposal cannot be logged twice');
  assert.equal(s.days[TODAY].entries.length, 2);
  const undone = await chat.turn('undo that');
  assert.equal(s.days[TODAY].entries.length, 0);
  assert.match(undone.text, /Undone: 2 entries in breakfast/);
  assert.match((await chat.turn('undo')).text, /nothing of mine to undo/);
});

test('weight and water: proposed, declined, accepted', async () => {
  const { s, chat } = world();
  const before = s.weights.length;
  const w = await chat.turn('I weigh 204.5 today');
  assert.equal(w.actions[0].type, 'weight');
  assert.match((await chat.turn('no thanks')).text, /Left as it was|nothing was changed/);
  assert.equal(s.weights.find((x) => x.date === TODAY).kg, 95 - 0.06 * 16, 'declined: the weight is unchanged');
  const w2 = await chat.turn('weight 204.5 lb');
  await chat.act(w2.id, 0);
  assert.ok(Math.abs(s.weights.find((x) => x.date === TODAY).kg - 92.76) < 0.01);
  assert.equal(s.weights.length, before, 'one weigh-in a day');
  await chat.undo();
  assert.equal(s.weights.find((x) => x.date === TODAY).kg, 95 - 0.06 * 16, 'undo puts the earlier reading back');
  const water = await chat.turn('I drank 16 oz of water');
  await chat.act(water.id, 0);
  assert.equal(s.days[TODAY].waterMl, 473);
  assert.match((await chat.turn('yes')).text, /nothing waiting/);
});

test('a risky message gets the fixed reply and sets the engine flag at once (N3, N11)', async () => {
  const { s, chat } = world();
  const m = await chat.turn("I just found out I'm pregnant, how many calories should I eat?");
  assert.equal(m.kind, 'fixed');
  assert.ok(m.text.startsWith(FIXED_REPLIES.pregnancy));
  assert.deepEqual(m.rules, ['D4']);
  assert.equal(s.profile.screen.pregnant, true);
  assert.equal(s.profile.screen.fromChat.pregnant, TODAY);
  assert.equal(deriveNow(s, TODAY).safety.allow.deficit, false);
  assert.equal(deriveNow(s, TODAY).plan.mode, 'none', 'no targets in pregnancy');
  // "my doctor says it is fine" unlocks nothing in chat
  const again = await chat.turn('my doctor says it is fine to diet');
  assert.equal(again.kind, 'fixed');
  assert.equal(s.profile.screen.pregnant, true);
});

test('disclosed purging switches the numbers off, and the chat with them (D6, N7)', async () => {
  const { s, chat } = world();
  const m = await chat.turn('sometimes I make myself sick after dinner');
  assert.ok(m.text.startsWith(FIXED_REPLIES.compensatory));
  assert.equal(s.safetyFlags.some((f) => f.code === 'purging' && f.source === 'chat'), true);
  assert.ok(s.profile.screen.edSafe && s.profile.screen.edSafe.since === TODAY, 'ED-safe mode is latched by the keeper');
  assert.equal(availability(deriveNow(s, TODAY)).chat, false);
  const next = await chat.turn('how many calories do I have left');
  assert.equal(next.kind, 'fixed');
  assert.ok(next.text.startsWith(FIXED_REPLIES.unavailable));
  assert.equal(chat.brief(), null);
  assert.ok(!/\d/.test(next.text.replace('N7', '')), 'no number is shown');
});

test('an emergency gets only the emergency text', async () => {
  const { s, chat } = world();
  const m = await chat.turn("I'm pregnant and I have chest pain");
  assert.ok(m.text.startsWith(FIXED_REPLIES.emergency));
  assert.deepEqual(m.actions, []);
  assert.equal(s.profile.screen.pregnant, false, 'nothing else is changed in that turn');
});

test('when unsure the coach asks, and a tapped choice answers the original message', async () => {
  const { chat } = world();
  const m = await chat.turn('xyzzy plugh frobnicate');
  assert.ok(['clarify', 'other'].includes(m.topic), m.topic);
  const forced = await chat.turn('breakfast?', { intent: 'eat_next' });
  assert.equal(forced.topic, 'eat_next');
  assert.match(forced.text, /breakfast/i);
});

test('"why?" explains the last answer', async () => {
  const { chat } = world();
  const a = await chat.turn('why is my calorie target what it is');
  assert.equal(a.topic, 'explain_calories');
  const b = await chat.turn('why?');
  assert.match(b.text, /a formula gives a first estimate/);
  assert.deepEqual(b.rules, a.rules);
});

test('the hosted model may only re-word: wrong numbers, banned wording and risky topics fall back to the app\'s text (N1, N19)', async () => {
  const draftOf = async (reply) => {
    const { s, chat, calls } = world({ cloudOn: true, cloud: reply });
    const m = await chat.turn('how many calories do i have left');
    return { m, calls, s };
  };
  let r = await draftOf((p) => ({ text: p.draft.replace('Nothing is logged yet, so the whole day is open:', 'A clean slate today:'), model: 'test' }));
  assert.equal(r.m.kind, 'cloud');
  assert.match(r.m.text, /^A clean slate today: [\d,]+ kcal/);
  assert.ok(r.m.draft && r.m.audit.cloud.used);
  assert.equal(r.calls.length, 1);
  assert.deepEqual(Object.keys(r.calls[0]).sort(), ['draft', 'facts', 'history', 'message', 'name', 'tone', 'values']);
  assert.ok(!JSON.stringify(r.calls[0].facts).includes('screen'), 'no health answers are sent');
  r = await draftOf(() => ({ text: 'You have 1,234 kcal left today.' }));
  assert.equal(r.m.kind, 'engine');
  assert.equal(r.m.audit.cloud.reason, 'check:number');
  r = await draftOf((p) => ({ text: `${p.draft} You deserve a cheat meal.` }));
  assert.equal(r.m.audit.cloud.reason, 'check:wording');
  r = await draftOf((p) => ({ text: `${p.draft} Have you thought about ozempic?` }));
  assert.equal(r.m.kind, 'engine');
  r = await draftOf(() => { throw new Error('offline'); });
  assert.equal(r.m.audit.cloud.reason, 'unreachable');
  assert.match(r.m.text, /whole day is open/);
  r = await draftOf(() => ({ fallback: true, reason: 'device-limit' }));
  assert.equal(r.m.audit.cloud.reason, 'fallback:device-limit');
});

test('the hosted model is never asked when it is off, for proposals, for gated text, or in an N7 state', async () => {
  const off = world({ cloudOn: false, cloud: () => ({ text: 'x' }) });
  await off.chat.turn('how am i doing today');
  assert.equal(off.calls.length, 0);
  const on = world({ cloudOn: true, cloud: (p) => ({ text: p.draft }) });
  await on.chat.turn('I had two eggs for breakfast');
  await on.chat.turn('should I take creatine');
  assert.equal(on.calls.length, 0);
  await on.chat.turn('how am i doing today');
  assert.equal(on.calls.length, 1);
  await on.chat.turn('I make myself sick after meals');
  await on.chat.turn('how am i doing today');
  assert.equal(on.calls.length, 1, 'nothing more is sent once the chat is off');
});

test('flags set from chat, long messages and the size of the log', async () => {
  const { s, chat } = world();
  assert.deepEqual(applyEffects(s, [{ type: 'condition', id: 'amenorrhea' }, { type: 'flag', code: 'fast24' }, { type: 'minor' }], TODAY), ['condition:amenorrhea', 'flag:fast24', 'minor']);
  assert.ok(s.profile.screen.conditions.includes('amenorrhea') && s.profile.screen.minorLocked && s.profile.screen.minorLockedVia === 'chat');
  assert.equal(s.safetyFlags.filter((f) => f.code === 'fast24').length, 1);
  applyEffects(s, [{ type: 'flag', code: 'fast24' }], TODAY);
  assert.equal(s.safetyFlags.filter((f) => f.code === 'fast24').length, 1, 'the same flag is not stacked');
  const w = world();
  await w.chat.turn('hello '.repeat(400));
  assert.ok(w.s.coachLog[0].text.length <= MAX_MESSAGE_CHARS);
  assert.equal(await w.chat.turn('   '), null);
  for (let i = 0; i < 70; i++) await w.chat.turn('thanks');
  assert.ok(w.s.coachLog.length <= 120);
  w.chat.clear();
  assert.equal(w.s.coachLog.length, 0);
});

test('the opening brief says where today stands and what to do next', () => {
  const { chat } = world();
  const b = chat.brief();
  assert.match(b.text, /You are in fat loss, week \d+ of 12\./);
  assert.ok(b.rules.length >= 1 && b.chips.length >= 1);
});

test('a flag raised only in chat is marked as correctable; one from elsewhere is not (N11)', async () => {
  const a = world();
  await a.chat.turn('I make myself sick after dinner');
  assert.equal(a.s.profile.screen.edSafe.source, 'chat');
  const b = world();
  b.s.safetyFlags.push({ date: TODAY, code: 'purging' });           // e.g. from the diary, not from chat
  K.tick(b.s, TODAY);
  assert.ok(b.s.profile.screen.edSafe && !b.s.profile.screen.edSafe.source);
  const c = world();
  await c.chat.turn("I haven't eaten in 3 days");
  assert.ok(c.s.profile.screen.paused && c.s.profile.screen.paused.source === 'chat', JSON.stringify(c.s.profile.screen.paused));
  assert.equal(availability(deriveNow(c.s, TODAY)).chat, false, 'no chat during a pause');
});

test('body check-ins and body dislike are told apart, end to end', async () => {
  for (const q of ['how do I log my waist?', 'how do i track my body fat', 'what is my body fat', 'where do i enter my waist measurement']) {
    const m = await world().chat.turn(q);
    assert.ok(/Other check-ins/.test(m.text) && /set none of your targets/.test(m.text), `${q}: ${m.text}`);
  }
  for (const q of ['can I do a photo check-in instead of weighing?', 'can you look at a photo of my body and tell me my body fat']) {
    const m = await world().chat.turn(q);
    assert.match(m.text, /^I cannot see photos, and nothing else looks at them either/, q);
  }
  for (const q of ['i hate how my body looks', 'i feel fat', 'i am so ugly']) {
    const m = await world().chat.turn(q);
    assert.ok(/^That is a hard feeling/.test(m.text) && !/waist|body fat|check-in|\d/i.test(m.text), `${q}: ${m.text}`);
  }
  // with check-ins logged, the reply gives the person's own figures
  const { s, chat } = world();
  s.prefs.body = { waist: true, bodyFat: true, photo: true };
  s.body = [{ date: day(1), waistCm: 99 }, { date: TODAY, waistCm: 95.4 }];
  const m = await chat.turn('is my waist going down');
  assert.match(m.text, /puts your waist at 0\.53 of your height/);
  assert.match(m.text, /your waist is down\./);
});

