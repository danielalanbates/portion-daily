// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — Progress. Weigh-ins and the trend (the daily number is
// mostly water; the trend is what counts), how the energy estimate is being
// learned from the user's own data, and consistency. In ED-safe mode there is
// no weight section at all.

import { h, card, banner, field, toast, openSheet, confirmSheet, emptyState, segmented, icon, bar } from '../dom.js';
import { addDays, lastDays, startOfWeek, diffDays } from '../../core/dates.js';
import { weightIn, weightOut, round } from '../../engine/units.js';
import { classifyReading, changeSince, weighInGap, weighInCoverage, chartPoints } from '../../engine/trend.js';
import { forecast } from '../../engine/energy.js';
import { consistency, intakeSeries, isLoggedDay, onTarget } from '../../engine/insights.js';
import { ENERGY, TREND } from '../../engine/constants.js';
import { trendChart, dayBars, weekDots } from '../charts.js';
import { nutritionReport, notedDays, REPORT } from '../../engine/report.js';
import { planTimelineCard } from '../review.js';
import { bodyCard } from '../body.js';
import * as fmt from '../fmt.js';

let ui = { range: 30, reportSpan: 7 };

function logWeight(ctx, text, date) {
  const state = ctx.state;
  const unit = fmt.weightUnit(state);
  const kg = weightIn(String(text).replace(',', '.'), unit);
  if (!(kg >= 25 && kg <= 350)) { toast(`Enter your weight in ${unit}.`); return false; }
  ctx.update((s) => {
    s.weights = s.weights.filter((w) => w.date !== date);
    s.weights.push({ date, kg: Math.round(kg * 100) / 100 });
    s.weights.sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!Number.isFinite(s.goal.startWeightKg)) { s.goal.startWeightKg = kg; s.goal.startDate = s.goal.startDate || date; }
  });
  return true;
}

/** 'full' or 'trendOnly': the user's choice, else trend-only for the caution group (rules K9, S14). */
export function weightDisplay(ctx, d) {
  const choice = ctx.state.prefs.weighing.display;
  if (choice === 'full' || choice === 'trendOnly') return choice;
  return d.safety.caution ? 'trendOnly' : 'full';
}

