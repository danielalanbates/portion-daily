// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the Today screen (and any other day: #/today/2026-12-03).
// What it shows depends on how the user chose to track: a habit checklist,
// hand-portion counters, one calorie ring with protein, or the full macro set.
// Nothing else appears until it is asked for.

import { h, card, cardTitle, mealIcon, ring, bar, banner, icon, stepper, openSheet, confirmSheet, field, toast, emptyState, switchRow, segmented } from '../dom.js';
import { addDays, dayKey, isDayKey, diffDays, hhmm , weekdayOf } from '../../core/dates.js';
import { shapedTargets, isHighDay } from '../../engine/week.js';
import { defaultDay, uid } from '../../core/schema.js';
import { sumDay, byMeal, entryTotals, remaining } from '../../engine/nutrition.js';
import { onTarget, proteinMet, isLoggedDay } from '../../engine/insights.js';
import { habitById, ifThen, doneOn, progress as habitProgress, handPortionTargets, HAND_PORTIONS } from '../../engine/habits.js';
import { flOzToMl, round } from '../../engine/units.js';
import * as fmt from '../fmt.js';
import { restartSetup } from './welcome.js';
import { planCard, plannedMeal, currentPlan, warmPlanner, mealPick, suggestAvailable, homeOrder } from '../plan.js';
import { keeperCards } from '../review.js';
import { microsAvailable, microsTable, loadMicros } from '../../data/micros.js';
import { sumMicros, microRows, referenceFor, microAmount } from '../../engine/micros.js';
import { plateIdea } from '../plate-idea.js';
import { ACTIVITY_INPUTS } from '../options.js';
import { activeKcalAverage } from '../../engine/balance.js';
import { nameWithMark, isVerified } from '../verified.js';

const PLAN_AHEAD_DAYS = 7;

function dayFor(ctx, params) {
  const today = ctx.today();
  const date = isDayKey(params.date) ? params.date : today;
  return { date, today, isToday: date === today, future: date > today };
}

/** The day record for writing; created on first use. */
function writableDay(state, date) {
  if (!state.days[date]) state.days[date] = defaultDay();
  return state.days[date];
}

// ---------------- pieces ----------------

