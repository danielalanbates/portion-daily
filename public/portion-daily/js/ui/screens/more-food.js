// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — More → Food and tracking: meals, food rules, how you track,
// habits, and the foods and meals you have saved.

import { openRecipeSheet } from '../recipe-sheet.js';
import { foodLanguageField } from '../food-language.js';
import { h, card, banner, field, switchRow, chips, toast, listRow, icon, confirmSheet, promptSheet, openSheet, emptyState, segmented, pickBox } from '../dom.js';
import { PRESETS, RULE_GROUPS, suggestRuleWords, isRuleWord, describeRule, DAY_LETTERS } from '../../engine/rules.js';
import { RULE_WORDS } from '../../data/rule-words.js';
import { HABITS, habitById, availableHabits, startHabit, ifThen, progress as habitProgress, MAX_ACTIVE } from '../../engine/habits.js';
import { isLoggedDay } from '../../engine/insights.js';
import { openCreateFood, foodLine, openFoodSheet, numbersOn } from '../food-sheet.js';
import { setLevel } from '../../engine/ladder.js';
import { homeOrder } from '../plan.js';
import { alarmsIcs } from '../../engine/alarms.js';
import { alarmSupport, askAlarmPermission, scheduleAlarms } from '../alarms.js';
import { download } from '../../core/store.js';
import { microsAvailable } from '../../data/micros.js';
import { TRACKERS, BODY_CHECKINS, ACTIVITY_INPUTS, DAY_START_HOURS, dayStartLabel } from '../options.js';

const TRACKING = [
  { mode: 'habits', level: 0, icon: 'leaf', title: 'Habits only', sub: 'One or two small habits. No food logging.' },
  { mode: 'portions', level: 1, icon: 'hand', title: 'Hand portions', sub: 'Count palms, fists and thumbs. No numbers.' },
  { mode: 'calories', level: 2, icon: 'flame', title: 'Calories and protein', sub: 'Log what you eat; watch two numbers.' },
  { mode: 'macros', level: 3, icon: 'progress', title: 'Full macros', sub: 'Calories, protein, carbs and fat.' },
  // Shown only once the app ships vitamin data (data/micros-meta.js).
  ...(microsAvailable() ? [{ mode: 'micros', level: 4, icon: 'pill', title: 'Micronutrients', sub: 'Everything in full macros, plus vitamins and minerals against your daily reference.' }] : []),
];


const CARD_NAMES = { coach: 'Coach note', targets: 'Targets', plan: 'Meal plan', habits: 'Habits', meals: 'Meals', water: 'Water', balance: 'Weekly balance', steps: 'Activity', micros: 'Vitamins and minerals', note: 'Note' };

