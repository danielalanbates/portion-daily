// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — first-run setup. Nine short steps, each with safe defaults:
// goal and pace → about you → health check → food you eat → how to track →
// what moves you → meals → coach and look → your plan. Every setting in More
// is one of these answers (Daniel, Dec 13 2026: "The settings should only exist
// to modify question answers"), so a new setting must be added here too.
// Nothing is written to the state until "Start"; the draft lives in this
// module so a re-render never loses typing.

import { askAlarmPermission, scheduleAlarms } from '../alarms.js';
import { MOTIVES } from '../../engine/motivation.js';
import { h, icon, banner, field, segmented, toast, switchRow, pickBox } from '../dom.js';
import { CONDITIONS, SCOFF_ITEMS, evaluate as evaluateSafety, minGoalKg, HELP_RESOURCES, ageOf, MESSAGES } from '../../engine/safety.js';
import { PRESETS, suggestRuleWords, isRuleWord } from '../../engine/rules.js';
import { isDayKey } from '../../core/dates.js';
import { ACTIVITY_LEVELS, formulaTdee, energyDensity, fatMassKg } from '../../engine/energy.js';
import { computeTargets, DIET_STYLES, lossRate, gainRate } from '../../engine/targets.js';
import { weightIn, weightOut, lengthIn, ftInToCm, round, formatEnergy, energyIn, energyOut, volumeIn, volumeOut } from '../../engine/units.js';
import { foodLanguageField } from '../food-language.js';
import { TRACKERS, BODY_CHECKINS, ACTIVITY_INPUTS, TONES, DAYS, ACCENTS, DAY_START_HOURS, dayStartLabel, PACES, paceToPct } from '../options.js';
import { RULE_WORDS } from '../../data/rule-words.js';
import { importJSON } from '../../core/store.js';
import { accountAvailable } from '../../core/account.js';
import { microsAvailable } from '../../data/micros.js';

const STEPS = ['hello', 'goal', 'you', 'health', 'food', 'tracking', 'motivation', 'meals', 'coach', 'plan'];

/** Food-rule kinds asked in the food step (allergens are asked in the health check). */
const EATING_KINDS = [['diet', 'Ways of eating'], ['faith', 'Faith'], ['medical', 'Other']];

const GOALS = [
  { id: 'lose', icon: 'flame', title: 'Lose fat', sub: 'A steady, sustainable deficit' },
  { id: 'maintain', icon: 'scale', title: 'Stay where I am', sub: 'Hold my weight and eat well' },
  { id: 'gain', icon: 'dumbbell', title: 'Build muscle', sub: 'A small surplus alongside strength training' },
  { id: 'recomp', icon: 'repeat', title: 'Lose fat and build muscle', sub: 'Best when you are new to lifting' },
  { id: 'habits', icon: 'leaf', title: 'Just build better habits', sub: 'No numbers unless I ask for them' },
];

const TRACKING = [
  { mode: 'habits', level: 0, icon: 'leaf', title: 'Habits only', sub: 'One or two small habits. No food logging.' },
  { mode: 'portions', level: 1, icon: 'hand', title: 'Hand portions', sub: 'Count palms, fists and thumbs. No weighing, no numbers.' },
  { mode: 'calories', level: 2, icon: 'flame', title: 'Calories and protein', sub: 'Log what you eat; watch two numbers. Most people start here.' },
  { mode: 'macros', level: 3, icon: 'progress', title: 'Full macros', sub: 'Calories, protein, carbs and fat.' },
  // Shown only once the app ships vitamin data (data/micros-meta.js).
  ...(microsAvailable() ? [{ mode: 'micros', level: 4, icon: 'pill', title: 'Micronutrients', sub: 'Everything in full macros, plus vitamins and minerals against your daily reference.' }] : []),
];

const MOTIVE_ICONS = { social: 'users', fiscal: 'wallet', self: 'sparkle', data: 'progress' };

const MEAL_SETS = {
  2: [['Lunch', '12:30'], ['Dinner', '18:30']],
  3: [['Breakfast', '07:30'], ['Lunch', '12:30'], ['Dinner', '18:30']],
  4: [['Breakfast', '07:00'], ['Lunch', '12:00'], ['Snack', '15:30'], ['Dinner', '18:30']],
  5: [['Breakfast', '07:00'], ['Snack', '10:00'], ['Lunch', '12:30'], ['Snack 2', '15:30'], ['Dinner', '18:30']],
  6: [['Breakfast', '07:00'], ['Snack', '10:00'], ['Lunch', '12:30'], ['Snack 2', '15:30'], ['Dinner', '18:30'], ['Evening', '20:30']],
};

function freshDraft(state) {
  const p = state.profile;
  const latest = state.weights.length ? state.weights[state.weights.length - 1].kg : state.goal.startWeightKg;
  return {
    goal: state.goal.type || 'lose',
    weightUnit: p.units.weight, heightUnit: p.units.height,
    weight: Number.isFinite(latest) ? String(round(weightOut(latest, p.units.weight), 1)) : '',
    heightCm: p.heightCm, heightFt: '', heightIn: '', heightCmText: p.heightCm ? String(Math.round(p.heightCm)) : '',
    birthDate: p.birthDate || '',
    sex: p.sex,
    activity: p.activity || 'light',
    lifts: !!p.resistanceTraining, liftDays: p.trainingDaysPerWeek || 3, liftYears: p.trainingYears || 0,
    goalWeight: Number.isFinite(state.goal.targetWeightKg) ? String(round(weightOut(state.goal.targetWeightKg, p.units.weight), 1)) : '',
    pregnant: !!p.screen.pregnant, breastfeeding: !!p.screen.breastfeeding, postnatal8w: !!p.screen.postnatal8w,
    edHistory: null, scoff: [null, null, null, null, null],
    conditions: [...(p.screen.conditions || [])], statement: null, declined: false,
    allergens: (state.prefs.rules.presets || []).filter((id) => PRESETS.some((x) => x.id === id && x.kind === 'allergen')),
    tracking: state.meta.migratedFrom === 1 ? 'macros' : 'calories',
    motives: [], why: state.goal.why || '',
    mealCount: Math.min(6, Math.max(2, state.prefs.meals.names.length)) || 4,
    keepMeals: state.meta.migratedFrom === 1,
    mealAlarms: Object.keys(state.prefs.reminders.mealAlarms || {}).length > 0,
    // Asked since Dec 13 2026 so that every setting is a setup answer.
    name: p.name || '',
    energyUnit: p.units.energy || 'kcal',
    bodyFat: Number.isFinite(p.bodyFatPct) ? String(p.bodyFatPct) : '',
    cycle: !!p.cycle,
    pace: null, // null keeps the saved pace (or the rule's default); else 'gentle' | 'steady' | 'faster'
    eating: (state.prefs.rules.presets || []).filter((id) => PRESETS.some((x) => x.id === id && x.kind !== 'allergen')),
    avoid: [...(state.prefs.rules.bannedOther || [])],
    weighing: state.prefs.weighing.frequency || 'daily',
    body: { waist: false, bodyFat: false, photo: false, ...(state.prefs.body || {}) },
    weightDisplay: state.prefs.weighing.display || null,
    hideNumbers: !!state.prefs.hideNumbers,
    dietStyle: state.prefs.diet.style || 'balanced',
    trackers: { ...state.prefs.trackers },
    activityInput: state.prefs.activityInput === 'kcal' ? 'kcal' : 'steps',
    foodLanguage: state.prefs.foodLanguage || '',
    dayStartHour: Number.isFinite(state.prefs.ui.dayStartHour) ? state.prefs.ui.dayStartHour : 3,
    coachName: state.prefs.coach.name || 'Coach',
    tone: state.prefs.coach.tone || 'warm',
    reviewDay: Number.isFinite(state.prefs.coach.checkInWeekday) ? state.prefs.coach.checkInWeekday : 1,
    cloudAI: state.prefs.coach.cloudAI !== false,
    theme: state.prefs.ui.theme || 'auto',
    accent: state.prefs.ui.accent || 'green',
    largeText: !!state.prefs.ui.largeText,
    targetMode: state.plan.mode === 'manual' && state.plan.manualTargets ? 'manual' : 'auto',
    manualKcal: state.plan.manualTargets && Number.isFinite(state.plan.manualTargets.kcal) ? String(Math.round(energyOut(state.plan.manualTargets.kcal, p.units.energy || 'kcal'))) : '',
    manualProtein: state.plan.manualTargets && Number.isFinite(state.plan.manualTargets.proteinG) ? String(state.plan.manualTargets.proteinG) : '',
    water: '',
    // The shape of the week (rules I1, G5): 'even', 'weekend' (Saturday and Sunday a little higher), or 'keep' what More already holds.
    weekShape: state.plan.cycling && state.plan.cycling.enabled ? 'keep' : 'even',
  };
}