function dateNav(ctx, date, today) {
  const go = (d) => ctx.navigate(d === today ? '/today' : `/today/${d}`, { replace: true });
  const next = addDays(date, 1);
  return h('div', { class: 'date-nav' },
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Previous day', onClick: () => go(addDays(date, -1)) }, icon('back')),
    h('button', { class: 'date-nav-label', type: 'button', onClick: () => go(today), 'aria-label': `${fmt.dayLong(date)}. Go to today` }, fmt.dayLabel(date, today)),
    h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Next day', disabled: diffDays(today, next) > PLAN_AHEAD_DAYS, onClick: () => go(next) }, icon('next')));
}

function whySheet(ctx, d) {
  const plan = d.plan;
  const rows = [];
  if (plan.mode === 'auto') {
    const t = plan.targets;
    const tdee = d.tdee;
    rows.push(['Energy you use', tdee.source === 'formula'
      ? `About ${fmt.energy(ctx.state, tdee.kcal)} a day, estimated from your weight, height, age and activity (rules A1–A4). After two weeks of logging and weigh-ins the app replaces this with what your own data shows.`
      : `About ${fmt.energy(ctx.state, tdee.kcal)} a day: ${Math.round(tdee.weight * 100)}% from your own logged intake and weight trend, the rest from the formula (rules A6, A7).`]);
    const kind = { loss: 'a fat-loss phase', miniCut: 'a short fat-loss phase', gain: 'a muscle-gain phase', recomp: 'recomposition', maintenance: 'maintenance', dietBreak: 'a planned break at maintenance', habits: 'habit building at maintenance' }[plan.effectiveKind] || plan.effectiveKind;
    rows.push(['Calories', `${fmt.energy(ctx.state, t.kcal)} for ${kind}${plan.energy.deltaKcal ? ` (${plan.energy.deltaKcal > 0 ? '+' : '−'}${fmt.energyNum(ctx.state, Math.abs(plan.energy.deltaKcal))} from what you use)` : ''}. Rules ${plan.because.kcal.join(', ')}.`]);
    rows.push(['Protein', `${t.proteinG} g: ${plan.protein.perKg} g per kg of ${plan.protein.basis === 'ffm' ? 'fat-free mass' : 'adjusted body weight'}. Treat it as a floor to clear. Rules ${plan.because.proteinG.join(', ')}.`]);
    rows.push(['Fat and carbs', `${t.fatG} g fat and ${t.carbsG} g carbs share the remaining calories. The split is a preference, not a rule: results are the same at equal calories and protein (rule F4).`]);
    rows.push(['Fiber', `${t.fiberG} g: 14 g per 1,000 kcal, and never under 25 g (rule F7).`]);
  } else if (plan.mode === 'manual') {
    rows.push(['Your own targets', 'These are the numbers you entered. Switch to the adaptive plan in More → Targets to let the app set and adjust them.']);
  }
  openSheet({
    title: 'Why these numbers?',
    content: h('div', { class: 'stack' },
      rows.map(([title, text]) => h('div', {}, h('p', { class: 'list-title', text: title }), h('p', { class: 'muted', text }))),
      plan.notes.map((n) => banner({ tone: 'info', text: n.text })),
      h('p', { class: 'small muted', text: 'Every rule and its evidence is listed in More → About → The science.' })),
    actions: [{ label: 'Close', kind: 'primary', run: (close) => close() }],
  });
}

/** One quiet line under the ring when the day is not an ordinary one: a holiday at maintenance, or a higher day the user chose. */
function dayTag(d, date, isToday) {
  if (isToday && d.holiday) return h('p', { class: 'day-tag small' }, h('span', { class: 'badge', text: 'Holiday' }), h('span', { class: 'muted', text: 'At maintenance. Your plan resumes afterwards.' }));
  if (!d.shape) return null;
  const high = isHighDay(d.shape, weekdayOf(date));
  if (!high) return null;
  return h('p', { class: 'day-tag small' }, h('span', { class: 'badge', text: d.shape.kind === 'refeed' ? 'Refeed day' : 'Higher day' }), h('span', { class: 'muted', text: 'Part of the week you chose. The week\'s total is unchanged.' }));
}

function heroCard(ctx, d, date, isToday) {
  const state = ctx.state;
  const mode = state.prefs.trackingMode;
  // Today carries the balance too; any other day shows its own target under the shape of the week (engine/week.js).
  const t = isToday && d.dayTargets ? d.dayTargets : shapedTargets(d.plan.targets, d.shape, weekdayOf(date));
  const day = state.days[date] || defaultDay();
  const { totals, coverage } = sumDay(day);
  const left = remaining(totals, t);
  const trackers = state.prefs.trackers;

  if (mode === 'habits') return null;
  const numbersOff = d.safety.allow.manualTargets === false;          // under 18, ED-safe mode: no figures of any kind
  if (numbersOff) return null;

  if (mode === 'portions') {
    const goal = handPortionTargets(t);
    return card({ title: 'Portions' },
      h('div', { class: 'stack' }, HAND_PORTIONS.map((p) => h('div', { class: 'row spread' },
        h('div', { class: 'grow' }, h('p', { class: 'list-title', text: p.label }), h('p', { class: 'list-sub', text: `${day.portions[p.key]} of about ${fmt.plural(goal[p.key], p.unit, p.plural)}` })),
        stepper({ label: `${p.label} portions`, value: day.portions[p.key], min: 0, max: 30, onChange: (v) => ctx.update((s) => { writableDay(s, date).portions[p.key] = v; }) })))),
      h('p', { class: 'small muted', text: 'Hand portions are rough guides, not calorie counts. Your weight trend steers the plan.' }));
  }

  if (d.plan.mode === 'none' || !Number.isFinite(t.kcal)) {
    return card({ title: 'Today so far' },
      h('div', { class: 'stat-row' },
        h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: String(sumDay(day).count) }), h('span', { class: 'stat-label', text: 'items logged' })),
        h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: fmt.grams(totals.protein) }), h('span', { class: 'stat-label', text: 'protein' }))),
      d.plan.notes.slice(0, 1).map((n) => h('p', { class: 'muted small', text: n.text })));
  }

  const over = totals.kcal > t.kcal * 1.1 && d.safety.allow.deficit !== false && !d.safety.limits.noUpperEnergyLimit;   // S23: no "over target" in a no-deficit state
  const within = onTarget(totals.kcal, t.kcal);
  const tone = over ? 'warn' : within ? 'ok' : 'accent';
  const center = totals.kcal <= t.kcal ? fmt.energyNum(state, left.kcal) : fmt.energyNum(state, totals.kcal - t.kcal);
  const sub = totals.kcal <= t.kcal ? `${fmt.energyUnit(state)} left` : `${fmt.energyUnit(state)} over`;
  const proteinOk = proteinMet(totals.protein, t.proteinG);
  const bars = [bar({ label: 'Protein', tone: 'protein', floor: true, value: totals.protein, max: t.proteinG, valueText: proteinOk ? `${Math.round(totals.protein)} g · floor cleared` : `${Math.round(totals.protein)} of ${t.proteinG} g` })];
  if (mode === 'macros' || mode === 'micros') {
    if (Number.isFinite(t.carbsG)) bars.push(bar({ label: 'Carbs', tone: 'carbs', value: totals.carbs, max: t.carbsG, valueText: `${Math.round(totals.carbs)} of ${t.carbsG} g` }));
    if (Number.isFinite(t.fatG)) bars.push(bar({ label: 'Fat', tone: 'fat', value: totals.fat, max: t.fatG, valueText: `${Math.round(totals.fat)} of ${t.fatG} g` }));
  }
  if (trackers.fiber && Number.isFinite(t.fiberG) && (mode !== 'calories' || totals.fiber > 0)) {
    bars.push(bar({ label: 'Fiber', tone: 'fiber', floor: true, value: totals.fiber, max: t.fiberG, valueText: `${Math.round(totals.fiber)} of ${t.fiberG} g${coverage.fiber < 0.7 && sumDay(day).count ? ' · partly unknown' : ''}` }));
  }
  const extra = [];
  if (trackers.sugar && totals.sugar > 0) extra.push(`Sugar ${fmt.grams(totals.sugar)}`);
  if (trackers.satFat && totals.satFat > 0) extra.push(`Saturated fat ${fmt.grams(totals.satFat)} of ${d.plan.limits.satFatG} g`);
  if (trackers.sodium && totals.sodiumMg > 0) extra.push(`Sodium about ${Math.round(totals.sodiumMg).toLocaleString('en-US')} of ${d.plan.limits.sodiumMg.toLocaleString('en-US')} mg`);
  if (trackers.alcohol && totals.alcohol > 0) extra.push(`Alcohol ${fmt.grams(totals.alcohol)}`);

  return card({ class: 'hero-card' },
    h('div', { class: 'hero' },
      ring({ value: Math.min(totals.kcal, t.kcal), max: t.kcal, center, sub, tone, label: `${fmt.energy(state, totals.kcal)} eaten of ${fmt.energy(state, t.kcal)}` }),
      h('div', { class: 'stat-row' },
        h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: fmt.energyNum(state, totals.kcal) }), h('span', { class: 'stat-label', text: 'eaten' })),
        h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: fmt.energyNum(state, t.kcal) }), h('span', { class: 'stat-label', text: Number.isFinite(t.kcalMin) ? 'maintenance' : 'target' })),
        Number.isFinite(t.kcalMin) ? h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: fmt.energyNum(state, t.kcalMin) }), h('span', { class: 'stat-label', text: 'at least' })) : null)),
    h('div', {}, bars),
    extra.length ? h('p', { class: 'small muted', text: extra.join(' · ') }) : null,
    dayTag(d, date, isToday),
    h('button', { class: 'btn btn-ghost btn-small', type: 'button', onClick: () => whySheet(ctx, d) }, 'Why these numbers?'));
}