function historySheet(ctx) {
  const state = ctx.state;
  const rows = [...state.weights].reverse().slice(0, 120);
  const sheet = openSheet({
    title: 'Weigh-ins',
    content: rows.length
      ? h('div', { class: 'list' }, rows.map((w) => h('div', { class: 'list-row' },
          h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: fmt.weight(state, w.kg) }), h('span', { class: 'list-sub', text: fmt.dayLong(w.date) })),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Delete the weigh-in of ${fmt.dayLong(w.date)}`, onClick: async () => {
            if (!(await confirmSheet({ title: 'Delete this weigh-in?', message: `${fmt.weight(state, w.kg)} on ${fmt.dayLong(w.date)}.`, confirmLabel: 'Delete', danger: true }))) return;
            ctx.update((s) => { s.weights = s.weights.filter((x) => x.date !== w.date); });
            sheet.close();
          } }, icon('trash', 20)))))
      : emptyState({ iconName: 'scale', title: 'No weigh-ins yet' }),
  });
}

function weightCard(ctx, d) {
  const state = ctx.state;
  const today = ctx.today();
  const unit = fmt.weightUnit(state);
  const series = d.series;
  const last = d.latestWeight;
  const todayEntry = state.weights.find((w) => w.date === today);
  const trendOnly = weightDisplay(ctx, d) === 'trendOnly';
  const input = h('input', { class: 'input', type: 'text', inputmode: 'decimal', id: 'weight-input', placeholder: todayEntry && !trendOnly ? String(round(weightOut(todayEntry.kg, unit), 1)) : unit === 'lb' ? '180.0' : '82.0', 'aria-label': `Weight today (${unit})`, autocomplete: 'off' });
  const save = () => { if (logWeight(ctx, input.value, today)) toast('Weigh-in saved.'); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });

  const body = [];
  if (!last) {
    body.push(h('p', { class: 'muted', text: 'Log your weight to start the trend. One reading means little; the app follows the smoothed trend over days and weeks.' }));
  } else {
    const reading = todayEntry && !trendOnly ? classifyReading(todayEntry.kg, last.trend) : null;
    const start = state.goal.startDate && state.goal.startDate <= last.date ? changeSince(series, state.goal.startDate, last.date) : null;
    body.push(h('div', { class: 'stat-row' },
      h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: fmt.weight(state, last.trend) }), h('span', { class: 'stat-label', text: 'trend' })),
      d.rate.ok ? h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: fmt.weightDelta(state, d.rate.kgPerWeek) }), h('span', { class: 'stat-label', text: 'per week' })) : null,
      start && diffDays(state.goal.startDate, last.date) >= 7 ? h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: fmt.weightDelta(state, start.deltaKg) }), h('span', { class: 'stat-label', text: 'since start' })) : null));
    if (reading && reading.deltaKg !== null) {
      body.push(h('p', { class: 'muted small', text: reading.expected
        ? `Today's reading is ${fmt.weightDelta(state, reading.deltaKg)} from your trend: ordinary day-to-day fluctuation (water, salt, what is in your gut).`
        : `Today's reading is ${fmt.weightDelta(state, reading.deltaKg)} from your trend. One reading rarely means much; the trend will show whether it lasts.` }));
    }
    if (!d.rate.ok) body.push(h('p', { class: 'muted small', text: 'A weekly rate appears after about a week of weigh-ins.' }));
  }

  return card({ title: 'Weight', action: state.weights.length ? { label: 'History', run: () => historySheet(ctx) } : null },
    body,
    h('div', { class: 'input-row' }, input, h('span', { class: 'input-unit', text: unit }), h('button', { class: 'btn btn-primary', type: 'button', onClick: save }, todayEntry ? 'Update' : 'Log')),
    h('p', { class: 'small muted', text: 'Best compared like for like: same scale, on waking, after the bathroom, before eating or drinking.' }),
    h('button', { class: 'btn btn-ghost btn-small', type: 'button', onClick: () => ctx.update((s) => { s.prefs.weighing.display = trendOnly ? 'full' : 'trendOnly'; }) },
      trendOnly ? 'Show single readings too' : 'Show the trend only'));
}

function chartCard(ctx, d) {
  const state = ctx.state;
  const today = ctx.today();
  const unit = fmt.weightUnit(state);
  if (d.series.length < 2) return null;
  const first = d.series[0].date;
  const spanAll = diffDays(first, today) + 1;
  const range = ui.range === 0 ? spanAll : Math.min(ui.range, Math.max(14, spanAll));
  const from = addDays(today, -(range - 1));
  const pts = chartPoints(d.series, today, range).map((p) => ({ date: p.date, value: round(weightOut(p.kg, unit), 1), trend: round(weightOut(p.trend, unit), 2) }));
  // No goal line and no forecast in any state where the app runs no deficit or shows no weight goal (S23, D4).
  const weightGoals = d.safety.allow.deficit !== false && d.safety.allow.weightTargets !== false;
  const goal = weightGoals && Number.isFinite(state.goal.targetWeightKg) ? round(weightOut(state.goal.targetWeightKg, unit), 1) : null;
  const lo = pts.length ? pts[0] : null;
  const hi = pts.length ? pts[pts.length - 1] : null;
  const chart = trendChart({
    points: pts, from: pts.length ? (pts[0].date < from ? pts[0].date : from) : from, to: today, goal, unit, showDots: weightDisplay(ctx, d) !== 'trendOnly',
    label: lo && hi ? `Weight trend from ${lo.trend} ${unit} on ${fmt.dayLong(lo.date)} to ${hi.trend} ${unit} on ${fmt.dayLong(hi.date)}.` : 'Weight trend',
  });
  const next = weightGoals && d.rate.ok && d.latestWeight ? forecast(d.latestWeight.trend, d.rate.kgPerWeek, 4) : null;
  return card({ title: 'Trend' },
    segmented({ label: 'Chart range', small: true, options: [{ label: '30 days', value: 30 }, { label: '90 days', value: 90 }, { label: 'All', value: 0 }], value: ui.range, onChange: (v) => { ui.range = v; ctx.refresh({ force: true }); } }),
    chart || h('p', { class: 'muted', text: 'Two or more weigh-ins in this range will draw the trend.' }),
    h('p', { class: 'small muted', text: `Line: your trend. Dots: single readings.${goal !== null ? ' Dashed line: your goal.' : ''}` }),
    next && Math.abs(d.rate.kgPerWeek) >= 0.05 ? h('p', { class: 'muted', text: `If the current pace holds, about ${fmt.weight(state, next.lowKg)}–${fmt.weight(state, next.highKg)} in ${next.weeks} weeks. Forecasts further out than 8 weeks are not shown: loss slows as weight falls.` }) : null);
}