/** My own numbers from setup: calories and protein typed, fat at 30% and carbs filling the rest. Null when the calories do not look right. */
export function manualTargetsFrom(kcalText, proteinText, energyUnit, base = null) {
  const kcal = energyIn(Number(kcalText), energyUnit);
  if (!(kcal >= 800 && kcal <= 8000)) return null;
  const k = Math.round(kcal);
  const protein = Number(proteinText);
  const proteinG = protein >= 20 && protein <= 500 ? Math.round(protein) : Math.round((k * 0.25) / 4);
  if (base && base.kcal === k && base.proteinG === proteinG) return { ...base };
  const fatG = Math.round((k * 0.3) / 9);
  const carbsG = Math.max(0, Math.round((k - proteinG * 4 - fatG * 9) / 4));
  return { kcal: k, proteinG, fatG, carbsG, fiberG: null, waterMl: null, proteinIsFloor: true };
}

let ui = null;

function init(ctx) {
  if (!ui) ui = { step: 0, draft: freshDraft(ctx.state), error: '' };
  return ui;
}

function heightCmOf(d) {
  if (d.heightUnit === 'cm') return lengthIn(d.heightCmText, 'cm');
  if (d.heightFt === '' && d.heightIn === '') return d.heightCm || null;
  return ftInToCm(d.heightFt, d.heightIn);
}

/** The draft as a state-shaped object, for the safety check and the plan preview. */
function preview(ctx) {
  const d = ui.draft;
  const s = JSON.parse(JSON.stringify(ctx.state));
  const kg = weightIn(d.weight, d.weightUnit);
  const cm = heightCmOf(d);
  const born = isDayKey(d.birthDate) ? d.birthDate : null;
  Object.assign(s.profile, {
    sex: d.sex, birthDate: born, birthYear: born ? Number(born.slice(0, 4)) : null,
    heightCm: cm && cm > 90 && cm < 250 ? cm : null, activity: d.activity,
    resistanceTraining: d.lifts, trainingDaysPerWeek: d.lifts ? d.liftDays : 0, trainingYears: d.lifts ? d.liftYears : 0,
    trainingHoursPerWeek: d.lifts ? d.liftDays : 0,
  });
  s.profile.units.weight = d.weightUnit;
  s.profile.units.height = d.heightUnit;
  s.profile.units.energy = d.energyUnit;
  s.profile.units.volume = d.weightUnit === 'kg' ? 'ml' : 'floz';
  s.profile.name = d.name.replace(/\s+/g, ' ').trim().slice(0, 40);
  const bf = Number(d.bodyFat);
  s.profile.bodyFatPct = d.bodyFat !== '' && bf >= 3 && bf <= 70 ? bf : null;
  s.profile.cycle = d.sex === 'male' ? false : d.cycle;
  s.profile.screen = {
    ...s.profile.screen, answeredAt: d.declined ? null : new Date().toISOString(), declined: d.declined,
    pregnant: d.pregnant, breastfeeding: d.breastfeeding, postnatal8w: d.postnatal8w, edHistory: d.edHistory === true,
    scoff: d.scoff.map((x) => x === true), conditions: [...d.conditions],
    statement: d.statement ? { kind: d.statement, date: ctx.today() } : s.profile.screen.statement,
  };
  const goalKg = weightIn(d.goalWeight, d.weightUnit);
  s.goal = { ...s.goal, type: d.goal, targetWeightKg: d.goalWeight !== '' && goalKg > 0 ? goalKg : null, why: d.why.trim() };
  const kgOk = kg > 20 && kg < 400 ? kg : null;
  // Pace: setup's three choices map onto the rule's range (C1/C5); a new goal type starts at the default.
  if (d.pace) {
    const safety = evaluateSafety(s, ctx.today(), kgOk);
    const rate = d.goal === 'lose' && kgOk ? lossRate(s.profile, kgOk, safety, null) : d.goal === 'gain' ? gainRate(s.profile, null) : null;
    s.goal.ratePctPerWeek = paceToPct(d.pace, rate);
  } else if (d.goal !== ctx.state.goal.type) s.goal.ratePctPerWeek = null;
  s.prefs.diet.style = d.dietStyle;
  s.prefs.trackers = { ...s.prefs.trackers, ...d.trackers };
  s.prefs.activityInput = d.activityInput === 'kcal' ? 'kcal' : 'steps';
  s.prefs.foodLanguage = d.foodLanguage || null;
  const manual = d.targetMode === 'manual' ? manualTargetsFrom(d.manualKcal, d.manualProtein, d.energyUnit, ctx.state.plan.manualTargets) : null;
  s.plan.mode = manual ? 'manual' : 'auto';
  if (manual) s.plan.manualTargets = manual;
  const water = volumeIn(Number(d.water), s.profile.units.volume);
  if (d.water !== '' && water >= 1000 && water <= 4000) s.plan.custom = { ...s.plan.custom, waterMl: Math.round(water) };
  // The engine applies a shape only where the rules allow one (engine/week.js); here the answer is just recorded.
  if (d.weekShape === 'even') s.plan.cycling = { ...(s.plan.cycling || {}), enabled: false };
  else if (d.weekShape === 'weekend') s.plan.cycling = { enabled: true, kind: 'flex', highDays: [6, 0], highDeltaKcal: 200 };
  return { s, kg: kgOk };
}