/** A one-line next step until the full coach is consulted. Facts only; no pressure. */
function coachLine(ctx, d, date, isToday) {
  const state = ctx.state;
  const t = d.dayTargets || d.plan.targets;
  const mode = state.prefs.trackingMode;
  const day = state.days[date] || defaultDay();
  const { totals, count } = sumDay(day);
  let text;
  if (!isToday) return null;
  // Daniel, Dec 14: no health note on Today. Eating-safety and paused modes show no
  // coach line here; Health check and support stay in More → Health check (rule S9).
  // An under-18 lock is not a health note: without its one line the screen would show a bare habit
  // list and no reason, so that line stays (rules D3, S2).
  if (!d.safety.needs.screen && d.safety.mode !== 'minor' && (d.safety.mode === 'edSafe' || d.safety.level === 'blocked')) return null;
  // Daniel, Dec 14: a skipped health check no longer hides the numbers (rule S9a). Only an
  // unknown age does (S3), because the under-18 rule cannot be applied without it.
  if (d.safety.mode === 'unscreened') text = 'Add your date of birth and answer the 2-minute health check, and the full coach turns on: targets that are safe for you, coach picks sized to you, photo logging and the voice coach. Until then, here are some ordinary meal ideas.';
  else if (d.safety.mode === 'minor') text = d.safety.reasons[0].message;
  else if (state.prefs.hideNumbers) text = 'Numbers are hidden, as you chose. Log meals by name and size; the coach still has an idea for every meal.';
  else if (d.safety.allow.targets === false) text = d.safety.reasons[0] ? d.safety.reasons[0].message : 'The app is not setting targets for you. The food diary still works.';
  else if (mode === 'habits') text = 'Small and steady wins. Tick your habits as you go; a missed day never resets your progress.';
  else if (mode === 'portions') text = 'Build each meal from a palm of protein, a fist or two of vegetables, a cupped hand of carbs and a thumb of fat.';
  else if (!Number.isFinite(t.kcal)) text = 'Add your details in More → Profile and I will work out your targets.';
  else if (!count) text = `Today is ${fmt.energy(state, t.kcal)} with at least ${t.proteinG} g of protein. Log your first meal when you are ready.`;
  else {
    const left = remaining(totals, t);
    if (totals.kcal > t.kcal * 1.1) text = d.balance
      ? 'You are past today\'s target. That is fine. The weekly balance below shows a few easy ways to even out the week; no skipping meals.'
      : 'You are past today\'s target. That changes very little: no making up for it, the plan is the same tomorrow.';
    else if (left.protein > 0 && left.kcal > 0) text = `${fmt.energy(state, left.kcal)} and ${left.protein} g of protein to go. A protein food at your next meal closes most of that gap.`;
    else if (left.protein <= 0 && left.kcal > 0) text = `Protein floor cleared. You have ${fmt.energy(state, left.kcal)} left to spend as you like.`;
    else text = 'You are right on target for today. Nicely done.';
  }
  if (d.safety.needs.screen && d.safety.mode !== 'unscreened') text = `${text} Answer the 2-minute health check so the plan fits you; until then the app keeps to its most careful settings.`;
  return h('section', { class: 'card card-accent' },
    h('div', { class: 'coach-line' },
      h('span', { class: 'coach-avatar' }, icon('coach')),
      h('div', { class: 'grow stack' },
        h('p', { class: 'coach-text', text }),
        d.safety.needs.screen
          ? h('button', { class: 'btn btn-primary btn-small', type: 'button', onClick: () => { restartSetup(ctx, 3); ctx.update((s) => { s.meta.onboardedAt = null; }); ctx.navigate('/welcome'); } }, 'Health check')
          : d.safety.mode === 'minor' ? null
            : h('a', { class: 'btn btn-ghost btn-small', href: '#/coach' }, 'Talk to your coach'))));
}

function habitsCard(ctx, d, date) {
  const state = ctx.state;
  const active = state.habits.active || [];
  if (!active.length) {
    if (state.prefs.trackingMode !== 'habits') return null;
    return card({ title: 'Habits' }, emptyState({ iconName: 'leaf', title: 'No habit yet', text: 'Pick one small habit to build over ten weeks.', action: { label: 'Choose a habit', run: () => ctx.navigate('/more/habits') } }));
  }
  const day = state.days[date] || defaultDay();
  const signals = { logged: isLoggedDay(day), weighed: state.weights.some((w) => w.date === date) };
  return card({ title: "Today's habits", action: { label: 'Manage', run: () => ctx.navigate('/more/habits') } },
    h('p', { class: 'muted small', text: 'Small actions that make your goal easier. Tap one when it is done.' }),
    h('div', { class: 'list' }, active.map((a) => {
      const base = habitById(a.id);
      const done = doneOn(a, day, signals);
      const auto = !!(base && base.auto && signals[base.auto]);
      const p = habitProgress(a, state.days, ctx.today(), (dt) => ({ logged: isLoggedDay(state.days[dt]), weighed: state.weights.some((w) => w.date === dt) }));
      return h('label', { class: ['check-row', done ? 'is-done' : ''] },
        h('input', { class: 'check-input', type: 'checkbox', checked: done, disabled: auto, 'aria-label': `${base ? base.title : a.id} done today`,
          onChange: (e) => ctx.update((s) => { const dd = writableDay(s, date); if (e.target.checked) dd.habits[a.id] = true; else delete dd.habits[a.id]; }) }),
        h('span', { class: 'check-box', 'aria-hidden': 'true' }, icon('check', 18)),
        h('span', { class: 'list-main' },
          h('span', { class: 'list-title', text: base ? base.title : a.id }),
          h('span', { class: 'list-sub', text: ifThen(a) || 'Add a cue to turn this into a plan.' }),
          h('span', { class: 'list-sub', text: auto ? 'Ticks itself when you do it in the app.' : `${p.daysDone} of ${p.daysElapsed} days · week ${Math.min(10, Math.ceil(p.dayNumber / 7) || 1)} of 10` })));
    })));
}