function meals(ctx) {
  const m = ctx.state.prefs.meals;
  const setMeals = (fn) => ctx.update((s) => { fn(s.prefs.meals); });
  const rename = (i, name) => {
    const next = name.trim().slice(0, 24);
    if (!next) { toast('A meal needs a name.'); return false; }
    if (m.names.some((n, j) => j !== i && n.toLowerCase() === next.toLowerCase())) { toast('Two meals cannot share a name.'); return false; }
    const old = m.names[i];
    ctx.update((s) => {
      s.prefs.meals.names[i] = next;
      // keep the log and the rules attached to the meal under its new name
      for (const day of Object.values(s.days)) { for (const e of day.entries) if (e.meal === old) e.meal = next; if (day.plan && day.plan.meals && day.plan.meals[old]) { day.plan.meals[next] = day.plan.meals[old]; delete day.plan.meals[old]; } }
      for (const r of s.prefs.mealRules) if (r.meal === old) r.meal = next;
      if (s.prefs.reminders.mealAlarms[old]) { delete s.prefs.reminders.mealAlarms[old]; s.prefs.reminders.mealAlarms[next] = true; }
    });
    return true;
  };
  return h('div', { class: 'stack' },
    card({ title: 'Your meals' },
      h('p', { class: 'muted small', text: 'Two to eight eating occasions, in any pattern. Meal count and timing make no difference to results; choose what suits your day.' }),
      h('div', { class: 'stack' }, m.names.map((name, i) => {
        const nameInput = h('input', { class: 'input', type: 'text', value: name, 'aria-label': `Name of meal ${i + 1}`, maxlength: '24' });
        nameInput.addEventListener('change', () => { if (!rename(i, nameInput.value)) nameInput.value = name; });
        const timeInput = h('input', { class: 'input', type: 'time', value: m.times[i] || '12:00', 'aria-label': `Usual time of ${name}` });
        timeInput.addEventListener('change', () => setMeals((x) => { x.times[i] = /^\d{2}:\d{2}$/.test(timeInput.value) ? timeInput.value : '12:00'; }));
        return h('div', { class: 'meal-edit row' },
          h('div', { class: 'grow' }, nameInput),
          h('div', { class: 'meal-time' }, timeInput),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Move ${name} up`, disabled: i === 0, onClick: () => setMeals((x) => { [x.names[i - 1], x.names[i]] = [x.names[i], x.names[i - 1]]; [x.times[i - 1], x.times[i]] = [x.times[i], x.times[i - 1]]; }) }, icon('up', 18)),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Remove ${name}`, disabled: m.names.length <= 2, onClick: async () => {
            if (!(await confirmSheet({ title: `Remove ${name}?`, message: 'Food already logged under this meal stays in your diary.', confirmLabel: 'Remove' }))) return;
            ctx.update((s) => { s.prefs.meals.names.splice(i, 1); s.prefs.meals.times.splice(i, 1); delete s.prefs.reminders.mealAlarms[name]; });
          } }, icon('trash', 18)));
      })),
      m.names.length < 8 ? h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: async () => {
        const name = await promptSheet({ title: 'Add a meal', label: 'Name', placeholder: 'Evening snack', maxlength: 24, confirmLabel: 'Add', validate: (v) => (!v ? 'Give the meal a name.' : m.names.some((n) => n.toLowerCase() === v.toLowerCase()) ? 'You already have a meal with that name.' : null) });
        if (name) setMeals((x) => { x.names.push(name); x.times.push('20:00'); });
      } }, icon('plus', 18), 'Add a meal') : null),
    alarmCard(ctx),
    card({ title: 'When a new day starts' },
      field({ label: 'A new day starts at', hint: 'A late snack before this hour still counts for the day before.' },
        h('select', { class: 'select', 'aria-label': 'A new day starts at', onChange: (e) => ctx.update((s) => { s.prefs.ui.dayStartHour = Number(e.target.value); }) },
          DAY_START_HOURS.map((hr) => h('option', { value: String(hr), selected: ctx.state.prefs.ui.dayStartHour === hr }, dayStartLabel(hr)))))));
}