function choiceList(options, selected, onPick, { multi = false } = {}) {
  return h('div', { role: multi ? 'group' : 'radiogroup' }, options.map((o) => {
    const on = multi ? selected.includes(o.id) : selected === o.id;
    return h('button', {
      class: 'choice', type: 'button', role: multi ? null : 'radio',
      [multi ? 'aria-pressed' : 'aria-checked']: String(on),
      onClick: () => onPick(o.id),
    }, o.icon ? h('span', { class: 'choice-icon' }, icon(o.icon, 20)) : null, h('span', { class: 'grow' }, h('span', { class: 'choice-title', text: o.title }), o.sub ? h('span', { class: 'choice-sub', text: o.sub }) : null));
  }));
}

function yesNo(label, value, onChange) {
  return h('div', { class: 'field' },
    h('p', { class: 'field-label', text: label }),
    segmented({ label, options: [{ label: 'No', value: false }, { label: 'Yes', value: true }], value, onChange, small: true }));
}

function numberInput(value, onInput, { placeholder = '', inputmode = 'decimal', min = null, max = null, ariaLabel = null } = {}) {
  return h('input', { class: 'input', type: 'text', inputmode, value, placeholder, 'aria-label': ariaLabel, min, max, autocomplete: 'off', onInput: (e) => onInput(e.target.value.replace(',', '.')) });
}

// ---------------- steps ----------------

/** The shared BatesAI sign-in on the first screen: brings an existing diary to this device. */
function signInRow(ctx) {
  if (!accountAvailable()) return null;
  const st = ctx.account ? ctx.account.status : null;
  if (st && st.signedIn) {
    return h('p', { class: 'small muted center', text: st.syncing ? 'Checking your BatesAI account for a diary…' : `Signed in as ${st.user.email || st.user.name}. Finish setup and your diary is kept in your account.` });
  }
  return h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: () => ctx.navigate('/account?from=welcome&mode=signin') }, 'I already have a BatesAI account');
}

function stepHello(ctx) {
  const migrated = ctx.state.meta.migratedFrom === 1;
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onChange: async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const next = importJSON(await file.text());
      if (!next.meta.onboardedAt) next.meta.onboardedAt = new Date().toISOString();
      ctx.store.replace(next, 'import');
      ui = null;
      toast('Backup restored.');
      ctx.navigate('/today', { replace: true });
    } catch (err) {
      toast('That file is not a Portion Daily backup.');
    }
    e.target.value = '';
  } });
  return [
    h('div', { class: 'stack-l' },
      h('img', { src: './icons/icon.svg', width: '72', height: '72', alt: '' }),
      h('h1', { class: 'big-title', text: migrated ? 'Welcome back to Portion Daily' : 'Welcome to Portion Daily' }),
      h('p', { class: 'lead', text: migrated
        ? 'Everything you logged is still here. A two-minute setup unlocks the new coach, adaptive targets and more.'
        : 'A free food diary with a coach that meets you where you are, from first habit to full macro tracking.' }),
      h('ul', { class: 'stack' },
        h('li', { class: 'row' }, h('span', { class: 'badge', text: 'Private' }), h('span', { class: 'grow', text: 'Your diary stays on this device unless you sign in. No ads.' })),
        h('li', { class: 'row' }, h('span', { class: 'badge', text: 'Honest' }), h('span', { class: 'grow', text: 'Every number comes with its reason and the evidence behind it.' })),
        h('li', { class: 'row' }, h('span', { class: 'badge', text: 'Yours' }), h('span', { class: 'grow', text: 'Track as much or as little as you like. Change anything, any time.' })))),
    h('div', { class: 'stack' },
      h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: () => go(ctx, 1) }, migrated ? 'Finish setup' : 'Get started'),
      signInRow(ctx),
      h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: () => fileInput.click() }, 'Restore from a backup file'),
      fileInput,
      h('button', { class: 'btn btn-ghost btn-block', type: 'button', onClick: () => skipAll(ctx) }, 'Skip setup')),
    h('p', { class: 'small muted center', text: 'Portion Daily gives general wellness guidance. It is not medical care.' }),
  ];
}

function stepGoal(ctx) {
  const d = ui.draft;
  return [
    h('h1', { class: 'big-title', text: 'What would you like to do?' }),
    choiceList(GOALS, d.goal, (id) => { d.goal = id; d.pace = null; ctx.refresh({ force: true }); }),
    d.goal === 'lose' || d.goal === 'gain' ? h('div', { class: 'card stack' },
      h('p', { class: 'field-label', text: d.goal === 'lose' ? 'How fast would you like to lose?' : 'How fast would you like to gain?' }),
      segmented({ label: 'Pace', options: PACES, value: d.pace || 'steady', onChange: (v) => { d.pace = v; } }),
      h('p', { class: 'field-hint', text: 'Steady suits most people. The exact pace comes from your size, training and health answers, and you can change it any time.' })) : null,
  ];
}