/** Edit an entry when numbers are off: a plain size and the meal, nothing to weigh. @science S9 */
function editEntryPlain(ctx, date, entry) {
  const state = ctx.state;
  let meal = entry.meal;
  let size = fmt.SIZES.some((s) => s.value === entry.size) ? entry.size : 'regular';
  const base = entry.baseGrams > 0 ? entry.baseGrams : entry.grams;
  const mealSelect = h('select', { class: 'select', onChange: (e) => { meal = e.target.value; } },
    [...new Set([...state.prefs.meals.names, entry.meal])].map((m) => h('option', { value: m, selected: m === meal }, m)));
  const portion = fmt.plainAmount({ ...entry, size: undefined });
  openSheet({
    title: entry.name,
    content: h('div', {},
      h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'How much?' }),
        segmentedSizes(size, (v) => { size = v; }),
        portion && !entry.size ? h('p', { class: 'field-hint', text: `Logged as ${portion}. Regular keeps that amount.` }) : null),
      field({ label: 'Meal' }, mealSelect)),
    actions: [
      { label: 'Delete', kind: 'danger', run: (close) => {
        const copy = { ...entry };
        ctx.update((s) => { const dd = writableDay(s, date); dd.entries = dd.entries.filter((e) => e.id !== entry.id); });
        close();
        toast(`Removed ${entry.name}.`, { action: { label: 'Undo', run: () => ctx.update((s) => { writableDay(s, date).entries.push(copy); }) } });
      } },
      { label: 'Save', kind: 'primary', run: (close) => {
        ctx.update((s) => {
          const e = writableDay(s, date).entries.find((x) => x.id === entry.id);
          if (!e) return;
          e.meal = meal;
          if (size !== (entry.size || 'regular')) {
            const f = fmt.SIZES.find((x) => x.value === size).factor;
            if (!e.quick) { e.baseGrams = base; e.grams = Math.round(base * f * 10) / 10; if (e.portionLabel && e.qty) e.qty = f; }
            e.size = size;
          }
        });
        close();
      } },
    ],
  });
}

function segmentedSizes(value, onChange) {
  return segmented({ label: 'How much', options: fmt.SIZES.map((s) => ({ label: s.label, value: s.value })), value, onChange });
}

function editEntry(ctx, date, entry) {
  if (!fmt.numbersShown(ctx.state, ctx.derived().safety)) { editEntryPlain(ctx, date, entry); return; }
  const state = ctx.state;
  // An entry logged by the count ("2 × large egg") is edited by the count, and
  // the unit box can switch to weight (rule J21). Anything else is in g or ml.
  const mass = entry.liquid ? 'ml' : 'g';
  const perUnit = !entry.quick && entry.portionLabel && entry.qty > 0 && entry.grams > 0 && !/\d\s*(g|kg|mg|ml|l)\b/i.test(String(entry.portionLabel)) ? entry.grams / entry.qty : null;
  const unitName = perUnit ? String(entry.portionLabel).replace(/^1\s+/, '') : null;
  let byUnit = !!perUnit;
  let amountText = byUnit ? String(round(entry.qty, 2)) : String(entry.grams);
  let meal = entry.meal;
  const gramsNow = () => {
    const n = Number(amountText);
    if (!(n > 0)) return 0;
    return byUnit ? Math.round(n * perUnit * 10) / 10 : n;
  };
  const preview = h('p', { class: 'muted' });
  const show = () => {
    const g = gramsNow();
    const a = entryTotals({ ...entry, grams: g });
    preview.textContent = `${byUnit && g > 0 ? `${round(g, 1)} ${mass} · ` : ''}${fmt.energy(state, Math.round(a.kcal))} · ${fmt.grams(a.protein)} protein · ${fmt.grams(a.carbs)} carbs · ${fmt.grams(a.fat)} fat`;
  };
  show();
  const mealSelect = h('select', { class: 'select', onChange: (e) => { meal = e.target.value; } },
    [...new Set([...state.prefs.meals.names, entry.meal])].map((m) => h('option', { value: m, selected: m === meal }, m)));
  const amountInput = h('input', { class: 'input', type: 'text', inputmode: 'decimal', value: amountText, onInput: (e) => { amountText = e.target.value.replace(',', '.'); show(); } });
  const unitSelect = perUnit ? h('select', { class: 'select', 'aria-label': 'Unit', onChange: (e) => {
    const g = gramsNow();
    byUnit = e.target.value === 'unit';
    if (g > 0) amountText = String(byUnit ? round(g / perUnit, 2) : round(g, 1));
    amountInput.value = amountText;
    show();
  } }, h('option', { value: 'unit', selected: true }, unitName), h('option', { value: 'mass' }, mass)) : null;
  openSheet({
    title: entry.name,
    content: h('div', {},
      entry.quick ? null : perUnit
        ? h('div', { class: 'grid-2' }, field({ label: 'Amount' }, amountInput), field({ label: 'Unit' }, unitSelect))
        : field({ label: `Amount (${mass})`, hint: entry.portionLabel ? `Logged as ${fmt.amount(entry)}` : '' }, amountInput),
      field({ label: 'Meal' }, mealSelect),
      preview),
    actions: [
      { label: 'Delete', kind: 'danger', run: (close) => {
        const copy = { ...entry };
        ctx.update((s) => { const dd = writableDay(s, date); dd.entries = dd.entries.filter((e) => e.id !== entry.id); });
        close();
        toast(`Removed ${entry.name}.`, { action: { label: 'Undo', run: () => ctx.update((s) => { writableDay(s, date).entries.push(copy); }) } });
      } },
      { label: 'Save', kind: 'primary', run: (close) => {
        const g = gramsNow();
        if (!entry.quick && !(g > 0 && g < 10000)) { toast(byUnit ? 'Enter how many.' : `Enter an amount in ${mass}.`); return; }
        ctx.update((s) => {
          const e = writableDay(s, date).entries.find((x) => x.id === entry.id);
          if (!e) return;
          if (!entry.quick && byUnit) { e.grams = g; e.qty = Number(amountText); }
          else if (!entry.quick && g !== e.grams) { e.grams = g; delete e.portionLabel; delete e.qty; }
          e.meal = meal;
        });
        close();
      } },
    ],
  });
}

