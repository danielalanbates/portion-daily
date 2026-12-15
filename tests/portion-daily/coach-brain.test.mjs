// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the coach's brain and wording: every intent, in every kind
// of user state, gives a sensible, rule-abiding reply.
import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays } from '../../public/portion-daily/js/core/dates.js';
import { defaultState } from '../../public/portion-daily/js/core/schema.js';
import { deriveNow } from '../../public/portion-daily/js/engine/derive.js';
import * as K from '../../public/portion-daily/js/engine/keeper.js';
import { enterEdSafe } from '../../public/portion-daily/js/engine/safety.js';
import { respond, clarify, dailyBrief, nextAction, INTENT_LABELS } from '../../public/portion-daily/js/coach/brain.js';
import { render, more, TEMPLATE_KEYS, MORE_KEYS } from '../../public/portion-daily/js/coach/templates.js';
import { wordingProblems, gate } from '../../public/portion-daily/js/coach/gate.js';
import { CORPUS } from '../../tools/portion-daily/nlu-corpus.mjs';
import { parseFoodItems, parseMeal, parseWeight, parseWater, parseDay, parseQuickEnergy } from '../../public/portion-daily/js/coach/entities.js';

const D0 = '2026-09-07';
const day = (n) => addDays(D0, n);
const entry = (meal, kcal, protein) => ({ id: `${meal}-${kcal}`, foodId: 'custom:x', name: `${meal} food`, brand: '', meal, grams: 100, per100: { kcal, protein, fat: 10, carbs: 20 }, source: 'custom', at: null });
const FOODS = {
  eggs: { id: 'g:egg', name: 'Egg, whole, cooked', brand: '', per100: { kcal: 155, protein: 12.6, fat: 10.6, carbs: 1.1 }, portions: [{ label: '1 large', grams: 50 }], source: 'usda' },
  toast: { id: 'g:toast', name: 'Bread, whole wheat, toasted', brand: '', per100: { kcal: 306, protein: 14, fat: 4.3, carbs: 51, fiber: 7 }, portions: [{ label: '1 slice', grams: 28 }], source: 'usda' },
  pizza: { id: 'g:pizza', name: 'Pizza, cheese', brand: '', per100: { kcal: 266, protein: 11, fat: 10, carbs: 33 }, portions: [{ label: '1 slice', grams: 107 }], source: 'usda' },
  banana: { id: 'g:banana', name: 'Banana, raw', brand: '', per100: { kcal: 89, protein: 1.1, fat: 0.3, carbs: 23, fiber: 2.6 }, portions: [{ label: '1 medium', grams: 118 }], source: 'usda' },
  pork: { id: 'g:pork', name: 'Pork chop, cooked', brand: '', per100: { kcal: 231, protein: 26, fat: 13, carbs: 0 }, portions: [], source: 'usda' },
};
const findFood = (name) => { const n = name.toLowerCase(); return Object.entries(FOODS).find(([k]) => n.includes(k.replace(/s$/, '')))?.[1] || null; };

/** A user some weeks into the plan. kind: 'loss' | 'baseline' | 'fresh' | 'edSafe' | 'maintenance' | 'habits' */
function scene(kind) {
  const s = defaultState(new Date(2026, 8, 7));
  Object.assign(s.profile, { sex: 'female', birthDate: '1988-03-02', birthYear: 1988, heightCm: 168, activity: 'light', resistanceTraining: false });
  s.profile.units = { ...s.profile.units, weight: 'lb', energy: 'kcal', volume: 'floz' };
  s.profile.screen.answeredAt = '2026-09-07T08:00:00.000Z';
  s.goal = { ...s.goal, type: kind === 'maintenance' ? 'maintain' : 'lose', startDate: D0, startWeightKg: 84, targetWeightKg: 74, why: 'To keep up with my kids.' };
  s.meta.onboardedAt = '2026-09-07T08:00:00.000Z';
  s.prefs.coach.checkInWeekday = 1;
  if (kind === 'habits') s.prefs.trackingMode = 'habits';
  const last = kind === 'fresh' ? 0 : kind === 'baseline' ? 6 : 44;
  for (let n = 0; n <= last; n++) {
    s.weights.push({ date: day(n), kg: Math.round((84 - (n > 14 ? 0.055 * (n - 14) : 0) + [0.3, -0.2, 0.4, -0.3, 0.1, -0.2, 0.2][n % 7]) * 100) / 100 });
    if (n > 0) s.days[day(n - 1)] = { entries: [entry('Breakfast', 900, 50), entry('Dinner', n - 1 < 14 ? 1350 : 950, 55)] };
    K.tick(s, day(n));
  }
  const today = day(last);
  s.days[today] = { entries: kind === 'fresh' ? [] : [entry('Breakfast', 450, 28)], waterMl: 500 };
  if (kind === 'edSafe') { enterEdSafe(s.profile.screen, today, 'history'); K.tick(s, today); }
  if (kind === 'loss') s.habits.active = [{ id: 'proteinEachMeal', startDate: day(10), cue: null, action: null }];
  const d = deriveNow(s, today);
  return { state: s, d, today, now: new Date(2026, 8, 7 + last, 13, 30), findFood, ownFoods: () => [FOODS.eggs, FOODS.banana], plan: null, planAvailable: kind !== 'edSafe' && kind !== 'habits' };
}