function stepYou(ctx) {
  const d = ui.draft;
  const rerender = () => ctx.refresh({ force: true });
  const heightField = d.heightUnit === 'cm'
    ? field({ label: 'Height (cm)' }, numberInput(d.heightCmText, (v) => { d.heightCmText = v; }, { placeholder: '170', inputmode: 'numeric' }))
    : h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'Height' }),
        h('div', { class: 'input-row' },
          numberInput(d.heightFt, (v) => { d.heightFt = v; }, { placeholder: '5', inputmode: 'numeric', ariaLabel: 'Height, feet' }), h('span', { class: 'input-unit', text: 'ft' }),
          numberInput(d.heightIn, (v) => { d.heightIn = v; }, { placeholder: '8', inputmode: 'numeric', ariaLabel: 'Height, inches' }), h('span', { class: 'input-unit', text: 'in' })));
  const wantsGoalWeight = d.goal === 'lose' || d.goal === 'gain';
  return [
    h('h1', { class: 'big-title', text: 'About you' }),
    h('p', { class: 'lead', text: 'Used to estimate your energy needs. It stays on this device.' }),
    h('div', { class: 'card stack' },
      field({ label: 'What should your coach call you? (optional)' }, h('input', { class: 'input', type: 'text', maxlength: '40', value: d.name, autocomplete: 'given-name', onInput: (e) => { d.name = e.target.value; } })),
      segmented({ label: 'Units', options: [{ label: 'lb, ft', value: 'lb' }, { label: 'kg, cm', value: 'kg' }], value: d.weightUnit,
        onChange: (v) => {
          const kg = weightIn(d.weight, d.weightUnit);
          const goalKg = weightIn(d.goalWeight, d.weightUnit);
          const cm = heightCmOf(d);
          d.weightUnit = v; d.heightUnit = v === 'kg' ? 'cm' : 'in';
          if (kg > 0) d.weight = String(round(weightOut(kg, v), 1));
          if (d.goalWeight !== '' && goalKg > 0) d.goalWeight = String(round(weightOut(goalKg, v), 1));
          if (cm) { d.heightCm = cm; d.heightCmText = String(Math.round(cm)); const total = Math.round(cm / 2.54); d.heightFt = String(Math.floor(total / 12)); d.heightIn = String(total % 12); }
          rerender();
        } }),
      field({ label: `Weight today (${d.weightUnit})` }, numberInput(d.weight, (v) => { d.weight = v; }, { placeholder: d.weightUnit === 'lb' ? '180' : '82' })),
      heightField,
      field({ label: 'Date of birth', hint: 'Needed before the app sets any targets: the rules differ by age.' }, h('input', { class: 'input', type: 'date', value: d.birthDate, max: ctx.today(), disabled: !!ctx.state.profile.screen.minorLocked, onInput: (e) => { d.birthDate = e.target.value; } })),
      h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'Sex (for the energy equation only)' }),
        segmented({ label: 'Sex', options: [{ label: 'Female', value: 'female' }, { label: 'Male', value: 'male' }, { label: 'Skip', value: null }], value: d.sex, onChange: (v) => { d.sex = v; rerender(); } })),
      wantsGoalWeight ? field({ label: `Goal weight (${d.weightUnit}), optional` }, numberInput(d.goalWeight, (v) => { d.goalWeight = v; }, { placeholder: 'Leave empty if unsure' })) : null,
      field({ label: 'Body fat % (optional)', hint: 'Only if you have a recent scan or a good scale reading. It sharpens the protein and pace rules.' }, numberInput(d.bodyFat, (v) => { d.bodyFat = v; }, { placeholder: 'Leave empty if unsure' })),
      d.sex !== 'male' ? switchRow({ label: 'I track a menstrual cycle', hint: 'Weigh-ins are then compared four weeks apart, so cycle water weight is not mistaken for a stall.', checked: d.cycle, onChange: (v) => { d.cycle = v; } }) : null,
      h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'Show energy in' }),
        segmented({ label: 'Energy unit', small: true, options: [{ label: 'Calories (kcal)', value: 'kcal' }, { label: 'Kilojoules (kJ)', value: 'kJ' }], value: d.energyUnit, onChange: (v) => { d.energyUnit = v; } }))),
    h('div', { class: 'card stack' },
      h('p', { class: 'field-label', text: 'A typical day' }),
      choiceList(ACTIVITY_LEVELS.map((a) => ({ id: a.id, title: a.label, sub: a.hint })), d.activity, (id) => { d.activity = id; rerender(); }),
      switchRow({ label: 'I do strength training', hint: 'Weights, machines, bands or bodyweight, most weeks', checked: d.lifts, onChange: (v) => { d.lifts = v; rerender(); } }),
      d.lifts ? h('div', { class: 'grid-2' },
        field({ label: 'Sessions a week' }, numberInput(String(d.liftDays), (v) => { d.liftDays = Math.min(14, Math.max(1, Math.round(Number(v)) || 1)); }, { inputmode: 'numeric' })),
        field({ label: 'Years training' }, numberInput(String(d.liftYears), (v) => { d.liftYears = Math.min(60, Math.max(0, Number(v) || 0)); }))) : null),
  ];
}

function stepHealth(ctx) {
  const d = ui.draft;
  const rerender = () => ctx.refresh({ force: true });
  if (d.declined) {
    return [
      h('h1', { class: 'big-title', text: 'Health check skipped' }),
      banner({ tone: 'info', title: 'Numbers stay on, with extra care', text: MESSAGES.declined }),
      h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: () => { d.declined = false; rerender(); } }, 'Answer the questions'),
    ];
  }
  const toggleCondition = (id, on) => { d.conditions = on ? [...new Set([...d.conditions, id])] : d.conditions.filter((c) => c !== id); rerender(); };
  const { s, kg } = preview(ctx);
  const verdict = evaluateSafety(s, ctx.today(), kg);
  const group = (title, groups) => h('div', { class: 'card stack' },
    h('p', { class: 'field-label', text: title }),
    CONDITIONS.filter((c) => groups.includes(c.group)).map((c) => switchRow({ label: c.label, checked: d.conditions.includes(c.id), onChange: (v) => toggleCondition(c.id, v) })));
  const allergens = PRESETS.filter((x) => x.kind === 'allergen');
  const need = verdict.needs.statement;
  const statementLabel = need === 'advised' ? 'A clinician has specifically advised me to lose weight' : 'A clinician has reviewed my plan to lose weight';
  return [
    h('h1', { class: 'big-title', text: 'A quick health check' }),
    h('p', { class: 'lead', text: 'So that any target the app gives you is safe for you. Your answers stay on this device. Portion Daily is not a medical service and does not replace your clinician.' }),
    h('div', { class: 'card stack' },
      switchRow({ label: 'I am pregnant', checked: d.pregnant, onChange: (v) => { d.pregnant = v; rerender(); } }),
      switchRow({ label: 'I am breastfeeding', checked: d.breastfeeding, onChange: (v) => { d.breastfeeding = v; rerender(); } }),
      switchRow({ label: 'I gave birth in the last 8 weeks', checked: d.postnatal8w, onChange: (v) => { d.postnatal8w = v; rerender(); } })),
    group('Do you take any of these medicines?', ['diabetes', 'medicine']),
    group('Your kidneys', ['kidney']),
    group('Do any of these apply to you?', ['condition', 'other']),
    h('div', { class: 'card stack' },
      h('p', { class: 'field-label', text: 'Food allergies' }),
      h('p', { class: 'muted small', text: 'Foods containing these are hidden from search and plans. A filter helps, but always read the label.' }),
      h('div', { class: 'chips' }, allergens.map((a) => h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(d.allergens.includes(a.id)),
        onClick: () => { d.allergens = d.allergens.includes(a.id) ? d.allergens.filter((x) => x !== a.id) : [...d.allergens, a.id]; rerender(); } }, a.label)))),
    h('div', { class: 'card stack' },
      yesNo('Have you ever been diagnosed with, or treated for, an eating disorder?', d.edHistory, (v) => { d.edHistory = v; rerender(); }),
      SCOFF_ITEMS.map((q, i) => yesNo(q, d.scoff[i], (v) => { d.scoff[i] = v; rerender(); }))),
    need || d.statement
      ? h('div', { class: 'card stack' }, switchRow({ label: statementLabel, hint: 'Turn this on only if it is true. The app then keeps to the gentlest pace, and asks you to confirm again after 180 days.', checked: !!d.statement, onChange: (v) => { d.statement = v ? (need || d.statement || 'reviewed') : null; rerender(); } }))
      : null,
    verdict.reasons.filter((r) => r.code !== 'unscreened' && r.code !== 'statementOk').map((r) => banner({ tone: verdict.level === 'blocked' ? 'warn' : 'info', text: r.message })),
    verdict.mode === 'edSafe' ? banner({ tone: 'info', title: 'Where to find support', text: HELP_RESOURCES.join(' ') }) : null,
    h('button', { class: 'btn btn-ghost btn-block', type: 'button', onClick: () => { d.declined = true; rerender(); } }, 'I would rather not answer'),
  ];
}