/** "1:30 PM" from "13:30". */
function clock(time) {
  const [hh, mm] = String(time || '12:00').split(':').map(Number);
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`;
}

const ALARM_NOTE = {
  on: 'Alarms ring on this device while Portion Daily is open, even in the background. A meal you have already logged stays quiet.',
  ask: 'Your browser will ask once whether Portion Daily may show notifications.',
  denied: 'Notifications are blocked for this site in your browser settings, so alarms show only inside the app. Allow notifications for batesai.org to get them.',
  'ios-install': 'On iPhone and iPad, alarms need Portion Daily on your Home Screen: tap Share, then Add to Home Screen, and open it from there.',
  unsupported: 'This browser cannot show notifications, so alarms show only inside the app while it is open.',
};

/** Meal alarms: one switch per meal, all off by default (Daniel, Dec 13 2026). */
function alarmCard(ctx) {
  const state = ctx.state;
  const m = state.prefs.meals;
  const on = state.prefs.reminders.mealAlarms || {};
  const support = alarmSupport();
  const anyOn = m.names.some((n) => on[n]);
  const set = (name, value) => {
    // Save first: the browser's permission question can stay open for a long time.
    ctx.update((s) => { if (value) s.prefs.reminders.mealAlarms[name] = true; else delete s.prefs.reminders.mealAlarms[name]; });
    scheduleAlarms(ctx);
    if (value && alarmSupport() === 'ask') askAlarmPermission().then(() => ctx.refresh({ force: true }));
  };
  return card({ title: 'Meal alarms' },
    h('p', { class: 'muted small', text: 'Get a reminder at the time of each meal. Off unless you turn it on.' }),
    m.names.map((name, i) => switchRow({ label: name, hint: clock(m.times[i]), checked: on[name] === true, onChange: (v) => set(name, v) })),
    h('p', { class: 'muted small', text: ALARM_NOTE[support] || '' }),
    anyOn ? h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: () => {
      const ics = alarmsIcs(m, on, new Date());
      if (!ics) return;
      download('portion-daily-meal-alarms.ics', ics, 'text/calendar');
      toast('Calendar file saved. Open it to add the alarms to your phone or computer calendar.');
    } }, icon('calendar', 18), 'Also add to my calendar') : null,
    anyOn ? h('p', { class: 'muted small', text: 'The calendar version rings even when Portion Daily is closed. Change meal times here, then add it again; delete the old events in your calendar to stop them.' }) : null);
}

function rules(ctx) {
  const state = ctx.state;
  const r = state.prefs.rules;
  const kinds = [['allergen', 'Allergies and intolerances'], ['diet', 'Ways of eating'], ['faith', 'Faith'], ['medical', 'Other']];
  const toggle = (id, on) => ctx.update((s) => { const set = new Set(s.prefs.rules.presets); if (on) set.add(id); else set.delete(id); s.prefs.rules.presets = [...set]; });
  return h('div', { class: 'stack' },
    banner({ tone: 'warn', title: 'A help, not a guarantee', text: 'Food rules hide and block foods whose name, ingredients or category contain a word you avoid. They cannot see cross-contamination, or an ingredient list that is missing or wrong. If you have an allergy, always read the label.' }),
    kinds.map(([kind, title]) => card({ title },
      PRESETS.filter((p) => p.kind === kind).map((p) => switchRow({ label: p.label, checked: r.presets.includes(p.id), onChange: (v) => toggle(p.id, v) })))),
    ownRulesCard(ctx));
}

/** Every rule the person added, as plain rows: { text, known, remove(s) }. */
function ownRules(state) {
  const r = state.prefs.rules;
  const rows = [];
  for (const g of RULE_GROUPS) {
    for (const term of r[g.key]) {
      const except = (r.except && r.except[term]) || [];
      rows.push({
        text: describeRule({ term, except }) + (g.key === 'bannedOther' ? '' : ` · ${g.label.toLowerCase()}`),
        known: isRuleWord(term, RULE_WORDS),
        remove: (s) => { s.prefs.rules[g.key] = s.prefs.rules[g.key].filter((x) => x !== term); if (s.prefs.rules.except) delete s.prefs.rules.except[term]; },
      });
    }
  }
  state.prefs.mealRules.forEach((mr, i) => rows.push({
    text: describeRule(mr), known: isRuleWord(mr.term, RULE_WORDS),
    remove: (s) => { s.prefs.mealRules = s.prefs.mealRules.filter((_, j) => j !== i); },
  }));
  return rows;
}

/**
 * "Your own food rules": pick a food or group from a fixed list (typos and
 * sentences cannot be added), optionally one allowed exception, which meal and
 * which days. Plain rules go in prefs.rules[group]; rules with a meal or days go
 * in prefs.mealRules. Daniel, Dec 13 2026: autocomplete, unmatched text not enterable.
 */
function ownRulesCard(ctx) {
  const state = ctx.state;
  const suggest = (t) => suggestRuleWords(t, RULE_WORDS);
  const addBtn = h('button', { class: 'btn btn-primary btn-block', type: 'button', disabled: true }, icon('plus', 18), 'Add rule');
  const food = pickBox({ label: 'Food or group to avoid', placeholder: 'Start typing: egg, dairy, fried foods', suggest, onChange: (v) => { addBtn.disabled = !v; } });
  const except = pickBox({ label: 'Except (optional)', placeholder: 'For example: greek yogurt', suggest: (t) => suggestRuleWords(t, RULE_WORDS).filter((x) => !x.group) });
  const meal = h('select', { class: 'select', 'aria-label': 'Which meals' }, h('option', { value: '' }, 'Every meal'), state.prefs.meals.names.map((n) => h('option', { value: n }, n)));
  const days = new Set([0, 1, 2, 3, 4, 5, 6]);
  const dayRow = h('div', { class: 'day-toggles', role: 'group', 'aria-label': 'Which days' },
    [1, 2, 3, 4, 5, 6, 0].map((i) => {
      const b = h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': 'true', text: DAY_LETTERS[i] });
      b.addEventListener('click', () => { if (days.has(i)) { if (days.size > 1) days.delete(i); } else days.add(i); b.setAttribute('aria-pressed', String(days.has(i))); });
      return b;
    }));
  const why = h('select', { class: 'select', 'aria-label': 'Why' }, RULE_GROUPS.map((g) => h('option', { value: g.key, selected: g.key === 'bannedOther' }, g.label)));
  addBtn.addEventListener('click', () => {
    const term = food.value();
    if (!term) return;
    const exc = except.value() && except.value() !== term ? [except.value()] : [];
    const everyMeal = !meal.value;
    const everyDay = days.size === 7;
    ctx.update((s) => {
      if (everyMeal && everyDay) {
        const list = s.prefs.rules[why.value];
        if (!list.includes(term)) list.push(term);
        s.prefs.rules.except = s.prefs.rules.except || {};
        if (exc.length) s.prefs.rules.except[term] = exc; else delete s.prefs.rules.except[term];
      } else {
        s.prefs.mealRules.push({ meal: meal.value || null, term, days: everyDay ? null : [...days].sort(), except: exc });
      }
    });
    toast(`Added: ${describeRule({ term, except: exc, meal: meal.value || null, days: everyDay ? null : [...days] })}.`);
  });
  const rows = ownRules(state);
  return card({ title: 'Your own food rules' },
    h('p', { class: 'muted small', text: 'Type a food or a group, then pick it from the list. Foods that match are hidden from search and coach picks, and you are warned before logging them.' }),
    rows.length ? h('ul', { class: 'rule-list' }, rows.map((row) => h('li', null,
      h('span', { class: row.known ? '' : 'rule-odd', text: row.known ? row.text : `${row.text} (not recognized, so it may match nothing)` }),
      h('button', { class: 'chip-x', type: 'button', 'aria-label': `Remove ${row.text}`, onClick: () => ctx.update((s) => row.remove(s)) }, icon('close', 16))))) : null,
    field({ label: 'Food or group to avoid' }, food.el),
    field({ label: 'Except (optional)', hint: 'One food that is still fine, like greek yogurt for a no-dairy rule.' }, except.el),
    field({ label: 'Which meals' }, meal),
    h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'Which days' }), dayRow),
    field({ label: 'Why', hint: 'Only changes the label shown when a food is blocked.' }, why),
    addBtn);
}

function tracking(ctx) {
  const state = ctx.state;
  const d = ctx.derived();
  const order = homeOrder(state.prefs.ui.homeCards);
  const move = (i, dir) => ctx.update((s) => { const next = [...order]; [next[i + dir], next[i]] = [next[i], next[i + dir]]; s.prefs.ui.homeCards = next; });
  return h('div', { class: 'stack' },
    card({ title: 'How you track' },
      h('p', { class: 'muted small', text: 'Every level works. Step down when life is busy, step up when you want more precision.' }),
      h('div', { role: 'radiogroup', 'aria-label': 'Tracking level' }, TRACKING.map((t) => h('button', { class: 'choice', type: 'button', role: 'radio', 'aria-checked': String(state.prefs.trackingMode === t.mode), onClick: () => ctx.update((s) => setLevel(s, ctx.today(), t.mode)) },
        h('span', { class: 'choice-icon' }, icon(t.icon, 20)), h('span', { class: 'grow' }, h('span', { class: 'choice-title', text: t.title }), h('span', { class: 'choice-sub', text: t.sub }))))),
      state.goal.type === 'lose' && state.prefs.trackingMode === 'habits' ? banner({ tone: 'info', text: 'Habits alone are good at stopping weight gain but rarely produce loss. Hand portions with regular weigh-ins are the lightest setup that does.' }) : null,
      ['calories', 'macros', 'micros'].includes(state.prefs.trackingMode) && !['edSafe', 'minor', 'unscreened'].includes(d.safety.mode)
        ? switchRow({ label: 'Hide the numbers', hint: 'Log meals by name and size, with no calories or grams on screen. The plan still runs in the background, and you can turn them back on here any time.', checked: !!state.prefs.hideNumbers, onChange: (v) => { ctx.update((s) => { s.prefs.hideNumbers = v; }); toast(v ? 'Numbers are hidden.' : 'Numbers are back on.'); } })
        : null,
      !state.prefs.hideNumbers && d.safety.allow.manualTargets === false && ['calories', 'macros', 'micros'].includes(state.prefs.trackingMode) ? banner({ tone: 'info', text: d.safety.mode === 'unscreened' ? 'Numbers stay hidden until the app knows your date of birth; you can still log meals.' : 'Numbers stay hidden because of your health check answers; you can still log meals.' }) : null),
    d.safety.allow.weighIn !== false ? card({ title: 'Weighing' },
      h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'How often' }),
        segmented({ label: 'How often you weigh in', options: [{ label: 'Most days', value: 'daily' }, { label: 'Weekly', value: 'weekly' }, { label: 'Not at all', value: 'off' }], value: state.prefs.weighing.frequency || 'daily', onChange: (v) => ctx.update((s) => { s.prefs.weighing.frequency = v; }) }),
        h('p', { class: 'field-hint', text: state.prefs.weighing.frequency === 'off'
          ? 'The diary and habits work without a scale. The app then cannot measure your pace or your energy use, so it keeps to its starting estimate.'
          : state.prefs.weighing.frequency === 'weekly'
            ? 'The app stops prompting you each morning. With fewer than four weigh-ins a week the trend is rougher, and the weekly review will not lower calories on it.'
            : 'Four or more mornings a week gives a trend the plan can act on.' })),
      h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'What you see' }),
        segmented({ label: 'Weight display', options: [{ label: 'Trend and readings', value: 'full' }, { label: 'Trend only', value: 'trendOnly' }], value: state.prefs.weighing.display || (d.safety.caution ? 'trendOnly' : 'full'), onChange: (v) => ctx.update((s) => { s.prefs.weighing.display = v; }) }),
        h('p', { class: 'field-hint', text: 'Trend only hides single readings, which bounce around from water and food. The plan follows the trend either way.' }))) : null,
    d.safety.allow.bodyCheckins !== false ? card({ title: 'Other check-ins' },
      h('p', { class: 'small muted', text: 'All optional. They are a record for you on Progress and set none of your targets; a check-in every few weeks is plenty.' }),
      BODY_CHECKINS.filter(([key]) => key !== 'photo' || d.safety.allow.bodyPhoto !== false).map(([key, label, hint]) => switchRow({ label, hint, checked: !!state.prefs.body[key], onChange: (v) => ctx.update((s) => { s.prefs.body[key] = v; }) }))) : null,
    card({ title: 'Extra things to track' }, TRACKERS.map(([key, label, hint]) => switchRow({ label, hint, checked: !!state.prefs.trackers[key], onChange: (v) => ctx.update((s) => { s.prefs.trackers[key] = v; }) })),
      state.prefs.trackers.steps && numbersOn(ctx) ? field({ label: 'Enter activity as', hint: 'Calories means the active number from your watch. Either way it is a record only and is never added to your food (rule M4).' },
        segmented({ label: 'Enter activity as', small: true, options: ACTIVITY_INPUTS, value: state.prefs.activityInput === 'kcal' ? 'kcal' : 'steps', onChange: (v) => ctx.update((s) => { s.prefs.activityInput = v; }) })) : null),
    card({ title: 'Food search' }, foodLanguageField(state.prefs.foodLanguage || '', (v) => ctx.update((s) => { s.prefs.foodLanguage = v || null; }))),
    card({ title: 'Today screen order' },
      h('div', { class: 'list' }, order.map((key, i) => h('div', { class: 'list-row' },
        h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: CARD_NAMES[key] || key })),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Move ${CARD_NAMES[key] || key} up`, disabled: i === 0, onClick: () => move(i, -1) }, icon('up', 18)),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Move ${CARD_NAMES[key] || key} down`, disabled: i === order.length - 1, onClick: () => move(i, 1) }, icon('down', 18)))))));
}

function editPlanSheet(ctx, habit, onSave) {
  const base = habitById(habit.id);
  const cue = h('input', { class: 'input', type: 'text', value: habit.cue, maxlength: '80' });
  const action = h('input', { class: 'input', type: 'text', value: habit.action, maxlength: '120' });
  const preview = h('p', { class: 'muted' });
  const paint = () => { preview.textContent = ifThen({ cue: cue.value, action: action.value }) || 'Add a cue: a time, a place or something you already do.'; };
  cue.addEventListener('input', paint);
  action.addEventListener('input', paint);
  paint();
  openSheet({
    title: base ? base.title : 'Your habit',
    content: h('div', {},
      base ? h('p', { class: 'muted', text: base.why }) : null,
      field({ label: 'When (the cue)', hint: 'A time, a place, or something you already do every day.' }, cue),
      field({ label: 'I will (the action)' }, action),
      preview),
    actions: [
      { label: 'Cancel', kind: 'secondary', run: (close) => close() },
      { label: 'Save', kind: 'primary', run: (close) => {
        if (!ifThen({ cue: cue.value, action: action.value })) { toast('A habit needs both a cue and an action.'); return; }
        onSave({ cue: cue.value.trim(), action: action.value.trim() });
        close();
      } },
    ],
  });
}

function habits(ctx) {
  const state = ctx.state;
  const d = ctx.derived();
  const today = ctx.today();
  const active = state.habits.active || [];
  const signals = (date) => ({ logged: isLoggedDay(state.days[date]), weighed: state.weights.some((w) => w.date === date) });
  const library = availableHabits(d.safety).filter((x) => !active.some((a) => a.id === x.id));
  const groups = [['food', 'Eating'], ['plan', 'Planning'], ['track', 'Tracking'], ['move', 'Movement'], ['rest', 'Rest']];
  return h('div', { class: 'stack' },
    banner({ tone: 'info', title: 'What habits are for', text: 'Habits are small daily actions that make your goal easier, like a vegetable at lunch. Each one you add shows on your Today screen as a check-off. Tick it when it is done, and the coach keeps count of your days.' }),
    card({ title: 'Your habits' },
      h('p', { class: 'muted small', text: 'One or two at a time, for ten weeks each. A missed day never resets anything: what counts is days done out of days so far.' }),
      active.length ? h('div', { class: 'stack' }, active.map((a) => {
        const base = habitById(a.id);
        const p = habitProgress(a, state.days, today, signals);
        return h('div', { class: 'card card-flat stack' },
          h('p', { class: 'list-title', text: base ? base.title : a.id }),
          h('p', { class: 'muted', text: ifThen(a) || 'No cue yet.' }),
          h('p', { class: 'small muted', text: `${p.daysDone} of ${p.daysElapsed} days so far · ${p.weeksLeft ? `${p.weeksLeft} weeks to go` : 'ten weeks complete'}` }),
          h('div', { class: 'row' },
            h('button', { class: 'btn btn-secondary grow', type: 'button', onClick: () => editPlanSheet(ctx, a, (next) => ctx.update((s) => { const x = s.habits.active.find((y) => y.id === a.id); if (x) Object.assign(x, next); })) }, 'Edit the plan'),
            h('button', { class: 'btn btn-ghost', type: 'button', onClick: async () => {
              if (!(await confirmSheet({ title: 'Stop this habit?', message: 'Your ticks stay in your diary. You can start it again any time.', confirmLabel: 'Stop' }))) return;
              ctx.update((s) => { s.habits.active = s.habits.active.filter((y) => y.id !== a.id); });
            } }, 'Stop')));
      })) : emptyState({ iconName: 'leaf', title: 'No habit running', text: 'Pick one below. Small and specific beats big and vague.' })),
    groups.map(([group, title]) => {
      const list = library.filter((x) => x.group === group);
      if (!list.length) return null;
      // One tap adds the habit to Today with its ready-made plan; "Edit the plan" above changes the wording.
      return card({ title }, h('div', { class: 'list' }, list.map((x) => h('button', { class: 'list-row', type: 'button', disabled: active.length >= MAX_ACTIVE, 'aria-label': `Add to Today: ${x.title}`,
        onClick: () => {
          ctx.update((s) => { if (!s.habits.active.some((y) => y.id === x.id) && s.habits.active.length < MAX_ACTIVE) s.habits.active.push(startHabit(x.id, today)); });
          toast(`Added to Today: ${x.title}.`, { ms: 5000, action: { label: 'Show me', run: () => ctx.navigate('/today') } });
        } },
        h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: x.title }), h('span', { class: 'list-sub', text: x.why })),
        h('span', { class: 'add-pill' }, icon('plus', 16), 'Add to Today')))));
    }),
    active.length >= MAX_ACTIVE ? h('p', { class: 'muted small center', text: 'Two habits are running. Finish or stop one to start another.' }) : null,
    h('p', { class: 'small muted center', text: `${HABITS.length} habits in the library.` }));
}

function myFoods(ctx) {
  const state = ctx.state;
  const fav = new Set(state.foods.favorites);
  const foods = [...state.foods.custom].sort((a, b) => a.name.localeCompare(b.name));
  // Numbers off (health check, tracking level): no label values to type or read. Tapping a food logs it by size.
  const numbers = numbersOn(ctx);
  return h('div', { class: 'stack' },
    card({ title: 'My foods', action: numbers ? { label: 'Create', run: () => openCreateFood(ctx, {}) } : null },
      foods.length ? h('div', { class: 'list' }, foods.map((f) => h('div', { class: 'list-row' },
        h('button', { class: 'list-main list-plain', type: 'button', onClick: () => (numbers ? openCreateFood(ctx, { food: f }) : openFoodSheet(ctx, f, { date: ctx.today() })), 'aria-label': `${numbers ? 'Edit' : 'Log'} ${f.name}` },
          h('span', { class: 'list-title', text: `${fav.has(f.id) ? '★ ' : ''}${f.name}` }), h('span', { class: 'list-sub', text: [f.brand, numbers ? foodLine(state, f) : null].filter(Boolean).join(' · ') })),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Delete ${f.name}`, onClick: async () => {
          if (!(await confirmSheet({ title: `Delete ${f.name}?`, message: 'It stays in the days you already logged it.', confirmLabel: 'Delete', danger: true }))) return;
          ctx.update((s) => { s.foods.custom = s.foods.custom.filter((x) => x.id !== f.id); s.foods.favorites = s.foods.favorites.filter((id) => id !== f.id); });
        } }, icon('trash', 18)))))
        : emptyState({ iconName: 'utensils', title: 'No foods of your own yet', text: 'Foods you create or star are kept here.' })),
    card({ title: 'Recipes', action: numbers ? { label: 'New recipe', run: () => openRecipeSheet(ctx, {}) } : null },
      state.foods.recipes.length ? h('div', { class: 'list' }, [...state.foods.recipes].sort((a, b) => a.name.localeCompare(b.name)).map((r) => h('div', { class: 'list-row' },
        h('button', { class: 'list-main list-plain', type: 'button', onClick: () => (numbers ? openRecipeSheet(ctx, { recipe: r }) : openFoodSheet(ctx, r, { date: ctx.today() })), 'aria-label': `${numbers ? 'Edit' : 'Log'} ${r.name}` },
          h('span', { class: 'list-title', text: `${fav.has(r.id) ? '★ ' : ''}${r.name}` }), h('span', { class: 'list-sub', text: numbers ? [r.portions[0] ? `${r.portions[0].label}, ${Math.round(r.portions[0].grams)} g` : null, foodLine(state, r)].filter(Boolean).join(' · ') : (r.portions[0] ? r.portions[0].label : '') })),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Delete ${r.name}`, onClick: async () => {
          if (!(await confirmSheet({ title: `Delete ${r.name}?`, message: 'It stays in the days you already logged it.', confirmLabel: 'Delete', danger: true }))) return;
          ctx.update((s) => { s.foods.recipes = s.foods.recipes.filter((x) => x.id !== r.id); s.foods.favorites = s.foods.favorites.filter((id) => id !== r.id); });
        } }, icon('trash', 18)))))
        : h('p', { class: 'muted', text: numbers ? 'Put a dish together from its ingredients once, then log a serving with one tap.' : 'Recipes need ingredient amounts, so they are made while numbers are on.' })),
    card({ title: 'Saved meals' },
      state.foods.savedMeals.length ? h('div', { class: 'list' }, state.foods.savedMeals.map((m) => h('div', { class: 'list-row' },
        h('button', { class: 'list-main list-plain', type: 'button', 'aria-label': `Rename ${m.name}`, onClick: async () => {
          const name = await promptSheet({ title: 'Rename this meal', label: 'Name', value: m.name, maxlength: 40, validate: (v) => (v ? null : 'Give it a name.') });
          if (name) ctx.update((s) => { const x = s.foods.savedMeals.find((y) => y.id === m.id); if (x) x.name = name; });
        } }, h('span', { class: 'list-title', text: m.name }), h('span', { class: 'list-sub', text: m.items.map((i) => i.name).join(', ') })),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Delete ${m.name}`, onClick: () => ctx.update((s) => { s.foods.savedMeals = s.foods.savedMeals.filter((y) => y.id !== m.id); }) }, icon('trash', 18)))))
        : h('p', { class: 'muted', text: 'On the Today screen, open a meal\'s menu and choose "Save as a meal".' })));
}