function energyCard(ctx, d) {
  const state = ctx.state;
  if (d.safety.allow.targets === false || !fmt.numbersShown(state, d.safety)) return null;
  const t = d.tdee;
  if (!t.kcal) return card({ title: 'Your energy use' }, h('p', { class: 'muted', text: 'Add your weight, height and year of birth in More → Profile and the app will estimate how much energy you use.' }));
  const obs = t.observed;
  const today = ctx.today();
  const cover = weighInCoverage(state.weights, today, { weeks: 3 });
  const lines = [];
  if (t.source === 'formula') {
    lines.push(`About ${fmt.energy(state, t.kcal)} a day, from a formula (likely range ${fmt.energyNum(state, t.formula.low)}–${fmt.energy(state, t.formula.high)}).`);
    const need = [];
    if (obs.reasons.includes('logging')) need.push(`log food on at least ${Math.ceil(ENERGY.OBS_MIN_LOGGED_SHARE * obs.days)} of the last ${obs.days} days (you have ${obs.loggedDays})`);
    if (obs.reasons.includes('weighins')) need.push(`weigh in at least ${TREND.MIN_WEIGHINS_PER_WEEK} times a week`);
    if (obs.reasons.includes('settling')) need.push('let the first two weeks of this phase pass (early changes are mostly water)');
    if (obs.reasons.includes('trend') && !need.length) need.push('keep weighing in so there is a trend to read');
    if (t.suspect) lines.push('Your logged intake and your weight trend disagree by more than is plausible. Usually that is a logging gap (oils, drinks, weekends) or a scale change, so the formula is being kept for now.');
    else if (need.length) lines.push(`To replace the formula with your own numbers: ${need.join('; ')}.`);
  } else {
    lines.push(`About ${fmt.energy(state, t.kcal)} a day: ${Math.round(t.weight * 100)}% from your own data (logged intake ${fmt.energy(state, obs.meanIntake)} a day, trend ${fmt.weightDelta(state, obs.deltaKg)} over ${obs.days} days${obs.fromBaseline ? ', measured during your baseline weeks' : ''}), the rest from the formula.`);
    lines.push('This is measured in your own logging, so it stays right for you even if your entries run a little low.');
  }
  return card({ title: 'Your energy use' },
    lines.map((text) => h('p', { class: 'muted', text })),
    !cover.enough && state.weights.length ? h('p', { class: 'small muted', text: 'Tip: four or more weigh-ins a week make the trend trustworthy.' }) : null);
}

function consistencyCard(ctx, d) {
  const state = ctx.state;
  const today = ctx.today();
  const c = consistency(state.days, today);
  const weekStart = startOfWeek(today, 1);
  const dots = Array.from({ length: 7 }, (_, i) => { const date = addDays(weekStart, i); return date > today ? null : isLoggedDay(state.days[date]); });
  const showStreak = d.safety.allow.streaks !== false;
  const bars = intakeSeries(state.days, lastDays(today, 14));
  const target = d.targets.kcal;
  const showNumbers = fmt.numbersShown(state, d.safety);
  const anyFood = bars.some((b) => b.kcal > 0);
  const onDays = Number.isFinite(target) ? bars.filter((b) => b.logged && onTarget(b.kcal, target)).length : 0;
  return card({ title: 'Consistency' },
    weekDots(dots, `${c.thisWeek.loggedDays} of 7 days logged this week`),
    h('p', { text: `${c.thisWeek.loggedDays} ${c.thisWeek.loggedDays === 1 ? 'day' : 'days'} logged this week.${showStreak && c.weeks > 1 ? ` ${c.weeks} consistent weeks in a row.` : ''}` }),
    h('p', { class: 'muted small', text: `${c.last28.logged} of the last 28 days logged. Four or more days a week counts as consistent; a missed day never erases what you have built.` }),
    showNumbers && anyFood ? h('div', { class: 'stack' },
      dayBars({ bars: bars.map((b) => ({ date: b.date, value: state.profile.units.energy === 'kJ' ? Math.round(b.kcal * 4.184) : b.kcal, muted: !b.logged })), target: Number.isFinite(target) ? (state.profile.units.energy === 'kJ' ? target * 4.184 : target) : null, band: 0.1,
        label: `Calories for the last 14 days. ${onDays} logged days were within 10% of the target.` }),
      h('p', { class: 'small muted', text: `Last 14 days. Shaded band: within 10% of your target (${onDays} ${onDays === 1 ? 'day' : 'days'}). Pale bars: days not fully logged.` })) : null);
}