function stepFood(ctx) {
  const d = ui.draft;
  const rerender = () => ctx.refresh({ force: true });
  const toggle = (id) => { d.eating = d.eating.includes(id) ? d.eating.filter((x) => x !== id) : [...d.eating, id]; rerender(); };
  const add = h('button', { class: 'btn btn-secondary', type: 'button', disabled: true }, icon('plus', 18), 'Add');
  const box = pickBox({ label: 'A food or group you avoid', placeholder: 'Start typing: mushrooms, pork, fried foods', suggest: (t) => suggestRuleWords(t, RULE_WORDS), onChange: (v) => { add.disabled = !v; } });
  add.addEventListener('click', () => { const v = box.value(); if (v && !d.avoid.includes(v)) d.avoid = [...d.avoid, v]; rerender(); });
  return [
    h('h1', { class: 'big-title', text: 'Anything you do not eat?' }),
    h('p', { class: 'lead', text: 'Foods that do not fit are hidden from search and coach picks, and you are warned before logging them. Skip this if you eat everything.' }),
    EATING_KINDS.map(([kind, title]) => h('div', { class: 'card stack' },
      h('p', { class: 'field-label', text: title }),
      h('div', { class: 'chips' }, PRESETS.filter((x) => x.kind === kind).map((x) => h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(d.eating.includes(x.id)), onClick: () => toggle(x.id) }, x.label))))),
    h('div', { class: 'card stack' },
      h('p', { class: 'field-label', text: 'Other foods you avoid' }),
      d.avoid.length ? h('ul', { class: 'rule-list' }, d.avoid.map((term) => h('li', null,
        h('span', { class: isRuleWord(term, RULE_WORDS) ? '' : 'rule-odd', text: term }),
        h('button', { class: 'chip-x', type: 'button', 'aria-label': `Remove ${term}`, onClick: () => { d.avoid = d.avoid.filter((x) => x !== term); rerender(); } }, icon('close', 16))))) : null,
      h('div', { class: 'input-row' }, h('div', { class: 'grow' }, box.el), add),
      h('p', { class: 'field-hint', text: 'Pick from the list as you type. Rules for one meal or certain days are in More → Food rules.' })),
    banner({ tone: 'info', text: 'A help, not a guarantee: always read the label if you have an allergy.' }),
  ];
}

function stepTracking(ctx) {
  const d = ui.draft;
  const rerender = () => ctx.refresh({ force: true });
  const numbers = ['calories', 'macros', 'micros'].includes(d.tracking) && d.goal !== 'habits';
  const { s } = preview(ctx);
  const allow = evaluateSafety(s, ctx.today(), null).allow || {};
  const styles = DIET_STYLES.filter((x) => x.id !== 'custom' && (allow.lowCarb !== false || !['lowCarb', 'keto'].includes(x.id)) && (allow.highProtein !== false || x.id !== 'highProtein'));
  return [
    h('h1', { class: 'big-title', text: 'How would you like to track?' }),
    h('p', { class: 'lead', text: 'Every option works. You can move up or down whenever you like.' }),
    choiceList(TRACKING.map((t) => ({ id: t.mode, icon: t.icon, title: t.title, sub: t.sub })), d.tracking, (id) => { d.tracking = id; ctx.refresh({ force: true }); }),
    d.goal === 'lose' && d.tracking === 'habits'
      ? banner({ tone: 'info', text: 'Habits alone are good at stopping weight gain, but they rarely produce weight loss. After two weeks the app will suggest adding hand portions and regular weigh-ins.' })
      : null,
    h('div', { class: 'card stack' },
      h('p', { class: 'field-label', text: 'How often will you weigh in?' }),
      segmented({ label: 'How often you weigh in', options: [{ label: 'Most days', value: 'daily' }, { label: 'Weekly', value: 'weekly' }, { label: 'Not at all', value: 'off' }], value: d.weighing, onChange: (v) => { d.weighing = v; rerender(); } }),
      h('p', { class: 'field-hint', text: 'Daily weigh-ins give the clearest trend; the app averages out the daily ups and downs.' }),
      d.weighing !== 'off' ? h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'What to show after a weigh-in' }),
        segmented({ label: 'Weight display', small: true, options: [{ label: 'Trend and readings', value: 'full' }, { label: 'Trend only', value: 'trendOnly' }], value: d.weightDisplay || 'full', onChange: (v) => { d.weightDisplay = v; } })) : null,
      allow.bodyCheckins !== false ? h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'Other check-ins (optional)' }),
        h('div', { class: 'chips' }, BODY_CHECKINS.filter(([key]) => key !== 'photo' || allow.bodyPhoto !== false).map(([key, label]) => h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(!!d.body[key]), onClick: () => { d.body = { ...d.body, [key]: !d.body[key] }; rerender(); } }, label))),
        h('p', { class: 'field-hint', text: d.weighing === 'off'
          ? 'None is needed. Without a scale the plan keeps to its starting estimate; a waist or a photo check-in gives you something to watch instead.'
          : 'None is needed. They are a record for you and set none of your targets.' })) : null),
    numbers && allow.manualTargets !== false ? h('div', { class: 'card stack' },
      switchRow({ label: 'Hide the numbers', hint: 'Log meals by name and size, with no calories or grams on screen. The plan still runs in the background. You can change this any time in More → How you track.', checked: !!d.hideNumbers, onChange: (v) => { d.hideNumbers = v; } })) : null,
    numbers ? h('div', { class: 'card stack' },
      field({ label: 'Eating pattern', hint: 'A preference, not a prescription: at the same calories and protein, every pattern loses fat equally well.' },
        h('select', { class: 'select', 'aria-label': 'Eating pattern', onChange: (e) => { d.dietStyle = e.target.value; } },
          styles.map((x) => h('option', { value: x.id, selected: d.dietStyle === x.id }, `${x.label}: ${x.hint}`))))) : null,
    d.tracking !== 'habits' ? h('div', { class: 'card stack' },
      h('p', { class: 'field-label', text: 'Anything else to track? (optional)' }),
      h('div', { class: 'chips' }, TRACKERS.map(([key, label]) => h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(!!d.trackers[key]), onClick: () => { d.trackers = { ...d.trackers, [key]: !d.trackers[key] }; rerender(); } }, label))),
      d.trackers.steps && numbers && !d.hideNumbers ? h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'Enter activity as' }),
        segmented({ label: 'Enter activity as', small: true, options: ACTIVITY_INPUTS, value: d.activityInput, onChange: (v) => { d.activityInput = v; } }),
        h('p', { class: 'field-hint', text: 'Calories means the active number from your watch. It is a record only and is never added to your food.' })) : null) : null,
    h('div', { class: 'card stack' }, foodLanguageField(d.foodLanguage, (v) => { d.foodLanguage = v; })),
  ];
}