function mealMenu(ctx, date, meal, entries) {
  const state = ctx.state;
  const yesterday = addDays(date, -1);
  const prev = ((state.days[yesterday] || {}).entries || []).filter((e) => e.meal === meal);
  const options = [];
  if (prev.length) options.push({ label: `Copy ${meal.toLowerCase()} from the day before`, sub: `${prev.length} ${prev.length === 1 ? 'item' : 'items'}`, run: () => {
    ctx.update((s) => { const dd = writableDay(s, date); for (const e of prev) dd.entries.push({ ...e, id: uid(), at: null }); });
    toast(`Copied ${prev.length} ${prev.length === 1 ? 'item' : 'items'}.`);
  } });
  if (entries.length) {
    options.push({ label: 'Save as a meal', sub: 'Log it again with one tap', run: () => {
      ctx.update((s) => { s.foods.savedMeals.push({ id: uid(), name: `${meal} ${fmt.dayLabel(date, ctx.today())}`.trim(), items: entries.map((e) => ({ ...e, id: undefined })) }); });
      toast('Saved. Find it under Add → Meals.');
    } });
    options.push({ label: `Clear ${meal.toLowerCase()}`, danger: true, run: async () => {
      if (!(await confirmSheet({ title: `Clear ${meal.toLowerCase()}?`, message: `This removes ${entries.length} ${entries.length === 1 ? 'item' : 'items'} from this meal.`, confirmLabel: 'Clear', danger: true }))) return;
      ctx.update((s) => { const dd = writableDay(s, date); dd.entries = dd.entries.filter((e) => e.meal !== meal); });
    } });
  }
  if (!options.length) { toast('Nothing to copy yet.'); return; }
  const sheet = openSheet({
    title: meal,
    content: h('div', { class: 'list' }, options.map((o) => h('button', { class: ['list-row', o.danger ? 'is-danger' : ''], type: 'button', onClick: () => { sheet.close(); o.run(); } },
      h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: o.label }), o.sub ? h('span', { class: 'list-sub', text: o.sub }) : null)))),
  });
}