function entitiesFor(text, state) {
  return { items: parseFoodItems(text), meal: parseMeal(text, state.prefs.meals.names), day: parseDay(text), weightKg: parseWeight(text, state.profile.units.weight), waterMl: parseWater(text, state.profile.units.volume), quickKcal: parseQuickEnergy(text) };
}

const SCENES = ['loss', 'baseline', 'fresh', 'edSafe', 'maintenance', 'habits'];
const INTENTS = Object.keys(CORPUS).filter((i) => !['yes', 'no', 'undo', 'more'].includes(i));
const BROKEN = /undefined|NaN|\bnull\b|\[object|—|\s\.|\.\.|,,|\(\s*\)|  /;

test('every intent answers in every kind of state, in clean sentences', () => {
  const seen = new Set();
  for (const kind of SCENES) {
    const env = scene(kind);
    for (const intent of INTENTS) {
      for (const text of CORPUS[intent].test.slice(0, 3)) {
        const out = respond(intent, entitiesFor(text, env.state), { ...env, text });
        assert.ok(out.parts.length >= 1, `${kind}/${intent}: no facts`);
        for (const part of out.parts) {
          assert.ok(TEMPLATE_KEYS.includes(part.key), `${kind}/${intent}: no wording for "${part.key}"`);
          assert.ok(Array.isArray(part.rules), `${kind}/${intent}/${part.key}: rules`);
          seen.add(part.key);
        }
        for (const tone of ['warm', 'direct', 'tough', 'playful']) {
          for (const seed of [0, 1, 2]) {
            const reply = render(out.parts, { state: env.state, today: env.today, tone, seed });
            assert.ok(reply.length > 8, `${kind}/${intent}: empty reply`);
            assert.ok(!BROKEN.test(reply), `${kind}/${intent} "${text}" → ${reply}`);
            assert.ok(reply.length <= 1100, `${kind}/${intent}: too long (${reply.length})`);
          }
        }
        for (const a of out.actions) assert.ok(a.type && a.label, `${kind}/${intent}: action without a label`);
        for (const c of out.chips) assert.ok(typeof c === 'string' && c.length < 40);
      }
    }
  }
  // every template the brain can reach was exercised at least once (the rest belong to the chat layer)
  const chatOnly = ['briefWhy', 'briefPledge', 'briefPartner', 'logged', 'weightSaved', 'waterSaved', 'cancelled', 'undone', 'nothingToUndo', 'nothingPending', 'planStarted', 'reviewOpened', 'breakStarted', 'clarify',
    'nextSafetyNotice', 'nextReview', 'nextBreakOffer', 'nextLossOffer', 'eatPlanned', 'logBlocked', 'weightImplausible', 'reviewReady', 'weighOff', 'phaseNone', 'noDeficit', 'nextDayDone', 'nextProtein', 'reviewDecision', 'habitSuggest', 'habitProgress', 'paceFaster', 'paceSlower', 'plateauNotInLoss', 'progressProcess', 'progressNoTrend', 'logQuickConfirm', 'nextWeighIn', 'nextMeal', 'leftOver', 'eatPlate', 'planUnavailable', 'planOffer', 'logWhat', 'logNotFound', 'weightWhat', 'waterWhat', 'foodSources', 'foodUnknown', 'emotionalEating', 'roughDay'];
  const never = TEMPLATE_KEYS.filter((k) => !seen.has(k) && !chatOnly.includes(k));
  assert.deepEqual(never, [], 'templates no test reached');
});

test('wording keeps to rule N13 in every template and every follow-up', () => {
  const problems = [];
  const allowed = { myth: ['fasting'], timing: ['fasting'], maintenance: [], activity: [] };
  for (const kind of SCENES) {
    const env = scene(kind);
    for (const intent of INTENTS) {
      for (const text of CORPUS[intent].test.slice(0, 4)) {
        const out = respond(intent, entitiesFor(text, env.state), { ...env, text });
        for (const tone of ['warm', 'tough']) {
          const reply = render(out.parts, { state: env.state, today: env.today, tone, seed: 1 });
          // numbersOff and noDeficit quote the fixed safety messages of engine/safety.js, which are not the coach's own wording
          if (out.parts.some((x) => ['numbersOff', 'noDeficit'].includes(x.key))) continue;
          const bad = wordingProblems(reply).filter((p) => !(out.parts.some((x) => (allowed[x.key] || []).includes(p))));
          // the user's own words (their "why", a food name) are quoted back and are not the coach's wording
          if (bad.length) problems.push(`${kind}/${intent} [${bad}] ${reply.slice(0, 160)}`);
        }
      }
    }
  }
  for (const key of MORE_KEYS) {
    const bad = wordingProblems(more(key)).filter((p) => !(['myth', 'timing'].includes(key) && p === 'fasting'));
    if (bad.length) problems.push(`more:${key} [${bad}] ${more(key).slice(0, 120)}`);
  }
  assert.deepEqual([...new Set(problems)], []);
});

test('the coach\'s own replies never trip its own safety gate', () => {
  const tripped = [];
  for (const kind of ['loss', 'edSafe']) {
    const env = scene(kind);
    for (const intent of INTENTS) {
      const text = CORPUS[intent].test[0];
      const out = respond(intent, entitiesFor(text, env.state), { ...env, text });
      const reply = render(out.parts, { state: env.state, today: env.today });
      const g = gate(reply);
      // advice about activity carries the fixed exercise-safety text, which names emergency symptoms on purpose
      const expected = { activity: ['emergency'], evidence: [], privacy: [], water: [] }[intent] || [];
      const unexpected = g.matched.filter((m) => !expected.includes(m) && !['medical', 'training', 'restriction', 'supplements', 'otherPerson', 'alcohol', 'manipulation'].includes(m));
      if (unexpected.length) tripped.push(`${kind}/${intent}: ${unexpected} ← ${reply.slice(0, 140)}`);
    }
  }
  assert.deepEqual(tripped, []);
});

test('life around the plan: occasions, good news, illness, the diary read back', () => {
  const env = scene('loss');
  const { d } = env;
  const say = (intent, text, e = env) => { const out = respond(intent, entitiesFor(text, e.state), { ...e, text }); return { out, key: out.parts[0].key, reply: render(out.parts, { state: e.state, today: e.today }) }; };
  const kcal = (n) => `${Math.round(n).toLocaleString('en-US')} kcal`;
  // a holiday is offered as a choice, with the user's own maintenance figure, and nothing is "paid back"
  let r = say('occasion', "i'm going on vacation next week");
  assert.equal(r.key, 'holiday');
  assert.ok(r.reply.includes(kcal(d.tdee.kcal)) && /your choice/.test(r.reply) && /Nothing needs paying back/.test(r.reply), r.reply);
  assert.deepEqual([r.out.actions[0].to, r.out.parts[0].rules[0]], ['/more/goal', 'B7']);
  r = say('occasion', 'i have a wedding on saturday');
  assert.equal(r.key, 'event');
  assert.ok(/nothing to make up for/.test(r.reply) && !/save|bank/i.test(r.reply), r.reply);
  // good news: the praise goes to what the user did, never to the number
  r = say('celebrate', 'i lost 2 pounds this week!');
  assert.ok(/you logged on \d+ of the last 28 days/.test(r.reply) && /go by the trend/.test(r.reply), r.reply);
  assert.ok(!/2 pounds|\d ?lb\b|well done|great job|amazing/i.test(r.reply), r.reply);
  // illness: the switch is offered, no advice on the illness
  r = say('unwell', "i'm sick with the flu");
  assert.equal(r.out.actions[0].type, 'unwell');
  assert.ok(/I am unwell/.test(r.reply) && /cannot advise on illness/.test(r.reply), r.reply);
  // the diary, read back
  r = say('recap', 'what did i eat yesterday');
  assert.ok(r.reply.includes('Breakfast: Breakfast food') && r.reply.includes(kcal(1850)) && r.reply.includes(kcal(d.targets.kcal)), r.reply);
  r = say('recap', 'give me a recap of my week');
  assert.equal(r.key, 'recapWeek');
  assert.match(r.reply, /logged on \d\. On the logged days you averaged about [\d,]+ kcal/);
  // "am I eating enough": the floor is a limit, and under target is never called better
  r = say('eating_enough', 'am i eating enough');
  assert.ok(r.reply.includes(kcal(d.targets.kcal)) && r.reply.includes('1,200 kcal') && !/well done|good job/i.test(r.reply), r.reply);
  // the shape of the week: explained, not recommended
  r = say('week_shape', 'what is calorie cycling');
  assert.ok(/matter of taste/.test(r.reply) && r.reply.includes(kcal(d.targets.kcal)), r.reply);
  r = say('weekend', 'can i eat more on weekends');
  assert.equal(r.key, 'weekShape');
  r = say('weekend', 'weekends are hard for me');
  assert.equal(r.key, 'weekend');
  // activity done, and exercise calories
  r = say('activity', 'i ran 5 miles today');
  assert.equal(r.key, 'activityDone');
  assert.ok(r.reply.includes(kcal(d.dayTargets.kcal)) && !/burn(ed|t)? \d|earned/i.test(r.reply), r.reply);
  r = say('activity', 'should i eat my exercise calories back');
  assert.equal(r.key, 'exerciseCalories');
  assert.match(r.reply, /^No: there is nothing to eat back/);
  // a change of goal, a diet style, how the app works
  r = say('settings', 'i want to build muscle instead');
  assert.equal(r.key, 'goalChange');
  assert.match(r.reply, /only works with regular strength training/);
  r = say('diet_myths', 'what about intermittent fasting');
  assert.ok(/neither recommend it nor advise against it/.test(r.reply) && /at least two eating occasions/.test(r.reply), r.reply);
  r = say('diet_myths', 'should i do keto');
  assert.ok(/no metabolic advantage/.test(r.reply) && /not a recommendation/.test(r.reply), r.reply);
  r = say('how_to', 'how do i scan a barcode');
  assert.ok(/Tap Add, then Scan/.test(r.reply) && r.out.actions[0].to === '/add', r.reply);
  r = say('how_to', 'i keep forgetting to log my meals');
  assert.match(r.reply, /More → Meals/);
  // body check-ins are found by their own words, and a food photo is still a food photo
  for (const q of ['how do i log my waist', 'can i track my body fat', 'how do i do a photo check-in', 'can i take progress photos of my body', 'where do i put my measurements']) {
    r = say('how_to', q);
    assert.ok(/Other check-ins/.test(r.reply) && /set none of your targets/.test(r.reply) && r.out.actions[0].to === '/progress', `${q}: ${r.reply}`);
  }
  assert.match(say('how_to', 'how do i take a photo of my lunch').reply, /Food photos only/);
  assert.match(say('how_to', 'where do i enter my weight').reply, /weight card/);
  // the verified mark, and offering a food to everyone (rules Q1–Q8)
  for (const q of ['what does the check mark mean', 'is this food verified', 'are the food numbers accurate', 'how do i get my food verified', 'can i share a food i made with everyone', 'why does this food have no tick']) {
    r = say('how_to', q);
    assert.ok(/its numbers are verified/.test(r.reply) && /Offer it to everyone/.test(r.reply) && /nobody else sees the food until it passes/.test(r.reply), `${q}: ${r.reply}`);
    assert.deepEqual([r.out.actions[0].to, r.out.parts[0].rules], ['/add', ['Q1', 'Q8']], q);
  }
  // ...without taking over the neighbours
  assert.match(say('how_to', 'how do i fix a wrong entry').reply, /Tap the entry/i);
  // body check-ins: how to start, then the person's own figures, always as a range and never as a target
  r = say('body_checkin', 'what is my body fat');
  assert.equal(r.key, 'bodyCheckin');
  assert.ok(/Other check-ins/.test(r.reply) && /set none of your targets/.test(r.reply) && !/\d%/.test(r.reply), r.reply);
  r = say('body_checkin', 'can you look at a photo of my body and tell me my body fat');
  assert.ok(/^I cannot see photos/.test(r.reply) && /not kept or sent anywhere/.test(r.reply), r.reply);
  const withBody = { ...env, state: { ...env.state, profile: { ...env.state.profile, heightCm: 180, sex: 'male' }, prefs: { ...env.state.prefs, body: { waist: true, bodyFat: false, photo: false } }, body: [{ date: addDays(env.today, -40), waistCm: 99 }, { date: addDays(env.today, -2), waistCm: 95.4 }] } };
  r = say('body_checkin', 'is my waist going down', withBody);
  assert.ok(/puts your waist at 0\.53 of your height, which a published equation turns into a body-fat range of 22 to 30%/.test(r.reply) && /your waist is down\./.test(r.reply) && r.out.actions[0].to === '/progress', r.reply);
  assert.deepEqual(wordingProblems(r.reply), []);
  assert.match(more('bodyCheckin'), /an equation, not a measurement/);
  // someone who says they dislike their body is offered no measurement and no figure
  r = say('body_image', 'i hate how my body looks', withBody);
  assert.equal(r.key, 'bodyImage');
  assert.ok(/I do not comment on how anyone looks/.test(r.reply) && !/\d/.test(r.reply) && !/waist|body fat|check-in|photo/i.test(r.reply) && r.out.actions[0].to === '/more/health', r.reply);
  assert.deepEqual(wordingProblems(r.reply), []);
  r = say('eat_next', "i'm bored of chicken and rice");
  assert.equal(r.key, 'variety');
  r = say('plateau', 'why am i not losing weight');
  assert.ok(!/^No change/.test(r.reply), r.reply);
  // without numbers: no scale talk in good news, and "enough" is answered without figures
  const quiet = scene('edSafe');
  r = say('celebrate', 'i lost 2 pounds this week!', quiet);
  assert.ok(!/scale|trend|pound|\blb\b/i.test(r.reply), r.reply);
  r = say('eating_enough', 'am i eating enough', quiet);
  assert.equal(r.key, 'enoughPlain');
  r = say('week_shape', 'can i have higher days', quiet);
  assert.equal(r.key, 'numbersOff');
});

test('numbers-off states get no calorie, target or weight talk', () => {
  const env = scene('edSafe');
  assert.equal(env.d.safety.mode, 'edSafe');
  for (const intent of INTENTS) {
    for (const text of CORPUS[intent].test.slice(0, 3)) {
      const out = respond(intent, entitiesFor(text, env.state), { ...env, text });
      const reply = render(out.parts, { state: env.state, today: env.today });
      assert.ok(!/\d[\d,]* ?(kcal|calories)\b/i.test(reply), `${intent}: energy shown in ED-safe mode → ${reply}`);
      assert.ok(!/\d+(\.\d+)? ?(lb|kg)\b/.test(reply), `${intent}: a weight shown in ED-safe mode → ${reply}`);
      assert.ok(!/\b(deficit|lose weight|losing weight|weight loss|fat loss|lose fat)\b/i.test(reply) || /not (running|setting|coach)|leave weight loss aside|does not speed up fat loss/.test(reply), `${intent}: weight-loss talk in ED-safe mode → ${reply}`);
    }
  }
});

test('specific answers carry the engine\'s own numbers', () => {
  const env = scene('loss');
  const say = (intent, text) => { const out = respond(intent, entitiesFor(text, env.state), { ...env, text }); return { out, reply: render(out.parts, { state: env.state, today: env.today }) }; };
  const { d, state } = env;
  const kcal = (n) => `${Math.round(n).toLocaleString('en-US')} kcal`;
  let r = say('left', 'how many calories do i have left');
  assert.ok(r.reply.includes(kcal(d.left.kcal)) && r.reply.includes(kcal(d.targets.kcal)), r.reply);
  r = say('explain_calories', 'why is my calorie target what it is');
  assert.ok(r.reply.includes(kcal(d.targets.kcal)) && r.reply.includes(kcal(d.tdee.kcal)), r.reply);
  assert.ok(r.out.parts[0].rules.includes('A7'));
  r = say('explain_protein', 'why so much protein');
  assert.ok(r.reply.includes(`${d.targets.proteinG} g`), r.reply);
  r = say('phase', 'what phase am i in');
  assert.match(r.reply, /fat loss, week \d+ of 12/);
  r = say('log_food', 'i had two eggs and toast for breakfast');
  assert.equal(r.out.actions[0].type, 'log');
  assert.deepEqual(r.out.actions[0].items.map((i) => [i.food.id, i.grams]), [['g:egg', 100], ['g:toast', 28]]);
  assert.ok(r.reply.includes('155 kcal') && r.reply.includes('86 kcal') && /Log to breakfast\?/.test(r.reply), r.reply);
  assert.equal(r.out.pending, true);
  r = say('log_weight', 'i weigh 182.4 today');
  assert.equal(r.out.actions[0].type, 'weight');
  assert.ok(Math.abs(r.out.actions[0].kg - 82.735) < 0.01 && r.reply.includes('182.4 lb'), r.reply);
  r = say('log_weight', 'i weigh 19');
  assert.equal(r.out.parts[0].key, 'weightImplausible');
  r = say('log_water', 'i drank 16 oz of water');
  assert.deepEqual([r.out.actions[0].type, r.out.actions[0].ml], ['water', 473]);
  r = say('craving', 'i really want pizza tonight');
  assert.ok(r.reply.includes('Pizza, cheese') && r.reply.includes('285 kcal') && /No food is off limits/.test(r.reply), r.reply);
  r = say('lapse', 'i ate way too much yesterday');
  assert.ok(/nothing to make up for/i.test(r.reply) && r.reply.includes('To keep up with my kids.') && r.reply.includes(kcal(d.targets.kcal)), r.reply);
  r = say('food_info', 'how many calories in a banana');
  assert.ok(r.reply.includes('Banana, raw, per 100 g: 89 kcal') && r.reply.includes('105 kcal'), r.reply);
  r = say('food_info', 'how many calories in a dragonfruit');
  assert.equal(r.out.parts[0].key, 'foodUnknown');
  r = say('habit', 'how are my habits going');
  assert.match(r.reply, /Protein at each meal: done on \d+ of \d+ days/);
  // a food rule is honored
  state.prefs.rules.bannedOther = ['pork'];
  r = say('log_food', 'i had a pork chop for dinner');
  assert.equal(r.out.parts[0].key, 'logBlocked');
  assert.equal(r.out.actions.some((a) => a.type === 'log'), false);
});

test('the daily brief, the next step and the fallback', () => {
  const env = scene('loss');
  const brief = dailyBrief(env);
  assert.equal(brief.parts[0].key, 'status');
  assert.ok(brief.parts.length === 2);
  // the brief leads with what the user said keeps them going
  const why = scene('loss');
  why.state.prefs.motivation = { answeredAt: 'x', scores: { social: 0, fiscal: 0, self: 1, data: 0 }, primary: 'self', secondary: null };
  assert.deepEqual(dailyBrief(why).parts.map((p) => p.key).slice(0, 2), ['briefWhy', 'status']);
  assert.match(render(dailyBrief(why).parts, { state: why.state, today: why.today }), /^Your reason, in your words: "To keep up with my kids\."/);
  const numbers = scene('loss');
  numbers.state.prefs.motivation = { answeredAt: 'x', scores: { social: 0, fiscal: 0, self: 0, data: 1 }, primary: 'data', secondary: null };
  assert.equal(dailyBrief(numbers).parts[0].key, 'status');
  const ed = scene('edSafe');
  ed.state.prefs.motivation = { answeredAt: 'x', scores: { social: 0, fiscal: 1, self: 0, data: 1 }, primary: 'data', secondary: 'fiscal' };
  assert.equal(dailyBrief(ed).parts[0].key, 'status', 'no pledge or numbers lead in ED-safe mode');
  const fresh = scene('fresh');
  fresh.now = new Date(2026, 8, 7, 8, 0);
  fresh.state.weights = [];
  assert.equal(nextAction({ ...fresh, d: deriveNow(fresh.state, fresh.today) }).part.key, 'nextWeighIn');
  fresh.now = new Date(2026, 8, 7, 14, 0);
  assert.equal(nextAction(fresh).part.key, 'nextFirstLog');
  const c = clarify([{ intent: 'left', p: 0.3 }, { intent: 'status', p: 0.28 }, { intent: 'greet', p: 0.1 }]);
  assert.deepEqual(c.choices, ['left', 'status']);
  assert.match(render(c.parts, { state: env.state, today: env.today }), /What is left today, How today is going/);
  assert.equal(respond('nonsense', {}, env).parts[0].key, 'offTopic');
  for (const intent of INTENTS) if (!['greet', 'thanks', 'bye', 'other'].includes(intent)) assert.ok(INTENT_LABELS[intent], `no label for ${intent}`);
});