function stepMotivation(ctx) {
  const d = ui.draft;
  const toggle = (key) => { d.motives = d.motives.includes(key) ? d.motives.filter((k) => k !== key) : [...d.motives, key]; ctx.refresh({ force: true }); };
  return [
    h('h1', { class: 'big-title', text: 'What keeps you going?' }),
    h('p', { class: 'lead', text: 'Pick any that fit. It only changes which optional features the app suggests first.' }),
    choiceList(MOTIVES.map((m) => ({ id: m.key, icon: MOTIVE_ICONS[m.key], title: m.title, sub: m.sub })), d.motives, toggle, { multi: true }),
    h('div', { class: 'card' },
      field({ label: 'Why does this matter to you? (optional)', hint: 'In your own words. Your coach will remind you of it when things get hard.' },
        h('textarea', { class: 'textarea', maxlength: '300', value: d.why, placeholder: 'To have energy for my kids. To feel strong at 60.', onInput: (e) => { d.why = e.target.value; } }))),
  ];
}

function stepMeals(ctx) {
  const d = ui.draft;
  const names = d.keepMeals ? ctx.state.prefs.meals.names : MEAL_SETS[d.mealCount].map((m) => m[0]);
  return [
    h('h1', { class: 'big-title', text: 'How many times a day do you eat?' }),
    h('p', { class: 'lead', text: 'Any pattern works; meal count makes no difference to results. Names and times can be changed later.' }),
    h('div', { class: 'card stack' },
      segmented({ label: 'Meals a day', options: [2, 3, 4, 5, 6].map((n) => ({ label: String(n), value: n })), value: d.keepMeals ? names.length : d.mealCount,
        onChange: (v) => { d.mealCount = v; d.keepMeals = false; ctx.refresh({ force: true }); } }),
      h('ul', { class: 'chips' }, names.map((n) => h('li', { class: 'chip', text: n })))),
    h('div', { class: 'card stack' },
      h('p', { class: 'list-title', text: 'Want an alarm at each meal time?' }),
      segmented({ label: 'An alarm at each meal time?', options: [{ label: 'No thanks', value: false }, { label: 'Yes', value: true }], value: d.mealAlarms,
        onChange: (v) => { d.mealAlarms = v; ctx.refresh({ force: true }); } }),
      h('p', { class: 'muted small', text: 'You can turn each meal on or off later in More → Meals.' })),
    h('div', { class: 'card stack' },
      field({ label: 'A new day starts at', hint: 'A late snack before this hour still counts for the day before.' },
        h('select', { class: 'select', 'aria-label': 'A new day starts at', onChange: (e) => { d.dayStartHour = Number(e.target.value); } },
          DAY_START_HOURS.map((hr) => h('option', { value: String(hr), selected: d.dayStartHour === hr }, dayStartLabel(hr)))))),
  ];
}

function stepCoach(ctx) {
  const d = ui.draft;
  const rerender = () => ctx.refresh({ force: true });
  const { s, kg } = preview(ctx);
  const safety = evaluateSafety(s, ctx.today(), kg);
  // Same gate as coach/chat.js availability (rule N7): no cloud voice for these modes or before the health check.
  const cloudOk = (safety.allow || {}).cloudAI !== false && (safety.allow || {}).chat !== false && !['minor', 'edSafe', 'paused', 'unscreened'].includes(safety.mode);
  return [
    h('h1', { class: 'big-title', text: 'Your coach and the look' }),
    h('p', { class: 'lead', text: 'The defaults suit most people. Change anything you like.' }),
    h('div', { class: 'card stack' },
      field({ label: 'Coach name' }, h('input', { class: 'input', type: 'text', maxlength: '24', value: d.coachName, autocomplete: 'off', onInput: (e) => { d.coachName = e.target.value; } })),
      h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'Tone' }),
        segmented({ label: 'Tone', options: TONES, value: d.tone, onChange: (v) => { d.tone = v; } }),
        h('p', { class: 'field-hint', text: 'The tone changes how things are said, never what is decided.' })),
      field({ label: 'Weekly review day' }, h('select', { class: 'select', 'aria-label': 'Weekly review day', onChange: (e) => { d.reviewDay = Number(e.target.value); } }, DAYS.map((day, i) => h('option', { value: String(i), selected: d.reviewDay === i }, day)))),
      cloudOk
        ? switchRow({ label: 'Use the cloud voice', hint: 'Makes the coach sound more natural. Your chat message is sent to our server to be reworded, then thrown away. Off keeps the chat on this device.', checked: d.cloudAI, onChange: (v) => { d.cloudAI = v; } })
        : h('p', { class: 'muted small', text: 'The cloud voice stays off with your health check answers. The coach still works on this device.' })),
    h('div', { class: 'card stack' },
      h('p', { class: 'field-label', text: 'Theme' }),
      segmented({ label: 'Theme', options: [{ label: 'Auto', value: 'auto' }, { label: 'Light', value: 'light' }, { label: 'Dark', value: 'dark' }], value: d.theme, onChange: (v) => { d.theme = v; } }),
      h('p', { class: 'field-label', text: 'Accent color' }),
      h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Accent color' }, ACCENTS.map(([id, label]) => h('button', { class: 'chip-btn', type: 'button', role: 'radio', 'aria-checked': String(d.accent === id), 'aria-pressed': String(d.accent === id), onClick: () => { d.accent = id; rerender(); } }, label))),
      switchRow({ label: 'Larger text', hint: 'Makes everything about one size bigger', checked: d.largeText, onChange: (v) => { d.largeText = v; } })),
  ];
}

/**
 * The notes under the starting plan: safety reasons first, then the plan's own
 * notes, each text once. When the plan shows no numbers, its banner already
 * carries the safety reasons, so they are not repeated underneath.
 */
export function planNotes(now, later, safety) {
  const shown = new Set(now && now.mode === 'none' ? now.notes.map((n) => n.text) : []);
  const all = [...safety.reasons.map((r) => r.message), ...later.notes.map((n) => n.text)];
  return [...new Set(all)].filter((t) => !shown.has(t));
}