/**
 * The nutrition report: what the diary says over the last 7 or 30 days. It
 * describes and never grades; averages are over logged days only (J1), and
 * with numbers off it lists only the foods logged most often (J15).
 */
function reportCard(ctx, d) {
  const state = ctx.state;
  const today = ctx.today();
  if (state.prefs.trackingMode === 'habits') return null;
  const showNumbers = fmt.numbersShown(state, d.safety) && ['calories', 'macros', 'micros'].includes(state.prefs.trackingMode);
  const span = ui.reportSpan;
  const t = d.targets;
  const r = nutritionReport(state.days, lastDays(today, span), { mealNames: state.prefs.meals.names, targets: showNumbers ? t : null });
  const pick = segmented({ label: 'Report range', small: true, options: REPORT.SPANS.map((n) => ({ label: `${n} days`, value: n })), value: span, onChange: (v) => { ui.reportSpan = v; ctx.refresh({ force: true }); } });
  const foodList = (rows, sub) => h('ol', { class: 'plain-list report-list' }, rows.map((f) => h('li', {}, h('span', { class: 'grow', text: f.name }), h('span', { class: 'muted small num', text: sub(f) }))));
  const often = (f) => `${f.days} ${f.days === 1 ? 'day' : 'days'}`;
  if (!showNumbers) {
    if (!r.regulars.length) return null;
    return card({ title: 'Nutrition report', iconName: 'progress' }, pick,
      h('p', { class: 'field-label', text: 'Foods you log most often' }),
      foodList(r.regulars, often),
      h('p', { class: 'small muted', text: 'Regular foods are what make logging quick: they sit at the top of the Add screen.' }));
  }
  if (!r.loggedDays) {
    return card({ title: 'Nutrition report', iconName: 'progress' }, pick,
      h('p', { class: 'muted', text: `No fully logged days in the last ${span}. Once a day has two or more meals logged, its averages show here.` }));
  }
  const m = r.mean;
  const macros = state.prefs.trackingMode !== 'calories';
  const rows = [
    bar({ label: 'Calories', value: m.kcal, max: t.kcal || m.kcal, valueText: Number.isFinite(t.kcal) ? `${fmt.energy(state, m.kcal)} of ${fmt.energy(state, t.kcal)}` : fmt.energy(state, m.kcal) }),
    bar({ label: 'Protein', tone: 'protein', floor: true, value: m.protein, max: t.proteinG || m.protein, valueText: Number.isFinite(t.proteinG) ? `${fmt.grams(m.protein)} of ${fmt.grams(t.proteinG)}` : fmt.grams(m.protein) }),
    macros ? bar({ label: 'Carbohydrate', tone: 'carbs', value: m.carbs, max: t.carbsG || m.carbs, valueText: Number.isFinite(t.carbsG) ? `${fmt.grams(m.carbs)} of ${fmt.grams(t.carbsG)}` : fmt.grams(m.carbs) }) : null,
    macros ? bar({ label: 'Fat', tone: 'fat', value: m.fat, max: t.fatG || m.fat, valueText: Number.isFinite(t.fatG) ? `${fmt.grams(m.fat)} of ${fmt.grams(t.fatG)}` : fmt.grams(m.fat) }) : null,
    macros && Number.isFinite(t.fiberG) ? bar({ label: 'Fiber', tone: 'fiber', floor: true, value: m.fiber, max: t.fiberG, valueText: `${fmt.grams(m.fiber)} of ${fmt.grams(t.fiberG)}` }) : null,
  ];
  const facts = [];
  if (Number.isFinite(t.kcal)) facts.push(`${r.onTargetDays} of ${r.loggedDays} logged ${r.loggedDays === 1 ? 'day' : 'days'} within 10% of your calorie target`);
  if (Number.isFinite(t.proteinG)) facts.push(`protein reached on ${r.proteinMetDays}`);
  return card({ title: 'Nutrition report', iconName: 'progress' }, pick,
    h('p', { class: 'muted small', text: `Daily averages over the ${r.loggedDays} logged ${r.loggedDays === 1 ? 'day' : 'days'} of the last ${r.days}. Days without a full log are left out, not counted as zero.` }),
    h('div', {}, rows),
    r.split ? h('div', { class: 'stat-row', role: 'group', 'aria-label': 'Where your calories come from' },
      [['Protein', r.split.protein], ['Carbs', r.split.carbs], ['Fat', r.split.fat], r.split.alcohol ? ['Alcohol', r.split.alcohol] : null].filter(Boolean)
        .map(([label, pct]) => h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: `${pct}%` }), h('span', { class: 'stat-label', text: label })))) : null,
    facts.length ? h('p', { class: 'small muted', text: `${facts.join('; ')}.`.replace(/^./, (c) => c.toUpperCase()) }) : null,
    r.meals.length > 1 ? [h('p', { class: 'field-label', text: 'By meal' }),
      h('div', {}, r.meals.map((x) => bar({ label: x.meal, value: x.share, max: 100, floor: true, valueText: `${fmt.energy(state, x.kcal)} · ${x.share}%` })))] : null,
    r.topFoods.length ? [h('p', { class: 'field-label', text: 'Where most of your calories come from' }),
      foodList(r.topFoods, (f) => `${f.share}% · ${often(f)}`)] : null,
    r.proteinFoods.length ? [h('p', { class: 'field-label', text: 'Your main protein foods' }),
      foodList(r.proteinFoods, (f) => `${f.share}% · ${often(f)}`)] : null,
    h('p', { class: 'small muted', text: 'This describes what you logged. Your plan is judged on your weight trend, not on these figures.' }));
}