function mealCards(ctx, date, plan) {
  const state = ctx.state;
  const day = state.days[date] || defaultDay();
  const d = ctx.derived();
  const showNumbers = fmt.numbersShown(state, d.safety);
  const ideasOn = date >= ctx.today() && suggestAvailable(ctx, d);
  const addHref = (meal) => `#/add?meal=${encodeURIComponent(meal)}${date === ctx.today() ? '' : `&date=${date}`}`;
  return byMeal(day, state.prefs.meals.names).map(({ meal, entries, totals }) => h('section', { class: 'card', dataset: { meal } },
    h('div', { class: 'card-head' },
      cardTitle(meal, mealIcon(meal)),
      h('div', { class: 'row' },
        entries.length && showNumbers ? h('span', { class: 'muted small num', text: `${fmt.energy(state, totals.kcal)} · ${fmt.grams(totals.protein)} protein` }) : null,
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': `${meal} options`, onClick: () => mealMenu(ctx, date, meal, entries) }, icon('more', 20)))),
    entries.length
      ? h('div', { class: 'list' }, entries.map((e) => h('button', { class: 'list-row', type: 'button', onClick: () => editEntry(ctx, date, e), 'aria-label': `Edit ${e.name}${isVerified(e) ? ' (verified)' : ''}` },
          h('span', { class: 'list-main' }, nameWithMark(e), h('span', { class: 'list-sub', text: [e.brand, showNumbers ? fmt.amount(e) : fmt.plainAmount(e)].filter(Boolean).join(' · ') })),
          showNumbers ? h('span', { class: 'list-right', text: fmt.energyNum(state, Math.round(entryTotals(e).kcal)) }) : null)))
      : plannedMeal(ctx, date, plan, meal) || mealPick(ctx, d, date, meal) || (ideasOn ? null : plateIdea(ctx, d, date, meal)),
    h('div', { class: 'row' },
      h('a', { class: 'btn btn-secondary grow', href: addHref(meal) }, icon('plus', 18), `Add to ${meal.toLowerCase()}`),
      // A meal that already has food still offers the coach's ready meals, on the Add screen.
      entries.length && ideasOn ? h('a', { class: 'btn btn-secondary', href: addHref(meal), 'aria-label': `Meal ideas for ${meal.toLowerCase()}` }, icon('coach', 18), 'Meal ideas') : null)));
}

/** "7:00 AM" (or the phone's own clock style) for a stored "07:00". */
function clockText(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || ''));
  if (!m) return '';
  return new Date(2000, 0, 1, Number(m[1]), Number(m[2])).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/**
 * The day's eating rhythm: each meal and snack at its planned time, ticked when
 * something is logged for it. Shown when there are no numbers on Today (health
 * check not answered, numbers off for safety, no targets), so the screen still
 * guides the day. In ED-safe mode this is the regular-eating prompt of rule S9.
 */
function rhythmCard(ctx, d, date, isToday) {
  const state = ctx.state;
  const s = d.safety;
  if (!isToday || s.mode === 'minor' || state.prefs.trackingMode === 'habits') return null;
  const numbersOff = s.mode === 'unscreened' || s.allow.manualTargets === false || s.allow.targets === false || d.plan.mode === 'none';
  if (!numbersOff) return null;
  const { names, times = [] } = state.prefs.meals;
  if (!names.length) return null;
  const day = state.days[date] || defaultDay();
  const done = (m) => day.entries.some((e) => e.meal === m);
  const now = hhmm(ctx.now());
  const open = names.filter((m) => !done(m));
  const next = open.find((m) => (times[names.indexOf(m)] || '99:99') >= now) || open[0] || null;
  const count = names.length - open.length;
  const hasSnack = names.some((m) => /snack/i.test(m));
  const lead = s.mode === 'edSafe'
    ? 'Meals and snacks at regular times, every 3 to 4 hours, keep your energy and mood steady.'
    : 'Eating at regular times makes the rest easier. Tap Log this meal on an idea, or add your own.';
  return card({ title: 'Your eating rhythm', iconName: 'clock' },
    h('p', { class: 'small muted', text: count ? `${count} of ${names.length} done today. ${lead}` : lead }),
    h('div', { class: 'rhythm' }, names.map((m, i) => {
      const isDone = done(m);
      const isNext = !isDone && m === next;
      return h('a', { class: ['rhythm-row', isDone ? 'is-done' : '', isNext ? 'is-next' : ''], href: `#/add?meal=${encodeURIComponent(m)}`, 'aria-label': `${m}${times[i] ? ` around ${clockText(times[i])}` : ''}${isDone ? ', done' : isNext ? ', next' : ''}` },
        h('span', { class: 'rhythm-dot', 'aria-hidden': 'true' }, isDone ? icon('check', 16) : icon(mealIcon(m), 16)),
        h('span', { class: 'rhythm-name', text: m }),
        h('span', { class: 'rhythm-time', text: isDone ? 'Done' : isNext ? `Next · ${clockText(times[i])}` : clockText(times[i]) }));
    })),
    s.mode === 'edSafe' && !hasSnack ? h('p', { class: 'small muted' }, 'A snack between meals counts too. ', h('a', { href: '#/more/meals', text: 'Add one to your day' })) : null,
    h('a', { class: 'btn btn-ghost btn-small', href: '#/more/meals' }, 'Change meal times'));
}

/** The weekly balance: extra calories this week, and the easy ways to even it out (engine/balance.js). */
function balanceCard(ctx, d, isToday) {
  const b = d.balance;
  if (!isToday || !b) return null;
  const state = ctx.state;
  const where = b.todayKcal > 0 && b.priorKcal > 0 ? 'this week, today included' : b.todayKcal > 0 ? 'today' : 'over the last 7 days';
  return card({ title: 'Weekly balance' },
    h('p', { text: `About ${fmt.energy(state, b.overKcal)} over your target ${where}. A normal part of eating; here is how the coach is adjusting.` }),
    h('ul', { class: 'stack' }, b.tips.map((tip) => h('li', { class: 'small', text: tip.text }))),
    b.spread.allowed
      ? switchRow({
        label: 'Even it out over the next few days',
        hint: b.spread.on
          ? `On: today's target is ${fmt.energy(state, b.spread.targetKcal)} (${fmt.energyNum(state, b.spread.perDayKcal)} less). Never more than 10% of a day, never below your safe minimum, and it stops once the week is even.`
          : 'Off by default. Takes a small, capped amount off the next few days. Protein stays the same.',
        checked: !!(state.prefs.balance && state.prefs.balance.spread),
        onChange: (v) => ctx.update((s) => { s.prefs.balance = { ...(s.prefs.balance || {}), spread: v }; }),
      })
      : null);
}

/** Steps for the day, when the steps tracker is on (rule M1; steps are never turned into calories, M5). */
/**
 * Vitamins and minerals, for the Micronutrients level. Percent of the adult
 * daily reference (V1), the five furthest from it first (V4), and a plain
 * line on how much of the day's food has vitamin data (V3). Numbers follow
 * the same safety gate as every other figure (S-rules): hidden when numbers
 * are off. @science V1 V3 V4 V5
 */
function microsCard(ctx, d, date) {
  const state = ctx.state;
  if (state.prefs.trackingMode !== 'micros' || !microsAvailable()) return null;
  if (d.safety.allow.manualTargets === false) return null;
  const table = microsTable();
  if (!table) {
    loadMicros().then((ok) => { if (ok) ctx.refresh(); });
    return card({ title: 'Vitamins and minerals' }, h('p', { class: 'muted small', text: 'Loading vitamin and mineral data…' }));
  }
  const day = state.days[date] || defaultDay();
  const entries = Array.isArray(day.entries) ? day.entries : [];
  if (!entries.length) {
    return card({ title: 'Vitamins and minerals' }, h('p', { class: 'muted small', text: 'Log a meal and you will see how it adds up against your daily reference for 20 vitamins and minerals.' }));
  }
  const sum = sumMicros(entries, table);
  const ref = referenceFor({ sex: state.profile.sex || null, age: d.safety.age });
  // V4: judge "low" only once most of a day's food is in (about 1,200 kcal or more).
  const judge = sumDay(day).kcal >= 1200;
  const rows = microRows(sum, ref, { judge });
  const measured = rows.filter((r) => r.status !== 'unknown');
  const met = measured.filter((r) => r.status === 'met').length;
  const lowest = [...measured].sort((a, b) => a.pct - b.pct).slice(0, 5);
  const microBar = (r) => bar({ label: r.label, tone: 'fiber', floor: true, value: r.amount, max: r.target, valueText: `${r.pct}% · ${microAmount(r.amount, r.unit)} of ${microAmount(r.target, r.unit)}` });
  const covered = Math.round(sum.coverage * 100);
  return card({ title: 'Vitamins and minerals' },
    h('p', { class: 'small', text: measured.length ? `${met} of ${measured.length} at your daily reference so far.` : 'None of today’s foods have vitamin data yet.' }),
    lowest.length ? h('p', { class: 'small muted', text: judge ? 'Furthest from the reference:' : 'Lowest so far (early in the day, so this will change):' }) : null,
    h('div', {}, lowest.map(microBar)),
    covered < 90 ? h('p', { class: 'small muted', text: `Based on ${covered}% of what you logged. Packaged foods and quick adds have no vitamin data.` }) : null,
    h('button', { class: 'btn btn-ghost btn-small', type: 'button', onClick: () => openSheet({ title: 'Vitamins and minerals', actions: [{ label: 'Close', kind: 'primary', run: (close) => close() }], content: h('div', { class: 'stack' },
      h('p', { class: 'small muted', text: 'Percent of the daily reference intake for adults (RDA or AI), set for your sex and age. A guide across the week, not a daily pass mark. Food first; ask a doctor before starting supplements.' }),
      h('h3', { class: 'section-title', text: 'Vitamins' }),
      h('div', {}, rows.filter((r) => r.kind === 'vitamin').map((r) => (r.status === 'unknown' ? h('p', { class: 'small muted micro-gap', text: `${r.label}: not measured for most of today’s food` }) : microBar(r)))),
      h('h3', { class: 'section-title', text: 'Minerals' }),
      h('div', {}, rows.filter((r) => r.kind === 'mineral').map((r) => (r.status === 'unknown' ? h('p', { class: 'small muted micro-gap', text: `${r.label}: not measured for most of today’s food` }) : microBar(r))))) }) }, 'See all 20'));
}

function stepsCard(ctx, d, date) {
  const state = ctx.state;
  if (!state.prefs.trackers.steps || d.safety.mode === 'edSafe' || d.safety.mode === 'minor') return null;
  const day = state.days[date] || defaultDay();
  // Steps or active calories (prefs.activityInput). Calories need the numbers on; either way they are
  // recorded only and never added to the food target (rule M4).
  const canKcal = fmt.numbersShown(state, d.safety);
  const mode = canKcal && state.prefs.activityInput === 'kcal' ? 'kcal' : 'steps';
  const toggle = canKcal ? segmented({ label: 'Enter activity as', small: true, options: ACTIVITY_INPUTS, value: mode,
    onChange: (v) => ctx.update((s) => { s.prefs.activityInput = v; }) }) : null;
  if (mode === 'kcal') {
    let text = Number.isFinite(day.activeKcal) ? String(day.activeKcal) : '';
    const save = () => {
      const n = Math.round(Number(String(text).replace(/[ ,]/g, '')));
      ctx.update((s) => { writableDay(s, date).activeKcal = n > 0 && n < 10000 ? n : null; });
    };
    const avg = activeKcalAverage(state.days, date);
    return card({ title: 'Activity' }, toggle,
      field({ label: 'Active calories today', hint: 'The active or move number from your watch or phone. It is kept for your own record and is not added to your food: watch estimates are often off by a fifth or more, and your weight trend already counts how active you are.' },
        h('input', { class: 'input', type: 'text', inputmode: 'numeric', value: text, placeholder: 'From your phone or watch', 'aria-label': 'Active calories today',
          onInput: (e) => { text = e.target.value; }, onChange: save })),
      avg ? h('p', { class: 'small muted', text: `Your average over the last ${avg.days === 1 ? 'day' : `${avg.days} logged days`}: ${avg.avg.toLocaleString('en-US')} kcal.` }) : null);
  }
  const goal = date === ctx.today() && d.balance && d.balance.steps ? d.balance.steps.goal : null;
  let text = Number.isFinite(day.steps) ? String(day.steps) : '';
  const save = () => {
    const n = Math.round(Number(String(text).replace(/[ ,]/g, '')));
    ctx.update((s) => { writableDay(s, date).steps = n > 0 && n < 100000 ? n : null; });
  };
  return card({ title: 'Activity' }, toggle,
    field({ label: 'Steps today', hint: goal ? `Goal today: ${goal.toLocaleString('en-US')}. Most of the health benefit comes between 7,000 and 10,000 a day.` : 'Most of the health benefit comes between 7,000 and 10,000 a day. Any increase counts.' },
      h('input', { class: 'input', type: 'text', inputmode: 'numeric', value: text, placeholder: 'From your phone or watch', 'aria-label': 'Steps today',
        onInput: (e) => { text = e.target.value; }, onChange: save })),
    goal && Number.isFinite(day.steps) ? bar({ label: 'Toward today\'s goal', value: day.steps, max: goal, floor: true, valueText: `${day.steps.toLocaleString('en-US')} of ${goal.toLocaleString('en-US')}` }) : null);
}

function waterCard(ctx, d, date) {
  const state = ctx.state;
  if (!state.prefs.trackers.water || d.safety.allow.waterGoal === false || !Number.isFinite(d.plan.targets.waterMl)) return null;
  const day = state.days[date] || defaultDay();
  const goal = d.plan.targets.waterMl;
  const floz = fmt.volumeUnit(state) === 'floz';
  const steps = floz ? [[8, flOzToMl(8)], [12, flOzToMl(12)], [16, flOzToMl(16)]] : [[250, 250], [330, 330], [500, 500]];
  const add = (ml) => ctx.update((s) => { const dd = writableDay(s, date); dd.waterMl = Math.max(0, Math.round(dd.waterMl + ml)); });
  return card({ title: 'Water' },
    bar({ label: 'Drunk today', value: day.waterMl, max: goal, floor: true, valueText: `${fmt.volume(state, day.waterMl)} of ${fmt.volume(state, goal)}` }),
    h('div', { class: 'row' },
      steps.map(([label, ml]) => h('button', { class: 'btn btn-secondary grow', type: 'button', onClick: () => add(ml) }, `+ ${label} ${floz ? 'fl oz' : 'ml'}`)),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Remove one glass', disabled: day.waterMl <= 0, onClick: () => add(-steps[0][1]) }, icon('minus'))),
    h('p', { class: 'small muted', text: 'A guide, not a requirement. Thirst is a good signal; drink more in heat and with exercise.' }));
}

const NOTE_MAX = 600;

/**
 * A line or two about the day, in the user's own words: what happened, what
 * helped. Reflection, never a score. Kept on the device with the rest of the day.
 */
function noteSheet(ctx, date) {
  const day = ctx.state.days[date] || defaultDay();
  const box = h('textarea', { class: 'textarea', rows: '4', maxlength: String(NOTE_MAX), value: day.note || '', 'aria-label': 'Note for this day', placeholder: 'How the day went, what helped, what you would do again.' });
  const save = (close) => {
    const text = box.value.trim().slice(0, NOTE_MAX);
    ctx.update((s) => { writableDay(s, date).note = text; });
    toast(text ? 'Note saved.' : 'Note removed.');
    close();
  };
  openSheet({
    title: `Note for ${fmt.dayLabel(date, ctx.today()).toLowerCase()}`,
    content: h('div', { class: 'stack' }, box, h('p', { class: 'small muted', text: 'Only you see this. It stays on your device and goes into your backup.' })),
    actions: [{ label: 'Cancel', kind: 'ghost', run: (close) => close() }, { label: 'Save', kind: 'primary', run: save }],
  });
}

function noteCard(ctx, date) {
  const day = ctx.state.days[date] || defaultDay();
  const note = (day.note || '').trim();
  if (!note) {
    return h('button', { class: 'btn btn-ghost btn-block note-add', type: 'button', dataset: { act: 'note' }, onClick: () => noteSheet(ctx, date) }, icon('edit', 18), 'Add a note about the day');
  }
  return card({ title: 'Note', iconName: 'book', action: { label: 'Edit', ariaLabel: 'Edit the note', run: () => noteSheet(ctx, date) } },
    h('p', { class: 'note-text', text: note }));
}

/** An empty day, with food logged the day before: one tap repeats that whole day. */
function copyDayRow(ctx, date) {
  const state = ctx.state;
  if (state.prefs.trackingMode === 'habits') return null;
  const day = state.days[date] || defaultDay();
  if (day.entries.length) return null;
  const prev = ((state.days[addDays(date, -1)] || {}).entries || []);
  if (!prev.length) return null;
  const label = date === ctx.today() ? "Copy all of yesterday's meals" : 'Copy all meals from the day before';
  return h('button', { class: 'btn btn-secondary btn-block', type: 'button', dataset: { act: 'copy-day' }, onClick: () => {
    ctx.update((s) => { const dd = writableDay(s, date); for (const e of prev) dd.entries.push({ ...e, id: uid(), at: null }); });
    toast(`Copied ${prev.length} ${prev.length === 1 ? 'item' : 'items'}. Tap any of them to change the amount.`);
  } }, icon('copy', 18), `${label} (${prev.length} ${prev.length === 1 ? 'item' : 'items'})`);
}

// ---------------- screen ----------------

function render(ctx, params) {
  const { date, today, isToday, future } = dayFor(ctx, params);
  const d = ctx.derived();
  const state = ctx.state;
  // The plan sits just above the meals unless the user has placed it elsewhere.
  const order = homeOrder(state.prefs.ui.homeCards);
  const plan = currentPlan(ctx, d, date);
  warmPlanner();
  const pieces = {
    plan: () => planCard(ctx, d, date, plan),
    coach: () => [coachLine(ctx, d, date, isToday), rhythmCard(ctx, d, date, isToday)],
    targets: () => heroCard(ctx, d, date, isToday),
    habits: () => habitsCard(ctx, d, date),
    meals: () => (state.prefs.trackingMode === 'habits' ? null : [copyDayRow(ctx, date), mealCards(ctx, date, plan)]),
    water: () => waterCard(ctx, d, date),
    balance: () => balanceCard(ctx, d, isToday),
    steps: () => stepsCard(ctx, d, date),
    micros: () => microsCard(ctx, d, date),
    note: () => noteCard(ctx, date),
  };
  const blocked = d.safety.level === 'blocked' && !d.safety.needs.screen && !['edSafe', 'minor'].includes(d.safety.mode) && d.safety.allow.targets !== false ? d.safety.reasons[0] : null;
  const root = h('div', { class: 'stack', dataset: { screen: 'today', date } },
    dateNav(ctx, date, today),
    future ? banner({ tone: 'info', text: 'Planning ahead: anything you add here is logged for that day.' }) : null,
    isToday ? keeperCards(ctx, d) : null,
    blocked && isToday ? banner({ tone: 'warn', text: blocked.message }) : null,
    order.map((key) => (pieces[key] ? pieces[key]() : null)),
    Object.keys(pieces).filter((k) => !order.includes(k)).map((k) => pieces[k]()));
  revealMeal(root);
  return root;
}

// After food is added from the Add screen the person lands back on the meal
// it went into (the owner, Dec 15 2026): the Add screen names the meal here,
// and the next Today render scrolls that meal's card into view, once.
let showMealNext = null;
export function showMealOnReturn(meal) { showMealNext = meal || null; }
function revealMeal(root) {
  const meal = showMealNext;
  if (!meal) return;
  requestAnimationFrame(() => {
    if (showMealNext !== meal) return;
    showMealNext = null;
    const cards = document.contains(root) ? [...root.querySelectorAll('section[data-meal]')] : [];
    const card = cards.find((c) => c.dataset.meal === meal);
    if (!card) return;
    card.scrollIntoView({ block: 'center' });
    card.classList.add('is-fresh');
    setTimeout(() => card.classList.remove('is-fresh'), 1600);
  });
}

export function register(define) {
  define('/today/:date?', {
    title: (params, ctx) => (isDayKey(params.date) && params.date !== ctx.today() ? fmt.dayLabel(params.date, ctx.today()) : 'Today'),
    sub: (params, ctx) => fmt.dayLong(isDayKey(params.date) ? params.date : ctx.today()),
    tab: 'today',
    render,
  });
}

export { dayKey };