function stepPlan(ctx) {
  const d = ui.draft;
  const { s, kg } = preview(ctx);
  const today = ctx.today();
  const safety = evaluateSafety(s, today, kg);
  const tdee = kg ? formulaTdee(s.profile, kg, today) : null;
  // The first fourteen days are a baseline at maintenance (rule G10); show what follows too.
  const kindAfter = { lose: 'loss', gain: 'gain', recomp: 'recomp', maintain: 'maintenance', habits: 'habits' }[d.goal];
  const rho = energyDensity(kindAfter === 'gain' ? 'gain' : 'loss', fatMassKg(kg, s.profile.bodyFatPct));
  const now = computeTargets({ state: s, today, kg, tdeeKcal: tdee ? tdee.kcal : null, phaseKind: 'maintenance', safety, rho });
  const later = computeTargets({ state: s, today, kg, tdeeKcal: tdee ? tdee.kcal : null, phaseKind: kindAfter, safety, rho });
  const unit = s.profile.units.energy;
  const numbers = (t) => h('div', { class: 'stat-row' },
    h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: t.kcal ? formatEnergy(t.kcal, unit).replace(` ${unit}`, '') : '—' }), h('span', { class: 'stat-label', text: unit })),
    h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: t.proteinG ? `${t.proteinG} g` : '—' }), h('span', { class: 'stat-label', text: 'protein' })),
    h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: t.fiberG ? `${t.fiberG} g` : '—' }), h('span', { class: 'stat-label', text: 'fiber' })));
  const out = [h('h1', { class: 'big-title', text: 'Your starting plan' })];
  if (now.mode === 'none') {
    out.push(banner({ tone: 'info', title: now.missing.length ? 'A few details are missing' : 'No numeric targets', text: now.notes.map((n) => n.text).join(' ') }));
  } else {
    out.push(h('div', { class: 'card stack' },
      h('h2', { class: 'card-title', text: 'Weeks 1–2: find your baseline' }),
      numbers(now.targets),
      h('p', { class: 'muted small', text: `Eat at your estimated maintenance, about ${tdee ? `${formatEnergy(tdee.low, unit).replace(` ${unit}`, '')}–${formatEnergy(tdee.high, unit)}` : 'an estimate'}, and log as you go. Two weeks of your own data replaces the formula with what your body actually does.` })));
    if (later.effectiveKind !== 'maintenance' && later.mode === 'auto') {
      const label = { loss: 'fat loss', miniCut: 'fat loss', gain: 'muscle gain', recomp: 'recomposition' }[later.effectiveKind] || later.effectiveKind;
      out.push(h('div', { class: 'card stack' },
        h('h2', { class: 'card-title', text: `From week 3: ${label}` }),
        numbers(later.targets),
        later.rate ? h('p', { class: 'muted small', text: `Pace: about ${later.rate.pct}% of your body weight a week. You can change it within ${later.rate.min}–${later.rate.max}%.` }) : null));
    }
  }
  if (safety.mode === 'edSafe') out.push(banner({ tone: 'info', title: 'Where to find support', text: HELP_RESOURCES.join(' ') }));
  for (const text of planNotes(now, later, safety).slice(0, 4)) out.push(banner({ tone: safety.level === 'blocked' ? 'warn' : 'info', text }));
  out.push(planChoices(ctx, s, safety, now));
  out.push(h('p', { class: 'small muted', text: 'These numbers are a starting estimate and will adapt to your results. General wellness guidance, not medical care.' }));
  return out;
}

/** Who sets the numbers, and the drink goal: the last setup answers (More → Targets edits them). */
function planChoices(ctx, s, safety, now) {
  const d = ui.draft;
  const rerender = () => ctx.refresh({ force: true });
  const allow = safety.allow || {};
  const numbers = d.goal !== 'habits' && ['calories', 'macros', 'micros'].includes(d.tracking) && allow.manualTargets !== false;
  const vu = s.profile.units.volume;
  const waterNow = now && now.targets && now.targets.waterMl ? Math.round(volumeOut(now.targets.waterMl, vu)) : null;
  const badKcal = d.targetMode === 'manual' && d.manualKcal !== '' && !manualTargetsFrom(d.manualKcal, d.manualProtein, d.energyUnit);
  return h('div', { class: 'card stack' },
    numbers ? h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'Who sets your targets?' }),
      segmented({ label: 'Target mode', options: [{ label: 'Portion Daily', value: 'auto' }, { label: 'My own numbers', value: 'manual' }], value: d.targetMode, onChange: (v) => { d.targetMode = v; rerender(); } })) : null,
    numbers && d.targetMode === 'manual' ? h('div', { class: 'grid-2' },
      field({ label: `Calories (${d.energyUnit})` }, numberInput(d.manualKcal, (v) => { d.manualKcal = v; }, { inputmode: 'numeric', placeholder: d.energyUnit === 'kJ' ? '8400' : '2000' })),
      field({ label: 'Protein (g), optional' }, numberInput(d.manualProtein, (v) => { d.manualProtein = v; }, { inputmode: 'numeric', placeholder: '120' }))) : null,
    numbers && d.targetMode === 'manual' ? h('p', { class: 'field-hint', text: badKcal ? 'That calorie number does not look right, so Portion Daily will set your targets until you change it in More → Targets.' : 'Fat starts at 30% of calories and carbs fill the rest; adjust them in More → Targets. The app still watches your trend.' }) : null,
    numbers && allow.deficit !== false && allow.flexWeek !== false ? h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'Shape of your week' }),
      segmented({ label: 'Shape of your week', options: [{ label: 'Even days', value: 'even' }, { label: 'Higher weekend', value: 'weekend' }].concat(d.weekShape === 'keep' ? [{ label: 'As I set it', value: 'keep' }] : []), value: d.weekShape, onChange: (v) => { d.weekShape = v; rerender(); } }),
      h('p', { class: 'field-hint', text: d.weekShape === 'weekend' ? 'Saturday and Sunday get a little more and the other days a little less. The week\'s total, and the result, are the same. Other days and amounts are in More → Goal and pace.' : 'The same target every day. An uneven week is a matter of taste, not a faster way; you can choose one in More → Goal and pace.' })) : null,
    d.trackers.water && allow.waterGoal !== false ? field({ label: `Daily drink goal (${vu === 'floz' ? 'fl oz' : 'ml'}), optional`, hint: 'Leave empty to use the suggested amount. Thirst is a good guide.' },
      numberInput(d.water, (v) => { d.water = v; }, { inputmode: 'numeric', placeholder: waterNow ? String(waterNow) : '' })) : null);
}

// ---------------- flow ----------------

function validateStep(ctx) {
  const d = ui.draft;
  const name = STEPS[ui.step];
  if (name === 'you') {
    const kg = weightIn(d.weight, d.weightUnit);
    if (d.weight !== '' && !(kg > 20 && kg < 400)) return 'That weight does not look right. Check the number and the unit.';
    const cm = heightCmOf(d);
    if (cm !== null && cm !== 0 && !(cm > 90 && cm < 250)) return 'That height does not look right.';
    if (d.birthDate !== '') {
      const age = isDayKey(d.birthDate) ? ageOf({ birthDate: d.birthDate }, ctx.today()) : null;
      if (age === null || age < 0 || age > 110) return 'Check your date of birth.';
    }
    if (d.goalWeight !== '' && cm) {
      const goalKg = weightIn(d.goalWeight, d.weightUnit);
      const min = minGoalKg(cm);
      if (d.goal === 'lose' && min !== null && goalKg < min) return `The lowest goal the app accepts for your height is ${round(weightOut(min, d.weightUnit), 1)} ${d.weightUnit}.`;
    }
  }
  if (name === 'health' && !d.declined) {
    if (d.edHistory === null || d.scoff.some((x) => x === null)) return 'Please answer each yes/no question, or choose "I would rather not answer".';
  }
  return '';
}

/** Rule S2/D3: an under-18 date of birth ends setup at once, and the entry is locked. */
function lockMinor(ctx) {
  const d = ui.draft;
  ctx.update((s) => {
    s.profile.birthDate = d.birthDate;
    s.profile.birthYear = Number(d.birthDate.slice(0, 4));
    s.profile.screen.minorLocked = true;
    s.profile.screen.answeredAt = new Date().toISOString();
    s.prefs.trackingMode = 'habits';
    s.prefs.coach.cloudAI = false;
    s.prefs.coach.cloudAIChosen = true;
    s.meta.onboardedAt = new Date().toISOString();
  });
  ui = null;
  ctx.navigate('/today', { replace: true });
}