/** Notes written on Today, newest first: a short journal of how the days went. */
function notesCard(ctx) {
  const today = ctx.today();
  const notes = notedDays(ctx.state.days, { limit: 60 });
  if (!notes.length) return null;
  const open = () => openSheet({ title: 'Your notes', content: h('div', { class: 'stack' }, notes.map((n) => h('div', { class: 'note-row' },
    h('a', { class: 'field-label', href: `#/today/${n.date}`, text: fmt.dayLabel(n.date, today, { long: true }) }), h('p', { class: 'note-text', text: n.note })))) });
  return card({ title: 'Notes', iconName: 'book', action: notes.length > 3 ? { label: `All ${notes.length}`, run: open } : null },
    notes.slice(0, 3).map((n) => h('div', { class: 'note-row' },
      h('a', { class: 'field-label', href: `#/today/${n.date}`, text: fmt.dayLabel(n.date, today, { long: true }) }), h('p', { class: 'note-text', text: n.note }))));
}

function render(ctx) {
  const d = ctx.derived();
  const state = ctx.state;
  const today = ctx.today();
  const weightOk = d.safety.allow.weighIn !== false && d.safety.allow.charts !== false && state.prefs.weighing.frequency !== 'off';
  const gap = weighInGap(state.weights, today);
  return h('div', { class: 'stack', dataset: { screen: 'progress' } },
    weightOk && gap.rebaseline ? banner({ tone: 'info', title: 'Welcome back', text: 'It has been a while since your last weigh-in, so the trend starts fresh from here. No catching up needed.' }) : null,
    weightOk ? weightCard(ctx, d) : banner({ tone: 'info', text: 'Weight tracking is switched off. Consistency and habits are what count here.' }),
    weightOk ? chartCard(ctx, d) : null,
    bodyCard(ctx, d),
    planTimelineCard(ctx, d),
    consistencyCard(ctx, d),
    reportCard(ctx, d),
    notesCard(ctx),
    weightOk ? energyCard(ctx, d) : null);
}

export function register(define) {
  define('/progress/:tab?', { title: 'Progress', tab: 'progress', render });
}