export function foodSections(ctx) {
  const state = ctx.state;
  const ruleCount = state.prefs.rules.presets.length + RULE_GROUPS.reduce((n, g) => n + state.prefs.rules[g.key].length, 0) + state.prefs.mealRules.length;
  return [
    { id: 'tracking', group: 'Food and tracking', title: 'How you track', sub: () => (TRACKING.find((t) => t.mode === state.prefs.trackingMode) || TRACKING[2]).title, icon: 'scale', render: tracking },
    { id: 'meals', group: 'Food and tracking', title: 'Meals', sub: () => state.prefs.meals.names.join(', '), icon: 'clock', render: meals },
    { id: 'rules', group: 'Food and tracking', title: 'Food rules', sub: () => (ruleCount ? `${ruleCount} ${ruleCount === 1 ? 'rule' : 'rules'} on` : 'Allergies, ways of eating, foods to avoid'), icon: 'lock', render: rules },
    { id: 'habits', group: 'Food and tracking', title: 'Habits', sub: () => (state.habits.active.length ? state.habits.active.map((a) => (habitById(a.id) || {}).title || a.id).join(', ') : 'Build one small habit at a time'), icon: 'leaf', render: habits },
    { id: 'foods', group: 'Food and tracking', title: 'My foods and meals', sub: () => `${state.foods.custom.length} foods · ${state.foods.recipes.length} recipes · ${state.foods.savedMeals.length} saved meals`, icon: 'utensils', render: myFoods },
  ];
}