function go(ctx, delta) {
  if (delta > 0) {
    const problem = validateStep(ctx);
    if (problem) { ui.error = problem; ctx.refresh({ force: true }); return; }
    const d = ui.draft;
    if (STEPS[ui.step] === 'you' && isDayKey(d.birthDate) && ageOf({ birthDate: d.birthDate }, ctx.today()) < 18) { lockMinor(ctx); return; }
  }
  ui.error = '';
  ui.step = Math.min(STEPS.length - 1, Math.max(0, ui.step + delta));
  ctx.refresh({ force: true });
  const main = document.getElementById('main');   // the part of the page that scrolls
  if (main) main.scrollTop = 0;
}

function skipAll(ctx) {
  ctx.update((s) => { s.meta.onboardedAt = new Date().toISOString(); });
  ui = null;
  ctx.navigate('/today', { replace: true });
}

function finish(ctx) {
  const d = ui.draft;
  const { s: p, kg } = preview(ctx);
  const today = ctx.today();
  const tracking = TRACKING.find((t) => t.mode === d.tracking) || TRACKING[2];
  ctx.update((s) => {
    s.profile = p.profile;
    s.goal = { ...p.goal, startDate: s.goal.startDate || today, startWeightKg: kg || s.goal.startWeightKg };
    if (kg) {
      s.weights = s.weights.filter((w) => w.date !== today);
      s.weights.push({ date: today, kg: Math.round(kg * 100) / 100 });
      s.weights.sort((a, b) => (a.date < b.date ? -1 : 1));
    }
    s.prefs.trackingMode = tracking.mode;
    s.prefs.skillLevel = tracking.level;
    // Allergens (health check) and ways of eating (food step) are the preset food rules; unknown ids are kept.
    const others = s.prefs.rules.presets.filter((id) => !PRESETS.some((x) => x.id === id));
    s.prefs.rules.presets = [...new Set([...others, ...d.allergens, ...d.eating])];
    const removed = s.prefs.rules.bannedOther.filter((t) => !d.avoid.includes(t));
    s.prefs.rules.bannedOther = [...d.avoid];
    if (s.prefs.rules.except) for (const t of removed) delete s.prefs.rules.except[t];
    s.prefs.weighing.frequency = d.weighing;
    s.prefs.body = { waist: !!d.body.waist, bodyFat: !!d.body.bodyFat, photo: !!d.body.photo };
    if (d.weightDisplay) s.prefs.weighing.display = d.weightDisplay;
    s.prefs.hideNumbers = !!d.hideNumbers;
    s.prefs.diet.style = p.prefs.diet.style;
    s.prefs.trackers = p.prefs.trackers;
    s.prefs.activityInput = p.prefs.activityInput;
    s.prefs.foodLanguage = p.prefs.foodLanguage;
    Object.assign(s.prefs.ui, { dayStartHour: d.dayStartHour, theme: d.theme, accent: d.accent, largeText: d.largeText });
    const cloudChanged = d.cloudAI !== (s.prefs.coach.cloudAI !== false);
    Object.assign(s.prefs.coach, {
      name: d.coachName.replace(/\s+/g, ' ').trim().slice(0, 24) || 'Coach', tone: d.tone, checkInWeekday: d.reviewDay,
      cloudAI: d.cloudAI, cloudAIChosen: s.prefs.coach.cloudAIChosen || cloudChanged,
    });
    const scores = { social: 0, fiscal: 0, self: 0, data: 0 };
    for (const k of d.motives) scores[k] = 1;
    s.prefs.motivation = { answeredAt: new Date().toISOString(), scores, primary: d.motives[0] || null, secondary: d.motives[1] || null };
    if (!d.keepMeals) {
      const set = MEAL_SETS[d.mealCount];
      s.prefs.meals = { names: set.map((m) => m[0]), times: set.map((m) => m[1]) };
    }
    // Meal alarms: all meals, or none (each can be changed in More → Meals).
    s.prefs.reminders.mealAlarms = d.mealAlarms ? Object.fromEntries(s.prefs.meals.names.map((n) => [n, true])) : {};
    // Who sets the targets, and the drink goal (a version-1 user starts on "My own numbers" when they had them).
    s.plan.mode = p.plan.mode;
    if (p.plan.mode === 'manual') s.plan.manualTargets = p.plan.manualTargets;
    s.plan.custom = { ...s.plan.custom, waterMl: p.plan.custom.waterMl };
    s.plan.cycling = p.plan.cycling;   // the shape of the week
    s.meta.onboardedAt = new Date().toISOString();
  });
  if (d.mealAlarms) askAlarmPermission().then(() => scheduleAlarms(ctx)); // still inside the Start tap, so the browser may ask
  ui = null;
  // Right after the questionnaire: offer the shared BatesAI account (Google or email).
  const st = ctx.account ? ctx.account.status : null;
  if (accountAvailable() && st && !st.signedIn) {
    toast('You are set up. One last, optional step.');
    ctx.navigate('/account?from=setup', { replace: true });
    return;
  }
  ctx.navigate('/today', { replace: true });
  toast('You are set up. Welcome.');
}

function render(ctx) {
  init(ctx);
  const name = STEPS[ui.step];
  const body = { hello: stepHello, goal: stepGoal, you: stepYou, health: stepHealth, food: stepFood, tracking: stepTracking, motivation: stepMotivation, meals: stepMeals, coach: stepCoach, plan: stepPlan }[name](ctx);
  const last = ui.step === STEPS.length - 1;
  return h('div', { class: 'stack-l', dataset: { step: name } },
    ui.step > 0 ? h('div', { class: 'steps', role: 'progressbar', 'aria-label': 'Setup progress', 'aria-valuemin': '1', 'aria-valuemax': String(STEPS.length - 1), 'aria-valuenow': String(ui.step) },
      STEPS.slice(1).map((_, i) => h('span', { class: i < ui.step ? 'is-done' : '' }))) : null,
    body,
    ui.error ? h('p', { class: 'field-error', role: 'alert', text: ui.error }) : null,
    ui.step > 0 ? h('div', { class: 'row' },
      h('button', { class: 'btn btn-secondary', type: 'button', onClick: () => go(ctx, -1) }, 'Back'),
      h('button', { class: 'btn btn-primary grow', type: 'button', onClick: () => (last ? finish(ctx) : go(ctx, 1)) }, last ? 'Start' : 'Continue')) : null,
    ui.step > 0 && !last ? h('button', { class: 'btn btn-ghost btn-block', type: 'button', onClick: () => skipAll(ctx) }, 'Skip setup') : null);
}

export function register(define) {
  define('/welcome', { title: 'Welcome', tab: null, chrome: false, render, leave: () => {} });
}

/** Start setup again from the first question (More → Health check and "Redo setup" use this). */
export function restartSetup(ctx, step = 1) {
  ui = { step, draft: freshDraft(ctx.state), error: '' };
}
