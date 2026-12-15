// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — how the coach says things. The brain (coach/brain.js)
// returns facts; this file turns each fact into a sentence. Every number in a
// sentence comes from the fact it was given (SCIENCE.md N1, N12).
//
// Wording rules (N13, K1, K7), checked by tests/portion-daily/coach-brain.test.mjs:
//   - praise the process (logging, planned meals, protein, activity), never
//     eating under a target, hunger, or a low number on the scale;
//   - no moral or compensatory language, no talk about bodies, no pressure;
//   - offer choices ("you could"), explain the reason, cite the rule.
//
// Each key maps to a function (data, f, tone) → one string or several
// variants. `f` formats numbers in the user's own units. render() picks a
// variant by a seed so the coach does not repeat itself word for word.

import * as fmt from '../ui/fmt.js';
import { decisionText } from './review-text.js';

/** Number formatting bound to the user's units. */
export function formatter(state, today) {
  return {
    e: (kcal) => fmt.energy(state, kcal),
    w: (kg) => fmt.weight(state, kg),
    dw: (kg) => fmt.weight(state, Math.abs(kg)),
    g: (n) => `${Math.round(n)} g`,
    pct: (x) => `${Math.abs(Math.round(x * 100) / 100)}%`,
    vol: (ml) => fmt.volume(state, ml),
    day: (key) => fmt.dayLabel(key, today).toLowerCase(),
    n: (x) => Math.round(x).toLocaleString('en-US'),
    weeks: (x) => `${x} ${x === 1 ? 'week' : 'weeks'}`,
    days: (x) => `${x} ${x === 1 ? 'day' : 'days'}`,
    list: (items) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`),
    state,
  };
}

const lower = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Short openers by tone. Facts stay the same in every tone; only the framing changes.
const ACK = {
  warm: ['Thanks for telling me.', 'I hear you.', 'That is useful to know.'],
  direct: ['Understood.', 'Noted.', 'Right.'],
  tough: ['Understood.', 'Fine. Here is where things stand.', 'Noted.'],
  playful: ['Got it.', 'Right then.', 'Okay, noted.'],
};
const ack = (tone, i = 0) => (ACK[tone] || ACK.warm)[i % 3];

const T = {
  // ---- small talk ----
  greet: (d, f, tone) => ({
    warm: [`Good ${d.partOfDay === 'night' ? 'evening' : d.partOfDay}.`, 'Hello, good to see you.', 'Hi there.'],
    direct: ['Hello.', `Good ${d.partOfDay === 'night' ? 'evening' : d.partOfDay}.`],
    tough: ['Hello. Let us get to it.', 'Hello.'],
    playful: ['Hello hello.', `Good ${d.partOfDay === 'night' ? 'evening' : d.partOfDay}! Ready when you are.`],
  }[tone] || ['Hello.']),
  thanks: () => ['You are welcome.', 'Any time.', 'Glad that helped.'],
  bye: () => ['See you later. Your next meal is the only thing to think about.', 'Talk soon.', 'Take care.'],
  help: () => 'I can tell you where today stands, what is left, and what could fit your next meal. I can log food, weight or water when you tell me ("I had 2 eggs and toast"), explain any number in your plan and where it comes from, walk you through your phase and your weekly review, and help with hunger, eating out, weekends and days that go off plan. I am an AI assistant, not a doctor or dietitian, and I do not give medical advice.',
  identity: (d) => `I am ${d.name}, the AI assistant inside Portion Daily. I am not a person, and not a doctor or dietitian. A set of written rules, each tied to published research, makes every decision in your plan; my job is to explain them and help you stick to what you chose. ${d.cloud ? 'The cloud voice is on, so our server may reword my replies to sound more natural. It cannot change a number or a rule.' : 'I run on your device.'}`,
  offTopic: () => ['That is outside what I can help with. I stick to your food diary, your plan and the habits around them.', 'I can only help with eating, your plan and your progress. Try one of these.'],
  clarify: (d) => (d.options.length ? `I am not sure what you meant. Was it one of these: ${d.options.join(', ')}?` : 'I did not catch that. Could you say it another way? You can also tap one of the suggestions.'),
  evidence: () => 'Every number and rule in the app comes from a written evidence base: about 270 published sources, each rule graded by how strong its evidence is. That is why my replies end with rule ids such as "C1" or "E7": you can look each one up under More → About. Where the evidence is thin the rules say so, and there is a list of popular claims the app refuses to make. I do not invent studies or statistics.',
  privacy: (d) => `${d.account ? 'You are signed in with your BatesAI account, so one copy of your diary, weight and settings is kept in your account and follows you to other devices; you can remove it under More → Backup and data.' : 'Your diary, weight and settings are stored on this device, not on a server. Signing in with your BatesAI account is optional.'} ${d.backup ? 'You have switched on the optional backup, which keeps an encrypted-in-transit copy under a random device code so you can restore it.' : 'An optional backup exists; it is off.'} ${d.cloud ? 'The cloud voice is on: your chat message is sent to our server to be reworded, then thrown away. You can turn it off under More → Coach.' : 'This chat runs on your device; nothing you type is sent anywhere.'} You can export or erase everything under More → Backup and data.`,

  // ---- states where numbers are not shown ----
  numbersOff: (d) => (d.mode === 'edSafe'
    ? 'The app has its calorie, target and weight numbers switched off for you, so I will not discuss them. What I can help with: logging meals, regular eating, and habits. More → Health check explains why and lists where to find support.'
    : d.mode === 'minor'
      ? 'Portion Daily does not set targets for anyone under 18. Please talk with a parent or guardian and your doctor.'
      : d.mode === 'unscreened'
        ? 'I can answer that once the short health check is done: it decides which targets are safe to show you. You will find it under More → Health check.'
        : `The app is not showing targets right now. ${d.reasons[0] || ''} More → Health check has the details.`),
  noDeficit: (d) => `The app is not running a deficit for you at the moment, so I will leave weight loss aside. ${d.reasons[0] || ''} Your plan is at maintenance: regular meals, enough protein, and logging when you can all still count.`,

  // ---- the next step ----
  nextSafetyNotice: () => 'There is a safety notice waiting for you. Please read it first.',
  nextReview: (d) => `Your weekly review for week ${d.week} is ready. It takes about a minute.`,
  nextBreakOffer: () => 'You have dieted for six weeks, and a week at maintenance is on offer. It is your choice.',
  nextLossOffer: () => 'Your weight has held steady and a new loss phase is on offer, if you want one.',
  nextWeighIn: () => ['If you have not eaten yet, now is a good moment to weigh in.', 'A weigh-in this morning would keep your trend up to date.'],
  nextFirstLog: (d) => [`Nothing is logged yet today. Logging ${d.meal ? lower(d.meal) : 'your first meal'} is the one thing that would help most.`, `Start with ${d.meal ? lower(d.meal) : 'your next meal'}: log it when you have eaten.`],
  nextProtein: (d, f) => `You are a little behind on protein: ${f.g(d.leftG)} to go over ${d.meals} ${d.meals === 1 ? 'meal' : 'meals'}. Building ${d.meal ? lower(d.meal) : 'the next meal'} around a protein food would cover most of it.`,
  nextMeal: (d) => [`Next up: ${d.meal ? lower(d.meal) : 'your next meal'}. Deciding it now is easier than deciding it hungry.`, `${d.meal || 'Your next meal'} is next. Want an idea for it?`],
  nextDayDone: (d) => `Every meal for today is logged (${d.logged} ${d.logged === 1 ? 'entry' : 'entries'}). That is the day's job done.`,

  // ---- what the brief leads with (rule K2: framing only) ----
  briefWhy: (d) => `Your reason, in your words: "${d.why}".`,
  briefPledge: (d) => `Your pledge this week: ${d.done} of ${d.needed} ${{ loggedDays: 'days logged', weighIns: 'weigh-ins', habitDays: 'habit days' }[d.what] || 'done'} so far.`,
  briefPartner: (d) => `Your partners can see your week so far: ${d.logged} of 7 days logged.`,

  // ---- today ----
  status: (d, f) => {
    const where = d.phase ? `You are in ${d.phase === 'Baseline' ? 'your baseline weeks' : lower(d.phase)}, week ${d.week}${d.plannedWeeks ? ` of ${d.plannedWeeks}` : ''}.` : '';
    if (!d.numbers) return `${where} Today: ${d.entries} ${d.entries === 1 ? 'entry' : 'entries'} logged across ${d.mealsLogged} of ${d.mealsTotal} meals.`.trim();
    if (!d.entries) return `${where} Today's target is ${f.e(d.targetKcal)} with at least ${f.g(d.targetProtein)} of protein.`.trim();
    return `${where} So far today: ${f.e(d.kcal)} of ${f.e(d.targetKcal)}, and ${f.g(d.protein)} of ${f.g(d.targetProtein)} protein, from ${d.mealsLogged} of ${d.mealsTotal} meals.`.trim();
  },
  left: (d, f) => {
    if (d.nothingLogged) return `Nothing is logged yet, so the whole day is open: ${f.e(d.targetKcal)}, with at least ${f.g(d.proteinTargetG)} of protein.`;
    const protein = d.proteinMet ? 'Protein is covered for today.' : `Protein: ${f.g(d.proteinLeftG)} still to go.`;
    if (d.inBand) return `You are within range of today's target (${f.e(d.eatenKcal)} of ${f.e(d.targetKcal)}; anything within 10% counts as on target). ${protein}`;
    return `${f.e(d.leftKcal)} left of ${f.e(d.targetKcal)}${d.mealsLeft ? `, with ${d.mealsLeft} ${d.mealsLeft === 1 ? 'meal' : 'meals'} to go` : ''}. ${protein}`;
  },
  leftOver: (d, f) => `Today is ${f.e(d.leftKcal)} over the target of ${f.e(d.targetKcal)}. One day over does not undo a week: your trend is built from many days. Nothing changes tomorrow: same target, same meals, no making up for it.${d.proteinMet ? '' : ` If you eat again today, a protein food would be the most useful choice (${f.g(d.proteinLeftG)} to go).`}`,
  eatPlanned: (d, f) => `For ${lower(d.meal)}, your plan has ${f.list(d.items.map((i) => `${i.name} (${i.amount})`))}${d.numbers ? `: about ${f.e(d.kcal)} and ${f.g(d.protein)} of protein` : ''}. It is built from foods you already eat and it lands on your targets.`,
  eatPlate: (d) => `For ${lower(d.meal)}, the plate method works anywhere: half the plate vegetables, a quarter a protein food about the size of your palm, a quarter starch or whole grain, and a little fat.`,
  eatIdeas: (d, f) => {
    if (d.over) return `You are over today's target already. If you are hungry, eat: a protein food with vegetables or fruit is a sound choice, and the day still counts as logged.`;
    const share = d.mealsLeft > 1 ? ` That is about ${f.e(d.leftKcal / d.mealsLeft)} a meal over ${d.mealsLeft} meals.` : '';
    const protein = d.perMealProteinG ? ` Aim for roughly ${f.g(d.perMealProteinG)} of protein in it.` : '';
    const own = d.ideas.length ? ` From what you usually eat: ${f.list(d.ideas)}.` : '';
    return `For ${lower(d.meal)} you have ${f.e(d.leftKcal)} and ${f.g(d.proteinLeftG)} of protein left today.${share}${protein}${own} I can also plan the whole day so the amounts add up exactly.`;
  },
  planUnavailable: (d) => (d.numbers ? `Meal plans need calorie and protein targets, and you are tracking with "${d.mode}". You could switch to calories and protein under More → How you track, or I can suggest a plate instead.` : 'Meal plans are built from calorie and protein targets, which are not shown for you at the moment.'),
  planOffer: (d) => (d.has ? 'You already have a plan for today. I can re-balance it around what you have eaten, or draw up different meals.' : 'I can plan today from the foods you already eat, with amounts that add up to your calories and protein. Meals you have logged stay as they are.'),

  // ---- logging ----
  logWhat: () => ['What did you have? For example: "2 eggs and a slice of toast for breakfast".', 'Tell me the food and roughly how much, and I will find it.'],
  logNotFound: (d) => `I could not find ${d.missing.length ? `"${d.missing[0]}"` : 'that'} in the food tables. You could search for it, scan its barcode, or add it as your own food.`,
  logBlocked: (d) => `I have not logged ${d.blocked[0].name}: it is against one of your food rules (${d.blocked[0].why}). You can log it yourself from the search screen if you ate it, and your rules are under More → Food rules.`,
  logQuickConfirm: (d, f) => `Add ${f.e(d.kcal)} to ${lower(d.meal)} as a quick entry?`,
  logConfirm: (d, f) => {
    const rows = d.items.map((i) => (d.numbers ? `${i.name}, ${i.amount}: ${f.e(i.kcal)}, ${f.g(i.protein)} protein` : `${i.name}, ${i.amount}`));
    const total = d.numbers && d.items.length > 1 ? ` Together: ${f.e(d.totalKcal)} and ${f.g(d.totalProtein)} of protein.` : '';
    const guess = d.anyGuessed ? ' I had to guess a portion size, so check the amount.' : '';
    const miss = d.missing.length ? ` I could not find ${d.missing.map((m) => `"${m}"`).join(' or ')}.` : '';
    const block = d.blocked.length ? ` I left out ${d.blocked[0].name} (${d.blocked[0].why}).` : '';
    return `Log to ${lower(d.meal)}${d.yesterday ? ' yesterday' : ''}? ${rows.join('; ')}.${total}${guess}${miss}${block} The values are from the food table, and any entry is an estimate.`;
  },
  logged: (d, f) => [`Logged to ${lower(d.meal)}.${d.numbers && Number.isFinite(d.leftKcal) ? (d.leftKcal >= 0 ? ` ${f.e(d.leftKcal)} left today.` : '') : ''}`, `Done, it is in ${lower(d.meal)}.`],
  weighOff: () => 'Weigh-ins are switched off for you, so I will not record a weight. More → Health check explains why.',
  bodyImage: () => 'That is a hard feeling, and a common one. I do not comment on how anyone looks, and nothing in this app scores appearance. What I can help with is what you do each day: meals, protein, movement, sleep. If thoughts about your body take up a lot of your day, or change how you eat, talking with a doctor or a counselor helps; More → Health check lists places to start.',
  bodyCheckinOff: () => 'Body check-ins are switched off for you, so there is no waist, body-fat or photo record here. More → Health check explains why. The diary, habits and I all work without them.',
  bodyCheckin: (d, f) => {
    const out = [];
    if (d.asksPhoto) {
      out.push(d.photoAllowed
        ? 'I cannot see photos, and nothing else looks at them either. A photo check-in works on your own device: you mark the top of your head, the floor and the edges of your waist on a front and a side photo, and the app works out your waist as a share of your height. The photos are not kept or sent anywhere; one number is saved.'
        : 'I cannot see photos, and the photo check-in is not offered with your health details. A tape measure does the same job: waist check-ins are under Other check-ins in More → How you track.');
    }
    if (d.lead && d.whtr !== null) {
      const range = d.low !== null ? `, which a published equation turns into a body-fat range of ${d.low} to ${d.high}%` : '';
      out.push(`Your last ${d.lead === 'photo' ? 'photo check-in' : 'waist check-in'} (${f.day(d.date)}) puts your waist at ${d.whtr.toFixed(2)} of your height${range}.`);
      if (d.direction === 'same') out.push(`Compared with ${f.day(d.since)} that is about the same, within what the method can tell.`);
      else if (d.direction) out.push(`Compared with ${f.day(d.since)} your waist is ${d.direction}.`);
      else out.push('A direction shows once two check-ins of the same kind are at least four weeks apart.');
    }
    if (d.measuredPct !== null) out.push(`Your last measured body fat was ${d.measuredPct}% (${f.day(d.measuredDate)}).`);
    if (!d.lead && d.measuredPct === null) {
      if (!d.asksPhoto) out.push(d.weighingOff ? 'You can check in without a scale.' : 'Weighing is one way to check in, and it is optional.');
      out.push(`In More → How you track, under Other check-ins, you can turn on a waist measurement, a measured body fat${d.photoAllowed ? ' or a photo check-in' : ''}; they then appear on Progress.${d.estimateAllowed ? ' From a waist and your height the app also gives a body-fat estimate, always as a range.' : ''}`);
    }
    out.push('These are a record for you: they set none of your targets, and every few weeks is plenty.');
    return out.join(' ');
  },
  weightWhat: () => 'What did the scale say? For example: "I weigh 182.4".',
  weightImplausible: () => 'That number does not look like a body weight for your height, so I have not saved it. You can enter it by hand on the Progress screen.',
  weightConfirm: (d, f) => {
    if (d.trendOnly || !d.hasTrend) return `Save ${f.w(d.kg)} as ${d.yesterday ? "yesterday's" : "today's"} weigh-in? Your trend line, not any single reading, is what the plan follows.`;
    const side = d.deltaKg > 0 ? 'above' : 'below';
    const size = Math.abs(d.deltaKg) < 0.05 ? 'right on your trend' : `${f.dw(d.deltaKg)} ${side} your trend of ${f.w(d.trendKg)}`;
    return `Save ${f.w(d.kg)} as ${d.yesterday ? "yesterday's" : "today's"} weigh-in? That is ${size}${d.expected ? ': ordinary day-to-day movement from water, salt and food volume.' : ', a bigger swing than usual. One reading never changes the plan; the trend does.'}`;
  },
  weightSaved: () => ['Saved. The trend is updated.', 'Saved.'],
  waterWhat: () => 'How much water? For example: "16 oz of water" or "a glass of water".',
  waterConfirm: (d, f) => `Add ${f.vol(d.ml)} of water to today?`,
  waterSaved: (d, f) => `Added. ${f.vol(d.totalMl)} so far today.`,
  cancelled: () => ['Left as it was.', 'No problem, nothing was changed.'],
  undone: (d) => `Undone: ${d.what}.`,
  nothingToUndo: () => 'There is nothing of mine to undo. You can edit or delete any entry on the Today screen.',
  nothingPending: () => 'There is nothing waiting for a yes or no. What would you like to do?',
  planStarted: () => 'Your day is planned. It is on the Today screen, and each meal can be logged with one tap or swapped.',
  reviewOpened: () => 'Opening your review.',
  breakStarted: () => 'Your week at maintenance has started. Expect the scale to rise a little from water and food volume; that is not fat regain.',

  // ---- progress ----
  progressProcess: (d) => `You have logged on ${d.logged} of the last ${d.of} days${d.weeks ? `, with ${d.weeks} consistent ${d.weeks === 1 ? 'week' : 'weeks'} in a row` : ''}. Showing up like that is the part you control.`,
  progressNoTrend: (d) => `There are not enough weigh-ins yet to read a trend (${d.weighIns} so far). About ${d.needed} mornings a week on the scale gives a line worth trusting; single readings move too much to judge.`,
  progress: (d, f) => {
    const change = Number.isFinite(d.changeKg) && Math.abs(d.changeKg) >= 0.1 ? ` Since you started your trend is ${d.changeKg < 0 ? 'down' : 'up'} ${f.dw(d.changeKg)}.` : '';
    const head = `Your trend weight is ${f.w(d.trendKg)}.${change}`;
    const rate = `${f.pct(d.ratePct)} of your body weight a week`;
    const tail = {
      settling: ' You are in the first two weeks of this phase, when the scale mostly shows water shifting. The pace is judged from week three on.',
      onPlan: ` You are losing about ${rate}, against a plan of ${f.pct(d.plannedPct)}: on plan.`,
      fast: ` You are losing about ${rate}, faster than the planned ${f.pct(d.plannedPct)}. If it continues, your weekly review will raise your calories: a slower pace keeps more muscle.`,
      slow: ` You are losing about ${rate}, a little under the planned ${f.pct(d.plannedPct)}. Your weekly review looks at logging and weigh-ins before it changes anything.`,
      flat: ' Over the last two weeks the trend has been flat. That is common and usually short; your weekly review works through the likely reasons in order.',
      steady: ' It is holding steady, which is the aim right now.',
      driftUp: ` It is drifting up by about ${rate}.`,
      driftDown: ` It is drifting down by about ${rate}.`,
      gainOnPlan: ` You are gaining about ${rate}, against a plan of ${f.pct(d.plannedPct)}: on plan.`,
      gainFast: ` You are gaining about ${rate}, faster than the planned ${f.pct(d.plannedPct)}; the extra would mostly be fat.`,
      gainSlow: ` You are gaining about ${rate}, slower than the planned ${f.pct(d.plannedPct)}.`,
    }[d.band] || '';
    return head + tail;
  },
  scaleUp: (d, f) => {
    if (!d.hasData) return 'A single reading can move by a kilogram or two (a few pounds) from water, salt, a late meal or what is in your gut. The app follows your trend line instead, and a few more weigh-ins will draw one.';
    const first = d.up
      ? `Today's reading is ${f.dw(d.deltaKg)} above your trend of ${f.w(d.trendKg)}.`
      : `Today's reading is ${Math.abs(d.deltaKg) < 0.05 ? 'right on' : `${f.dw(d.deltaKg)} below`} your trend of ${f.w(d.trendKg)}.`;
    const why = d.expected
      ? ` Anything within ${d.noisePct}% of the trend is ordinary movement: water held after salty or starchy food, a later or larger dinner, hard exercise, or simply what is in your gut.`
      : ' That is a larger swing than usual, and still far more likely to be water than fat: gaining that much fat in a day would take thousands of calories above your needs.';
    const cycle = d.cycle ? ' Around a period, about half a kilogram (a pound) of extra water is normal.' : '';
    const changed = d.justChanged ? ' You also changed phase recently, and a change in how much you eat shifts water for a week or two.' : '';
    const trend = d.trendDirection === 'down' ? ' Your trend, which is what counts, is still heading down.' : d.trendDirection === 'up' ? ' Your trend has been rising, which your weekly review will look at.' : '';
    return `${first}${why}${cycle}${changed}${trend} The plan never reacts to one weigh-in.`;
  },
  plateauNotInLoss: (d) => (d.baseline
    ? 'You are in your two baseline weeks at maintenance, so the scale is meant to hold still. These weeks let the app learn how much energy you really use; the loss phase starts after them.'
    : `You are in ${d.phase ? lower(d.phase) : 'a maintenance phase'} at the moment, so holding steady is the aim, not losing.`),
  reviewDecision: (d, f) => {
    const text = decisionText(f.state, d.review);
    // Asked "why am I not losing?", the answer leads with the reason, not with the review's own heading.
    if (d.asked === 'plateau') return /^No change( to calories)?( yet| this week)?\. ?/.test(text) ? `Here is how the weekly review reads it, and your calories stay where they are for now. ${text.replace(/^No change( to calories)?( yet| this week)?\. ?/, '')}`.trim() : text;
    return `${d.asked === 'last' ? `Your last review (${d.daysAgo === 0 ? 'today' : `${f.days(d.daysAgo)} ago`}): ` : ''}${text}`;
  },
  reviewReady: (d) => `Your weekly review for week ${d.week} is ready. It shows your logging, your trend, and what the rules decide, and you choose whether to apply any change.`,
  reviewNone: (d) => `There is no review yet. It comes each ${WEEKDAYS[d.weekday] || 'week'} once a phase is a week old. You have logged on ${d.logged} ${d.logged === 1 ? 'day' : 'days'} this week.`,
  consistency: (d) => `${d.thisWeek} ${d.thisWeek === 1 ? 'day' : 'days'} logged this week, and ${d.logged28} of the last ${d.of28}.${d.weeks ? ` That is ${d.weeks} consistent ${d.weeks === 1 ? 'week' : 'weeks'} in a row.` : ''} A week counts as consistent from ${d.consistentAt} logged days, and a missed day never erases what you have built: just log the next meal.`,

  // ---- explaining the plan ----
  explainCalories: (d, f) => {
    if (d.manual) return `Your target of ${f.e(d.targetKcal)} is one you set yourself. The app's own estimate of what you use is about ${f.e(d.tdeeKcal)} a day. It keeps your number above the safety minimum and otherwise leaves it alone.`;
    const use = d.source === 'formula'
      ? `The app estimates you use about ${f.e(d.tdeeKcal)} a day, from your height, weight, age and activity. That is a starting estimate and can be off by 15% either way; it is replaced by your own data as you log.`
      : `The app estimates you use about ${f.e(d.tdeeKcal)} a day. ${d.ownShare}% of that comes from your own logging and weight trend, the rest from the formula.`;
    let step;
    if (d.baseline) step = ` You are in your two baseline weeks, so the target is that same figure: ${f.e(d.targetKcal)}. Nothing is cut until the app has seen how your weight responds.`;
    else if (d.kind === 'maintenance' || d.kind === 'dietBreak') step = ` This phase is at maintenance, so your target is ${f.e(d.targetKcal)}.`;
    else if (d.kind === 'gain') step = ` For muscle gain a small surplus of ${f.e(Math.abs(d.deltaKcal))} is added, which gives ${f.e(d.targetKcal)}.`;
    else step = ` For a loss of ${f.pct(d.ratePct)} of your body weight a week, ${f.e(Math.abs(d.deltaKcal))} comes off, which gives ${f.e(d.targetKcal)}.`;
    const cap = d.floorApplied ? ` The pace you chose would have gone lower; the app holds the minimum of ${f.e(d.floorKcal)} instead.` : d.capped ? ' The deficit is capped by a safety limit, so it is a little smaller than the pace alone would give.' : '';
    const held = d.held && Number.isFinite(d.daysSinceSet) ? ` The figure was set ${d.daysSinceSet === 0 ? 'today' : `${f.days(d.daysSinceSet)} ago`} and is held steady between weekly reviews, so it does not jump about from day to day.` : '';
    return use + step + cap + held;
  },
  explainProtein: (d, f) => {
    const basis = d.basis === 'adjusted' ? ', worked out from an adjusted weight because extra body fat does not raise protein needs much' : d.basis === 'ffm' ? ', worked out from your fat-free mass' : '';
    const why = ['loss', 'miniCut', 'recomp'].includes(d.kind)
      ? 'While you eat less than you use, a higher protein intake together with strength training is what protects your muscle. Many people also find protein foods filling.'
      : d.kind === 'gain' ? 'With strength training, this is the level at which more protein stops adding measurable muscle.' : 'This level covers what your body needs with a margin.';
    const per = d.perMealG ? ` Spread over the day that is roughly ${f.g(d.perMealG)} at each of ${d.meals} meals; the daily total matters more than the timing.` : '';
    const floor = d.isFloor ? ' Treat it as a minimum: reaching at least 90% of it counts as met, and going over is fine.' : '';
    const limit = d.limited ? ' Your health answers set an upper limit on protein, and the app keeps to it.' : '';
    return `Your protein target is ${f.g(d.g)} a day${d.perKg ? ` (${d.perKg} g per kg${basis})` : ''}. ${why}${per}${floor}${limit}`;
  },
  explainTdee: (d, f) => {
    const formula = d.formulaKcal ? `The formula for your height, weight, age and activity gives about ${f.e(d.formulaKcal)} a day, with a likely range of ${f.e(d.lowKcal)} to ${f.e(d.highKcal)}.` : '';
    if (d.source === 'formula' || !d.observedKcal) return `${formula} Formulas are only a starting point. After about two weeks of logging and weigh-ins the app measures it instead: your logged intake, adjusted for how your trend weight moved. ${d.reasons.length ? 'It cannot do that yet: it needs more logged days and weigh-ins in the same weeks.' : ''}`.trim();
    return `Right now the app's estimate is ${f.e(d.kcal)} a day. Your own data (${d.days} logged days and your weight trend) points to ${f.e(d.observedKcal)}, and that carries ${d.ownShare}% of the weight; the formula (${f.e(d.formulaKcal)}) carries the rest and fades as your data grows.${d.suspect ? ' Your data and the formula disagree by more than usual, so the app is leaning on the formula until the picture is clearer; logging gaps are the usual reason.' : ''} Because it is measured against your own logging, it stays right for you even if your entries run a little low. The app applies no "slow metabolism" factor: it measures what actually happens.`;
  },
  phaseNone: () => 'Your plan starts once setup is finished: two baseline weeks at maintenance first, then the phase that matches your goal.',
  phase: (d, f) => {
    const now = d.reason === 'holiday' && d.plannedDays
      ? `You are on a holiday at maintenance, day ${Math.min(d.day, d.plannedDays)} of ${d.plannedDays}.`
      : `You are in ${d.label === 'Baseline' ? 'your baseline weeks' : lower(d.label)}, week ${d.plannedWeeks ? `${Math.min(d.week, d.plannedWeeks)} of ${d.plannedWeeks}` : d.week}.`;
    const why = d.reason === 'baseline'
      ? ' These two weeks are at maintenance, with logging and weigh-ins, so the app can learn how much energy you really use before it changes anything.'
      : d.reason === 'holiday' ? ' For the dates you set, the app holds you at the energy you use. Nothing needs paying back afterwards, and the app checks in two weeks after it ends.'
      : d.kind === 'loss' ? ` A loss phase is a steady deficit that ends: at your goal, at its planned length, or once you have lost 10% of your starting weight.${d.breaks ? ' After every six weeks of deficit you are offered a week at maintenance.' : ''}`
        : d.kind === 'maintenance' ? ' Holding your weight is a phase of its own: it is when the new weight becomes normal for you, and it comes before any further loss.'
          : d.kind === 'dietBreak' ? ' It is a planned week at maintenance. It does not cost progress.'
            : d.kind === 'gain' ? ' A small surplus alongside strength training, kept slow so that most of the gain is muscle.'
              : d.kind === 'recomp' ? ' Close to maintenance with high protein and strength training; the change shows in your waist and strength more than on the scale.' : '';
    const next = d.nextLabel ? ` Next: ${lower(d.nextLabel)}${d.nextWeeks ? `, about ${f.weeks(d.nextWeeks)}` : ''}${d.daysLeft !== null && d.daysLeft > 0 ? `, in about ${f.days(d.daysLeft)}` : ''}.` : '';
    return now + why + next;
  },
  dietBreak: (d, f) => {
    const what = `A diet break is ${f.weeks(d.breakWeeks)} at maintenance in the middle of a loss phase${d.maintenanceKcal ? ` (about ${f.e(d.maintenanceKcal)} a day for you now)` : ''}. Its benefit is in appetite and staying power; it does not speed up fat loss, and it does not undo it either. Expect the scale to rise a little in that week from water and food volume.`;
    if (d.onBreak) return `You are on a diet break now. ${what}`;
    if (d.offered) return `A break is on offer now: you have dieted for six weeks. ${what} It is your choice.`;
    if (d.baseline) return `You have not started a loss phase yet, so there is nothing to take a break from. ${what}`;
    if (!d.inLoss) return `Breaks belong to loss phases, and you are not in one right now. ${what}`;
    if (!d.enabled) return `Diet breaks are switched off in your plan. ${what} You can turn them on under More → Goal and pace.`;
    return `${what} The app offers one after every ${d.every} weeks of deficit; you are ${f.weeks(d.weeksSince)} in, so the next offer is in about ${f.weeks(d.weeksToGo)}. If you are unwell or traveling before then, you can pause the deficit at any time.`;
  },
  paceNotNow: (d) => (d.baseline ? 'You are in the two baseline weeks at maintenance, so there is no pace to change yet. You can set the pace for the loss phase now under More → Goal and pace.' : `You are in ${d.phase ? lower(d.phase) : 'a maintenance phase'}, which has no loss pace to change.`),
  paceFaster: (d, f) => {
    if (d.gain) return `You are set to gain ${f.pct(d.ratePct)} of your body weight a week. Faster than ${f.pct(d.maxPct)} mostly adds fat, so that is the top of the range.`;
    const range = `Your pace is ${f.pct(d.ratePct)} of your body weight a week; the range open to you is ${f.pct(d.minPct)} to ${f.pct(d.maxPct)}.`;
    if (d.floorApplied) return `${range} Your target is already at the minimum the app will set (${f.e(d.floorKcal)}), so a faster setting would not lower it. More daily movement is the lever that is left.`;
    if (d.atMax) return `${range} You are at the top of it. Faster loss takes more muscle with the fat, and the app does not go beyond that.`;
    return `${range} You can raise it under More → Goal and pace. A faster pace means a larger deficit and usually more hunger, and what you lose is the same fat either way; the app caps the deficit so that muscle is protected.`;
  },
  paceSlower: (d, f) => {
    if (d.gain) return `You are set to gain ${f.pct(d.ratePct)} of your body weight a week; the range is ${f.pct(d.minPct)} to ${f.pct(d.maxPct)}. You can change it under More → Goal and pace.`;
    const range = `Your pace is ${f.pct(d.ratePct)} of your body weight a week, and it can go as low as ${f.pct(d.minPct)}.`;
    const breakLine = d.offered ? ' A diet break is also on offer right now, which is often the better first step.' : '';
    return `That is worth acting on: a plan you can keep beats a faster one you cannot. ${range} ${d.atMin ? 'You are already at the gentlest setting, so the other options are a week at maintenance or a lighter way of tracking.' : 'Lowering it adds calories back straight away.'}${breakLine} The choice is yours.`;
  },

  // ---- everyday situations ----
  hunger: (d, f) => {
    const lines = [];
    if (d.hasRoom) lines.push(`You have ${f.e(d.leftKcal)} left today, so if you are hungry now, eat.`);
    if (d.proteinShort) lines.push(`Protein is low so far today (${f.g(d.proteinLeftG)} to go), and a protein food is a sound thing to add: many people find it the most filling part of a meal.`);
    lines.push('What tends to help: a palm-sized protein food at every meal; vegetables, fruit, beans and whole grains for volume and fiber; and meals at regular times, so you are not arriving at dinner starving.');
    if (d.inDeficit) lines.push(`Some hunger comes with eating less than you use, and it should stay manageable. If it is constant for two weeks, tell the weekly review: the plan eases off rather than asking you to push through.${d.offered ? ' A week at maintenance is on offer now.' : ''}`);
    return lines.join(' ');
  },
  craving: (d, f) => {
    const open = 'No food is off limits here. Plans that ban foods tend to break; plans with room for them tend to last.';
    if (d.match && d.match.banned) return `${d.match.name} is against one of your own food rules (${d.match.why}), so I will not suggest it. Your rules are yours to change under More → Food rules.`;
    if (!d.match || !d.numbers) return `${open} Have it, enjoy it, and log it: the day's total is what counts, not any one food.`;
    const facts = `${d.match.name}, ${d.match.amount}${d.match.guessed ? ' (my guess at a portion)' : ''}: about ${f.e(d.match.kcal)}, from the food table.`;
    return `${open} ${facts} ${d.fits ? `That fits inside the ${f.e(d.leftKcal)} you have left today.` : 'It is more than you have left today. You could have a smaller portion, or have it and log it: one day over changes nothing, and tomorrow is the same plan.'}`;
  },
  lapse: (d, f, tone) => {
    const why = d.why ? ` You told me why this matters to you: "${d.why}". That has not changed.` : '';
    return `${ack(tone, 1)} A day over target happens to everyone who has ever managed their weight, and one day does not undo your weeks of work: your body responds to the average.${d.numbers ? ` Your target stays at ${f.e(d.targetKcal)}.` : ''} There is nothing to make up for: no eating less tomorrow, no extra exercise. The most useful thing is simply ${d.nextMeal ? `${lower(d.nextMeal)}, as planned` : 'your next meal, as planned'}, and logging it.${why}`;
  },
  eatingOut: (d, f) => `A few things that work when you are not cooking. Look at the menu ahead and decide before you are hungry. Start the order with a protein food and vegetables${d.perMealProteinG ? ` (about ${f.g(d.perMealProteinG)} of protein is a normal meal for you)` : ''}. Eat your usual meals earlier in the day rather than arriving hungry. Then log your best estimate: an estimate is far better than a blank day, and restaurant portions usually run larger than they look. Expect the scale to be up for a day or two afterwards from salt and water.`,
  motivation: (d, f, tone) => {
    const why = d.why ? `You wrote down why this matters to you: "${d.why}".` : 'It can help to put into words why this matters to you; you can add that under More → Goal and pace.';
    const proof = d.lostKg ? ` Your trend is down ${f.dw(d.lostKg)} since you started, and you have logged on ${d.logged28} of the last 28 days.` : d.logged28 ? ` You have logged on ${d.logged28} of the last 28 days${d.weeks ? `, ${d.weeks} consistent ${d.weeks === 1 ? 'week' : 'weeks'} in a row` : ''}.` : '';
    return `${ack(tone, 0)} Motivation comes and goes for everyone; what carries people through is a plan small enough to do on a flat day. ${why}${proof} You do not need a good week today, only the next step. And if the plan itself is too heavy, making it lighter is a sound choice.`;
  },
  burden: (d) => (d.lightest
    ? `You are already on the lightest way of tracking that still supports your goal ("${d.mode}"). You could log only your main meals for a while: four logged days a week still counts as consistent.`
    : `Tracking only helps if you can keep it up, and there is more than one way to do it. You are on "${d.mode}"; the next step down is "${d.easier}", which asks less of you. All the levels are valid, and you can move back up whenever you like.${d.logged28 ? ` You have logged on ${d.logged28} of the last 28 days, so the habit is there.` : ''}`),
  weekend: (d) => {
    const seen = d.drift && d.pct ? `Your log does show it: on recent weekends you ate about ${d.pct}% more than on weekdays.` : d.weeksChecked >= 2 ? 'Your log does not show much difference between weekdays and weekends lately.' : 'There is not enough logging yet to compare your weekends with your weekdays.';
    return `${seen} Weekends are the most common place for a plan to drift, and it is about routine, not character. Two things tend to help: decide one or two weekend meals in advance, and keep protein at each meal. Log the weekend whatever happens, so the picture stays honest.`;
  },
  activity: (d) => `What the evidence supports for most adults: ${d.stepsLow.toLocaleString('en-US')} to ${d.stepsHigh.toLocaleString('en-US')} steps a day (any increase from where you are counts), ${d.aerobicLow} to ${d.aerobicHigh} minutes a week of moderate activity, and strength work on at least ${d.strengthDays} days a week.${d.inDeficit ? ' While you are losing weight, strength training is what tells your body to keep its muscle.' : ''} The app never adds "exercise calories" to your food: watch estimates of energy burned are often wrong by a fifth or more, and your weight trend already accounts for how active you are. I do not write training programs. ${d.safetyText}`,
  habitProgress: (d) => {
    const rows = d.active.map((a) => `${a.title}: done on ${a.daysDone} of ${a.daysElapsed} days${a.last7 ? `, ${a.last7} of the last 7` : ''}`);
    return `${rows.join('. ')}. A habit program runs about ten weeks, and a missed day does not reset anything.${d.active.length < d.max && d.suggestions.length ? ` You have room for one more: "${d.suggestions[0].title}".` : ''}`;
  },
  habitSuggest: (d) => (d.suggestions.length
    ? `A good one to start with: "${d.suggestions[0].title}". As a plan: ${d.suggestions[0].plan} ${d.suggestions[0].why} One or two habits at a time works better than many.`
    : 'You can pick a habit under More → Habits. One or two at a time works better than many, and each is written as a plan: "when this happens, I will do that".'),
  timing: (d, f) => {
    const base = `When you eat matters much less than how much and what. Eating more often does not speed up your metabolism, and breakfast is optional: use the pattern that suits your day. You have ${d.meals} meals set up.`;
    const protein = d.perMealProteinG ? ` The one thing worth spreading out is protein, roughly ${f.g(d.perMealProteinG)} a meal.` : '';
    const skipped = d.skipped ? ' Missing a meal now and then is not a problem. Have your next one as usual rather than a much larger one; arriving very hungry is what tends to lead to overeating.' : '';
    const late = d.late ? ' Eating late does not cause weight gain by itself; the day\'s total does.' : '';
    return base + protein + skipped + late;
  },
  foodSources: (d, f) => `Ordinary foods that are good sources of ${d.nutrient}: ${f.list(d.names)}.${d.nutrient === 'fiber' ? ' Building up gradually, with enough to drink, is easier on your stomach.' : ''}`,
  foodUnknown: (d) => `I could not find ${d.said ? `"${d.said}"` : 'that food'} in the food tables, and I do not quote nutrition values from memory. Try the search screen or scan the barcode.`,
  foodInfo: (d, f) => {
    if (d.banned) return `${d.name} is against one of your food rules (${d.why}).`;
    if (!d.numbers) return `${d.name} is in the food table and can be logged like any other food.`;
    const per = `${d.name}, per 100 g: ${f.e(d.per100.kcal)}, ${d.per100.protein} g protein, ${d.per100.carbs} g carbohydrate, ${d.per100.fat} g fat${d.per100.fiber !== null ? `, ${d.per100.fiber} g fiber` : ''}.`;
    const portion = d.portion ? ` A usual portion (${d.portion.label}) is about ${f.e(d.portion.kcal)} with ${f.g(d.portion.protein)} of protein.` : '';
    const judge = d.judgment ? ' No single food is good or bad for your goal; what counts is how it fits your day.' : '';
    return `${per}${portion} Values are from the food table, and labels themselves can be off by a fifth.${judge}`;
  },
  maintenance: (d, f) => {
    const now = d.inMaint ? `You are in maintenance now, week ${d.week}${d.plannedWeeks ? ` of ${d.plannedWeeks}` : ''}${d.kcal ? `, at ${f.e(d.kcal)} a day` : ''}. ` : '';
    return `${now}Keeping weight off is a skill of its own, and the plan treats it that way: every loss phase is followed by a maintenance phase of at least ${f.weeks(d.minWeeks)} (${d.defaultWeeks} by default, or half the length of the loss phase if that is longer). What helps people hold a new weight: weighing in at least once a week, logging on about four days a week, similar eating on weekdays and weekends, and staying active. If your trend drifts up by more than 2% the app tells you early, while it is easy to turn around. Support does not end when you reach a goal.`;
  },
  water: (d, f) => (d.on
    ? `Your drink goal is ${f.vol(d.goalMl)} a day, and you have logged ${f.vol(d.drunkMl)} today. It is a guide, not a requirement: needs vary a lot between people, thirst is a good signal, and you need more in heat and with exercise. Water does not speed up fat loss.`
    : 'The app is not setting a drink goal for you, because one of your health answers means your fluids are best set by your care team. Please follow their advice.'),
  emotionalEating: (d, f, tone) => `${ack(tone, 0)} Eating in response to stress, boredom or a low mood is very common, and it is a habit, not a flaw. A pause helps more than a rule: when the urge comes, wait ten minutes, and ask what you actually need: food, rest, a break, or company. If it is food, eat it sitting down and log it. Regular meals with enough protein also make the urges less frequent.${d.why ? ` And you told me why this matters: "${d.why}".` : ''}`,
  roughDay: (d, f, tone) => `${ack(tone, 0)} On a hard day the plan can shrink to one thing: ${d.nextMeal ? `${lower(d.nextMeal)}, more or less as usual` : 'your next meal, more or less as usual'}. Nothing needs to be perfect, and a rough day is not the moment to tighten anything.${d.unwellOption ? ' If you are unwell, you can switch on "I am unwell" under More → Health check, and the app eases your plan until you are better.' : ''}`,
  // ---- life around the plan ----
  holiday: (d, f) => {
    const what = `For a holiday or a stretch away, the app can hold you at maintenance for the dates you set${d.maintenanceKcal ? ` (about ${f.e(d.maintenanceKcal)} a day for you now)` : ''}, then pick your plan up where it left off and check in ${f.days(d.checkinDays)} later.`;
    const tips = ' While you are away: keep your usual meal pattern where you can, have a protein food and vegetables at meals, and log a rough estimate when it is easy. Expect the scale to be up for a few days afterwards from salt, carbohydrate and travel; that is water. Nothing needs paying back.';
    if (d.active) return `Your holiday at maintenance is on now, with ${f.days(d.daysLeft)} left. Your plan resumes afterwards where it left off, and the app checks in ${f.days(d.checkinDays)} after that.${tips}`;
    if (d.set) return `Your holiday is set: ${f.day(d.start)} to ${f.day(d.end)}, starting in ${f.days(d.daysUntil)}. Until then nothing changes.${tips}`;
    if (!d.canHold) return `You are not in a loss or gain phase at the moment, so there is nothing to put on hold: your plan is already at the energy you use. You can still set the dates under More → Goal and pace, and the app will check in ${f.days(d.checkinDays)} afterwards.${tips}`;
    return `${what} You set it under More → Goal and pace, for up to ${f.days(d.maxDays)}. It is your choice: carrying on as you are is fine too.${tips}`;
  },
  event: (d, f) => `One occasion does not change a plan: your body responds to the average over weeks. A few things that work. Eat your usual meals earlier in the day rather than arriving hungry. At the meal, start with a protein food and vegetables${d.perMealProteinG ? ` (about ${f.g(d.perMealProteinG)} of protein is a normal meal for you)` : ''}, then have what you came for and enjoy it. Log your best estimate afterwards: an estimate is far better than a blank day. The scale may be up for a day or two from salt and carbohydrate, which is water. And afterwards there is nothing to make up for: the next meal is simply the next meal.`,
  celebrate: (d, f, tone) => {
    const open = { warm: 'That is good to hear.', direct: 'Good.', tough: 'Good. Noted.', playful: 'Love that.' }[tone] || 'That is good to hear.';
    const scale = d.scale ? ` One week on the scale is mostly water and noise, so I go by the trend${d.trendDown ? ', and yours is heading the way you planned' : ''}.` : '';
    const did = [];
    if (d.logged28) did.push(`you logged on ${d.logged28} of the last 28 days`);
    if (d.proteinDays && d.loggedDays7) did.push(`you reached your protein on ${d.proteinDays} of the last ${d.loggedDays7} logged days`);
    if (d.weeks > 1) did.push(`that is ${d.weeks} consistent weeks in a row`);
    const work = did.length ? ` What I can point to for certain is what you did: ${f.list(did)}.` : ' What counts is what you did to get here: the logging and the planned meals.';
    return `${open}${scale}${work} That is the part that lasts, and it is yours.${d.why ? ` It is also what "${d.why}" looks like in practice.` : ''}`;
  },
  unwell: (d) => {
    const care = ' Eat what you can manage, keep drinking, and log only if it is easy. I cannot advise on illness or injury; your doctor or pharmacist can.';
    if (d.on) return `"I am unwell" is already on, so the app sets no deficit and counts nothing against you. Rest comes first.${care} Switch it off under More → Health check when you are better, and your plan picks up from there.`;
    if (!d.option) return `I am sorry you are not feeling well. Rest comes first, and nothing in the app needs your attention today.${care}`;
    return `I am sorry you are not feeling well. Rest comes first${d.inDeficit ? ', and this is not a time to eat less than you use' : ''}. You can switch on "I am unwell" under More → Health check: the app then sets no deficit, counts nothing against you and freezes your consistency record until you switch it off.${care}`;
  },
  snacking: (d, f) => {
    const open = `A snack is just food: ${d.evening ? 'eating in the evening does not count for more than the same food at noon' : 'what counts is the day as a whole, not how many times you eat'}.`;
    const room = d.hasRoom ? ` You have ${f.e(d.leftKcal)} left today, so a planned snack fits.` : '';
    const protein = d.proteinShort ? ` Protein is low so far today (${f.g(d.proteinLeftG)} to go), and many people find a protein food the most filling choice.` : '';
    return `${open} When grazing is the part you want to change, three things tend to help. First, enough at meals: a protein food and vegetables at each, so you are not running on empty by ${d.evening ? 'the evening' : 'mid-afternoon'}. Second, decide the snack ahead and put it on a plate rather than eating from the packet. Third, an if-then plan, such as "If I want something ${d.evening ? 'after dinner' : 'between meals'}, then I will have the snack I planned, sitting down."${room}${protein} Log it either way: the log is for seeing the pattern, not for judging it.`;
  },
  recapDay: (d, f) => {
    const when = d.when === 'yesterday' ? 'Yesterday' : 'Today so far';
    if (d.empty) return `Nothing is logged for ${d.when} yet. A rough entry still helps: you can add it from the diary.`;
    const rows = d.meals.map((m) => `${m.meal}: ${f.list(m.items)}${m.more ? ` and ${m.more} more` : ''}`);
    const total = d.numbers ? ` In total about ${f.e(d.kcal)} and ${f.g(d.protein)} of protein${d.targetKcal ? `, against a target of ${f.e(d.targetKcal)}` : ''}.` : '';
    return `${when} you logged ${d.count} ${d.count === 1 ? 'item' : 'items'}. ${rows.join('. ')}.${total}`;
  },
  recapWeek: (d, f) => {
    const logged = `Over these seven days you logged on ${d.loggedDays}.`;
    if (!d.loggedDays) return `${logged} Logging the next meal is the way back in; nothing is lost.`;
    if (!d.numbers || d.meanKcal === null) return `${logged} Four or more days a week counts as consistent.`;
    return `${logged} On the logged days you averaged about ${f.e(d.meanKcal)} and ${f.g(d.meanProtein)} of protein, against targets of ${f.e(d.targetKcal)} and ${f.g(d.proteinG)}. ${d.onTargetDays} ${d.onTargetDays === 1 ? 'day was' : 'days were'} within 10% of your calories and ${d.proteinMetDays} reached your protein. The week is judged as a whole: one day off target does not decide it.`;
  },
  support: (d) => `That is a common part of this, and a hard one. You do not owe anyone an explanation of what is on your plate. A short line decided in advance tends to work better than a debate: "No thanks, I am fine", said kindly and as often as needed. An if-then plan fits here too: "If someone offers me more, then I will say I have had enough and ask about their week."${d.community ? ' Your partner or team under More → Community is there for the days it wears on you.' : ' If you would like someone in your corner, you can invite one person under More → Community: they see that you logged, never what or how much.'}${d.why ? ` And your reason is your own: "${d.why}".` : ''}`,
  eatingEnough: (d, f) => {
    const plan = `Your target is ${f.e(d.targetKcal)} a day${d.inDeficit ? `, set below the ${f.e(d.tdeeKcal)} you use by the amount the rules allow and no more` : ''}. The app never plans less than ${f.e(d.floorKcal)} for you.`;
    const seen = d.meanKcal === null ? ' There are not enough logged days in the last week to compare with it yet.'
      : d.below ? ` Over your last ${d.loggedDays} logged days you averaged ${f.e(d.meanKcal)}, which is below the minimum the app plans for. If your log is complete, please eat more: the target is there to be reached.`
        : d.under ? ` Over your last ${d.loggedDays} logged days you averaged ${f.e(d.meanKcal)}, which is under your target. Eating less than the plan is not better: it mostly costs muscle and staying power, and the target already holds the whole planned gap.`
          : ` Over your last ${d.loggedDays} logged days you averaged ${f.e(d.meanKcal)}, which is in line with your plan.`;
    const protein = d.proteinLow ? ` Protein has averaged ${f.g(d.meanProtein)} against ${f.g(d.proteinG)}, so that is the first thing to bring up.` : '';
    return `${plan}${seen}${protein} Constant hunger, low energy or poor sleep for two weeks running are signs a plan is too hard: tell the weekly review, and it eases off.`;
  },
  enoughPlain: (d) => `The app is not showing numbers for you, so the guide is a simple one: regular meals, with a protein food and vegetables or fruit at each, and no long stretches without eating. ${d.nextMeal ? `${d.nextMeal} is next.` : 'Your next meal is the next step.'} If you are worried that you are not eating enough, your doctor or a dietitian is the right person to ask.`,
  howTo: (d) => ({
    verified: 'A check after a food\'s name means its numbers are verified. USDA\'s own food data and the manufacturers\' labels filed with USDA have it from the start. Anything typed in by a person, your own foods and Open Food Facts entries included, has no check until it has been compared with the product\'s label. To get a packaged food checked, open it and tap "Offer it to everyone" (or "Check it against your package"); a photo of the nutrition label lets the check finish while you wait, and nobody else sees the food until it passes.',
    barcode: 'Tap Add, then Scan, and point the camera at the barcode; you can also type the number under it. If the product is not found, you can create it once and it stays in My foods.',
    photo: 'Tap Add, then Photo, and take a picture of your plate. The app suggests what it sees and you confirm or correct each item before anything is logged. Food photos only.',
    recipe: 'Open More → My foods and meals and choose New recipe. Add the ingredients and the number of servings, and the recipe becomes a food you can log by the serving.',
    copy: 'On Today, open the menu on a meal and choose "Copy … from the day before". When a day is still empty, one button above the meals copies the whole day before. To reuse a meal later, choose "Save as a meal" in the same menu, and it appears under Meals on the Add screen.',
    savedMeal: 'On Today, open the menu on a meal and choose "Save as a meal"; it then appears under Meals on the Add screen. For single foods, tap the star on a food to keep it under Favorites.',
    edit: 'On Today, tap the entry you want to change. You can alter the amount or the meal, or delete it. Right after logging there is also an Undo.',
    custom: 'Tap Add, then Create, and enter the name and the figures from the label. It is saved to My foods and comes up in search from then on.',
    quick: d.numbers ? 'Tap Add, then Quick add: say what it was and give a rough calorie figure. A rough entry is better than a blank.' : 'Tap Add, then Quick add: say what it was and pick a size. A rough entry is better than a blank.',
    describe: 'Tap Add, then Describe, and type what you ate in your own words ("two eggs, toast and a coffee"). The app splits it into foods for you to confirm. You can also tell me here in the chat.',
    backup: 'Open More → Backup and data. You can export a backup file, export the food log or your weigh-ins as CSV, and restore from a backup file on another device. If you sign in, the optional online backup does this for you.',
    reminder: 'A reminder at mealtimes helps most people who forget. Open More → Meals: each meal can have an alarm at its time, and your phone asks once for permission to show notifications. Logging right after eating, before you leave the table, is the habit that tends to stick.',
    install: 'In your browser\'s share or menu button, choose "Add to Home Screen". Portion Daily then opens like an app and works without a connection; packaged-food search and the cloud voice are the only parts that need one.',
    bodyCheckin: 'Weighing is one way to check in, and it is optional. In More → How you track, under Other check-ins, you can turn on a waist measurement, a measured body fat, or a photo check-in, and they appear on Progress. For the photo check-in you mark your own outline on a front and a side photo: the photos stay on your device and are not kept, and only your waist as a share of your height is saved. These are a record for you: they set none of your targets, and every few weeks is plenty.',
    weigh: 'Open Progress and use the weight card at the top. A morning reading before eating is the most consistent, and the app follows the trend rather than any single number.',
    water: 'The Water card is on Today; one tap adds a glass. You can also tell me, for example "I drank 500 ml".',
    steps: 'The Activity card on Today takes your steps (or active calories, if you chose that in More → How you track). They are for your own record: food targets are never raised for exercise.',
    notes: 'At the bottom of Today, "Add a note about the day" takes a line or two: how it went, what helped. Your notes stay on your device, and Progress lists the recent ones.',
    report: 'Open Progress and scroll to Nutrition report: averages for the last 7 or 30 days against your targets, where your calories come from, and the foods you log most.',
    log: 'Tap Add. You can search, scan a barcode, describe a meal in words, take a photo, or use Quick add; recent foods and your saved meals are one tap. You can also just tell me what you ate.',
    general: 'Most things start from two places. Add is for logging: search, Scan, Describe, Photo, Quick add and Create. More holds every setting, grouped the same way as the setup questions. Tell me what you are trying to do and I will point you to it.',
  }[d.topic] || 'Tell me what you are trying to do and I will point you to the right place.'),
  weekShape: (d, f) => {
    const base = `By default every day has the same target (${f.e(d.averageKcal)} for you).`;
    const noClaim = ' An uneven week is a matter of taste: with the same weekly total the result is the same.';
    if (d.on) return `Your week is shaped: ${f.list(d.highNames)} ${d.highNames.length === 1 ? 'is' : 'are'} at ${f.e(d.highKcal)} and the other days at ${f.e(d.lowKcal)}, which averages ${f.e(d.averageKcal)} a day. Today is ${d.todayHigh ? 'a higher day' : 'one of the other days'}: ${f.e(d.todayKcal)}.${noClaim} You can change it under More → Goal and pace.`;
    if (d.off === 'noDeficit') return `${base} The app is not running a deficit for you at the moment, so the days stay even.`;
    if (d.off === 'notOffered') return `${base} A shaped week is not offered with your health details, so the days stay even.`;
    if (d.off === 'needsTraining') return `${base} Refeed days are for people who do regular strength training during a loss phase; you can say so under More → Profile. Up to three higher days of your own choosing are available to you under More → Goal and pace.${noClaim}`;
    if (d.off === 'notInLoss') return `${base} Refeed days belong to a loss phase, and you are not in one now. Up to three higher days of your own choosing are available under More → Goal and pace.${noClaim}`;
    if (d.off === 'notNow') return `${base} During a break, a holiday or a habits-only plan the days stay even; any choice you made is kept for afterwards.`;
    return d.asked === 'refeed'
      ? `${base} If you prefer, you can have two refeed days in a row each week: those days sit at, or toward, the energy you use, with the extra as carbohydrate, and the other five carry the week's gap. No day goes under the minimum the app plans for.${noClaim} It is under More → Goal and pace.`
      : `${base} If you prefer, you can choose up to three higher days a week; the other days are lowered so the week adds up to the same total. No day goes under the minimum the app plans for, and in a loss phase none goes above the energy you use.${noClaim} It is under More → Goal and pace.`;
  },
  activityDone: (d, f) => `Well done on getting that in: activity is worth doing for its own sake, for your health, your mood and your muscle.${d.numbers ? ` Your food target stays at ${f.e(d.targetKcal)} today. The app never adds or subtracts food for exercise: device estimates of energy used are unreliable, and your weight trend already reflects how active you are.` : ' Food and exercise are kept separate here: nothing you eat has to be matched to it.'}${d.stepsOn ? ' If you track steps, the Activity card on Today takes them.' : ''} If you are hungry afterwards, eat: a meal with protein in it is a sound choice.`,
  exerciseCalories: (d, f) => `No: there is nothing to eat back. ${d.numbers ? `Your target (${f.e(d.targetKcal)} today) already counts how active you are, because the app works out your energy use from your own weight trend and food log, activity included.` : 'The app keeps food and exercise separate.'} Watches and machines can be far off when they estimate energy used, so adding their figure to your food would mostly add error. If training leaves you hungrier, eat: and if that keeps happening, the weekly review will see it in your trend and raise your target.`,
  goalChange: (d) => {
    const where = ' You change it under More → Goal and pace, and the app works out the new plan from there.';
    if (d.wants === 'lose' && d.blocked) return 'The app is not running a deficit for you at the moment, so a loss goal would not change your targets. More → Health check explains why.';
    if (d.wants === 'gain') return `A muscle-gain phase is a small surplus alongside strength training, kept slow so that most of what you add is muscle.${d.lifts ? '' : ' It only works with regular strength training: until you record that under More → Profile, the app holds you at maintenance rather than adding calories.'} If you have just finished a loss phase, some weeks at maintenance first tend to make the next phase go better.${where}`;
    if (d.wants === 'maintain') return `Holding your weight is a goal of its own, and a sound one: it is where a new weight becomes normal for you. Your target moves to the energy you use, and the app keeps watching your trend.${where}`;
    if (d.wants === 'recomp') return `Recomposition means eating close to maintenance with high protein and strength training on three or more days a week. It suits people who are new to lifting or carrying more body fat; progress shows in your waist and your strength more than on the scale.${where}`;
    return `A loss phase is a steady deficit with an end: your goal, its planned length, or 10% of your starting weight, whichever comes first, followed by maintenance.${where}`;
  },
  variety: (d, f) => `Fair enough: eating the same things is easy to log, and it gets dull. A simple way to change it without starting over is to keep the shape of the meal and swap one part: a different protein food (fish, eggs, beans or lentils, tofu, yogurt, another cut of meat), a different vegetable or fruit, or a different starchy food (potatoes, pasta, bread, oats, other grains).${d.perMealProteinG ? ` About ${f.g(d.perMealProteinG)} of protein in the meal keeps it in line with your plan.` : ''} ${d.canPlan ? 'I can also re-plan the day with different meals from the food table.' : 'The Add screen suggests foods that fit what is left of your day.'} No food is off limits here.`,
  settings: (d) => (d.where
    ? `You can change that under More → ${d.where}. I will take you there.${d.dietClaim ? ' Once it is in your food rules, the search, the meal plans and my suggestions all leave those foods out. Please still check labels yourself: I cannot tell you that a food is free of an allergen.' : ''}`
    : 'Settings are under More. Tell me what you want to change and I will point you to the right place.'),
  myth: (d) => ({
    fasting: `Eating inside a set window makes no difference by itself: in controlled trials, people who ate the same amount in a shorter window ended up in the same place as people who did not. So it is a scheduling preference, not a method, and I neither recommend it nor advise against it. If a later first meal or an earlier last meal suits your day, you can set your meal times under More → Meals${d.numbers ? '; your calorie and protein targets stay exactly the same' : ''}. The app always plans at least two eating occasions a day, and going a whole day without eating is not part of any plan here.`,
    keto: `A ketogenic or very-low-carbohydrate diet loses the same fat as any other when calories and protein are matched; it has no metabolic advantage. Two things are worth knowing: the fast drop in the first week is water, not fat, and LDL cholesterol can rise on it, which is worth a check with your doctor if you stay on it. It is a preference, not a recommendation.${d.lowCarbOffered ? ' If it suits how you like to eat, you can pick the eating pattern under More → Targets; protein and fiber targets stay the same.' : ''}`,
    carbs: 'Carbohydrates do not cause fat gain by themselves. When calories and protein are the same, low-carbohydrate and low-fat diets lose the same amount of fat; the best split is the one you can keep to. Your targets set protein first, then fat, and the rest is carbohydrate.',
    sugar: `Sugar is not uniquely fattening: at the same calories it does not cause more fat gain than other foods. Health guidelines suggest keeping added sugars under 10% of your energy${d.sugarG ? `, which is about ${d.sugarG} g a day at your target` : ''}; the sugar in whole fruit and plain milk is not counted in that. Sweeteners and diet drinks are a matter of taste: they do not count against your targets.`,
    bestDiet: 'No diet has been shown to beat the others when calories and protein are matched, and your genes or body type do not pick one for you. The best one is the one you can keep to. The default eating pattern here is Mediterranean-style, which has good evidence for long-term health: vegetables, fruit, beans, whole grains, fish, olive oil.',
    timing: 'Meal timing has little effect. Eating more often does not speed up your metabolism, eating late does not cause gain by itself, and breakfast is optional. Use the pattern that suits your day.',
    metabolism: 'Your metabolism is not broken. Energy use does fall a little as you lose weight (a lighter body uses less, roughly 22 kcal a day for each kilogram lost), and there is a small extra slowdown during a diet, about 100 kcal a day. Neither stops fat loss. The app does not guess at this: it measures your real energy use from your own log and weight trend.',
    calories: 'For body weight, the total energy you eat is what counts, and the app judges it from your weight trend rather than trusting any single log entry. What you eat still matters for health, and many people find protein and high-fiber foods more filling. You do not need special or "clean" foods.',
    spot: 'Fat cannot be lost from one chosen place: where it comes off first is decided by your body, not by the exercise or food you pick. A steady overall loss reaches every area in time.',
    fat: 'Dietary fat is not the enemy, and it is needed: the app keeps yours at 20% of energy or more. For heart health, guidelines suggest keeping saturated fat under 10% of energy and favoring olive oil, nuts and fish.',
    general: 'Most diet rules you hear are not supported by controlled trials. What holds up: total energy decides weight change, enough protein protects muscle, and the best pattern is one you can keep to.',
  }[d.topic] || 'Most diet rules you hear are not supported by controlled trials. What holds up: total energy decides weight change, enough protein protects muscle, and the best pattern is one you can keep to.'),
  weighFreq: (d) => `Daily weighing gives the most reliable trend, and at least ${d.minPerWeek} mornings a week is enough for the app to act on. The best time is on waking, after the bathroom, before eating or drinking, on the same scale. Single readings bounce around, which is why the app follows the trend line.${d.trendOnly ? ' You are set to see the trend only, without single readings.' : ' If single readings bother you, you can show the trend only, or weigh weekly, under More → How you track.'} Weighing is optional: the food diary and habits work without it.`,
  goalTime: (d, f) => {
    const forecast = d.hasForecast ? `If your current pace holds, your trend would be around ${f.w(d.lowKg)} to ${f.w(d.highKg)} in ${f.weeks(d.weeks)}.` : 'There is not enough of a trend yet for a forecast.';
    const limit = ' I do not forecast further than eight weeks: loss slows as weight falls, so longer predictions mislead.';
    const first = d.goalType === 'lose' && d.first5Kg ? ` A realistic first goal is 5 to 10% of your starting weight over about six months, which for you is ${f.w(d.first10Kg)} to ${f.w(d.first5Kg)}; health markers already improve at 3 to 5%.` : '';
    const goal = d.goalKg ? ` Your goal is set at ${f.w(d.goalKg)}.` : d.goalType === 'lose' ? ' You have not set a goal weight, and you do not need one.' : '';
    return `${forecast}${limit}${first}${goal} I cannot tell you an "ideal" weight: there is no such number, and the app only keeps goals inside the healthy range for your height.`;
  },
};

// The "why" behind an answer, for "tell me more" and "why?".
const MORE = {
  bodyCheckin: 'In pooled studies a waist under half of height goes with lower risk of diabetes and heart disease, and the ratio sorts people better than weight for height does. The body-fat figure is an equation, not a measurement: against a scan it is off by about 4 points for a typical person, and the photo method has not been checked against a scan at all, which is why you see a range. For the same person measured the same way, the change over months is the useful part.',
  status: 'The targets are shown as ranges on purpose: within 10% of your calories, and at least 90% of your protein, counts as on target. A day is one data point; the plan is judged over weeks.',
  left: 'What is "left" is simply your target minus what you have logged. Exercise is not added to it: watch estimates of energy burned are unreliable, and your weight trend already reflects how active you are.',
  leftOver: 'After a day over target the app changes nothing, and neither should you: cutting back the next day tends to start a cycle of restriction and overeating. People who treat a slip as ordinary do better over time than people who try to pay it back.',
  eatIdeas: 'A meal built around a protein food, with vegetables or fruit and a starchy food, covers your protein and is one many people find satisfying. The planner uses foods you already eat and adjusts the amounts so the day adds up.',
  explainCalories: 'The steps: a formula gives a first estimate of your resting energy use; your activity level scales it; then, as you log, your own intake and weight trend replace the formula. The deficit is sized from the pace you chose and capped (a share of your energy use, an absolute limit, and a minimum daily intake) so that it stays safe. The figure is then held between weekly reviews and changed in small steps only.',
  explainProtein: 'Protein needs scale with lean tissue, not with total body weight, which is why a higher body weight is adjusted downward. The body can use more than 30 g at a meal, so the per-meal figure is a guide, not a ceiling. With healthy kidneys, intakes in this range have not been shown to harm them.',
  explainTdee: 'The measurement works like this: if you logged a certain intake and your trend weight changed by a certain amount, the gap between the two tells how much energy you used. The first two weeks after any change of phase are left out, because the scale then mostly shows water. Because the method uses your own log, a consistent habit of under-recording cancels out.',
  phase: 'Plans are built in phases for a reason: appetite, energy and training all wear down in a long deficit, and people who practice holding a weight keep it off more often. A loss phase runs 8 to 16 weeks and never beyond 24 weeks of deficit; maintenance follows, for at least four weeks.',
  dietBreak: 'In trials, people who took planned breaks lost about the same amount of fat as people who dieted straight through, and some reported less hunger. So a break is about making the plan easier to live with, not about speeding it up.',
  scaleUp: 'Your body stores carbohydrate with three to four parts water, and salt holds water too, so a single meal can move the scale by more than a week of fat loss. The trend line smooths this out: each new reading moves it by only a tenth of the difference.',
  progress: 'Pace is read from the slope of your trend over the last two weeks, and compared with the pace you chose. Anything within 0.15% of body weight a week of the plan counts as on target.',
  reviewDecision: 'The weekly review follows a fixed order. It waits four weeks into a phase. If you are losing too fast it raises calories. If you are slow, it first checks logging and weigh-ins, then asks for a week of careful logging, then offers a break, and only then lowers calories, by one small step.',
  lapse: 'Self-kindness after a slip is not softness: in studies it predicts better eating afterwards, while self-criticism predicts giving up. That is why the app never asks you to pay a slip back.',
  hunger: 'Many people find protein foods, and foods with a lot of water and fiber (vegetables, fruit, beans, soups), more filling for their calories. That is experience more than proof, so use what works for you. Constant, distracting hunger is treated as a sign the plan is too hard, and the weekly review acts on it.',
  craving: 'Flexible control (targets as ranges, every food allowed) is linked with better long-term results than rigid, all-or-nothing rules, which tend to end in overeating.',
  maintenance: 'Regain after weight loss is common, and it tends to start small. That is why the app watches your trend and speaks up at 2%, rather than waiting until it is a large problem.',
  activity: 'Most of the benefit of walking is reached between 7,000 and 10,000 steps a day. Strength training matters in a deficit because without it a larger share of what you lose is muscle.',
  timing: 'In controlled trials, people told to eat breakfast did not lose more weight than people told to skip it, and meal frequency made no difference once calories were equal.',
  myth: 'These points come from controlled feeding studies and large trials comparing diets head to head, not from what worked for one person.',
  weighFreq: 'In studies, regular weighing goes with better results, and a frequent reading lets the trend catch drift early. For some people frequent weighing raises anxiety, which is why the app lets you hide single readings or weigh less often.',
  goalTime: 'Weight loss is not linear: the old "3,500 calories a pound" rule overestimates it more and more over time. That is why the forecast is short and given as a range.',
  motivation: 'Plans work best when they are your own choice and tied to something you care about, not to pressure. That is why the app asks what matters to you and lets you set the pace.',
  burden: 'Logging helps mainly through consistency, not precision. Four logged days a week is enough to count, and simpler methods such as hand portions work for many people.',
  consistency: 'Consistency is counted by week, not as an unbroken chain, so that one missed day cannot wipe out a record. That design is deliberate.',
  weekend: 'The app compares Friday to Sunday with Monday to Thursday. It only raises it when the difference is over 20% in two of the last three weeks and your pace is behind plan.',
  water: 'There is no universal daily water requirement: needs vary several-fold between people, and the "eight glasses" rule has no experimental basis.',
  habitSuggest: 'Habits stick when they are tied to a cue ("when I sit down to a meal") rather than left to memory, and forming one takes about two months on average, with wide variation.',
  habitProgress: 'Habits stick when they are tied to a cue rather than left to memory, and forming one takes about two months on average, with wide variation.',
  eatingOut: 'Restaurant meals often contain more than their stated calories, which is why an honest estimate on the high side is the right way to log them.',
  foodInfo: 'Food-table values are averages. Any single entry can be off by about a fifth, which is fine: the plan is steered by your weight trend, not by any one number.',
  evidence: 'Each rule carries a grade from A (several good trials agree) to D (expert judgment where trials do not exist), and the safety rules are deliberately strict.',
  holiday: 'In studies, adults gain a little over holiday periods and do not fully lose it in the months after. Planning the days at maintenance, and looking again two weeks later, is the app\'s answer to that; the check-in is information, not a verdict.',
  event: 'Restaurant and party food usually carries more salt and carbohydrate than home cooking, and both hold water. That is why the scale after an occasion says little about fat.',
  celebrate: 'The app praises what you do, not what the scale shows, on purpose: actions are in your hands every day, while a single reading swings with water, salt and timing.',
  unwell: 'Unwell mode moves your target to the energy you use and freezes anything that counts days, so that being ill costs you nothing in the app. A phase interrupted for more than two weeks starts its review clock again.',
  snacking: 'In controlled trials, how often people eat makes no difference to fat loss once calories are equal. If-then plans work because the decision is made in advance, when it is easy, instead of in the moment.',
  recapDay: 'Food-table values are averages, so a day\'s total is an estimate. The plan is steered by your weight trend, which is why a rough log is enough.',
  recapWeek: 'A week counts as consistent from four logged days, and a day counts as on target within 10% of your calories. Both are ranges on purpose.',
  support: 'People who have someone in their corner tend to keep going for longer. That is why a partner here sees your effort (that you logged) and nothing private.',
  eatingEnough: 'The minimum is a limit, not a goal: 1,200 kcal a day for women and 1,500 for men, higher with hard training. Lower intakes are for programs supervised by a clinician, and logging well below it for several days makes the app ask you about it.',
  weekShape: 'Trials comparing even and uneven weeks at the same weekly calories find the same loss. The limits are there so that no single day is extreme: at most 15% of the week is moved, and every day stays above the minimum.',
  exerciseCalories: 'Extra activity is partly offset elsewhere in the day, and device estimates can be far out. Measuring energy use from your own intake and trend avoids both problems.',
  activityDone: 'Watches and machines can be off by a large margin when they estimate calories burned, and the body partly offsets extra activity elsewhere. Your weight trend already includes all of it, which is why the app steers by that.',
  goalChange: 'The goal is always your choice. What the app adds is the order: maintenance between phases, a surplus only with strength training, and a deficit only when the health check allows one.',
  variety: 'No single food or meal pattern is required. A varied diet built around protein foods, vegetables, fruit, beans and whole grains covers most needs.',
  privacy: 'The only things that ever leave your device are the ones you choose: packaged-food searches, signing in to your BatesAI account, the optional backup, the optional community features, and the cloud voice (on by default, off under More → Coach).',
};

/** Turn a list of fact parts into text. seed picks among variants so wording varies between turns. */
export function render(parts, { state, today, tone = 'warm', seed = 0 } = {}) {
  const f = formatter(state, today);
  const out = [];
  parts.forEach((part, i) => {
    const fn = part && T[part.key];
    if (!fn) return;
    const made = typeof fn === 'function' ? fn(part.data || {}, f, tone) : fn;
    const text = Array.isArray(made) ? made[(seed + i) % made.length] : made;
    if (text) out.push(String(text).replace(/\s+/g, ' ').trim());
  });
  return out.join(' ');
}

/** The follow-up explanation for the last thing the coach talked about, or null. */
export function more(key) {
  return MORE[key] || null;
}

/** Every fact key that has wording (for tests). */
export const TEMPLATE_KEYS = Object.keys(T);
export const MORE_KEYS = Object.keys(MORE);
