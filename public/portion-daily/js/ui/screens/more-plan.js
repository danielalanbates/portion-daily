// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — More → You and your plan: profile, goal and pace, targets,
// health check. The user chooses inside the ranges the rules allow; the
// engine clamps everything else (docs/portion-daily/SCIENCE.md, rule K1).

import { h, card, banner, field, segmented, switchRow, stepper, toast, listRow } from '../dom.js';
import { weightIn, weightOut, lengthIn, cmToFtIn, ftInToCm, round, energyIn, energyOut, volumeIn, volumeOut } from '../../engine/units.js';
import { ACTIVITY_LEVELS } from '../../engine/energy.js';
import { DIET_STYLES, lossRate, gainRate, recompEligible } from '../../engine/targets.js';
import { minGoalKg, ageOf } from '../../engine/safety.js';
import { isDayKey, addDays } from '../../core/dates.js';
import { shapeOff, SHAPE_OFF_TEXT, weekRows, tidyShape, refeedDays, WEEK } from '../../engine/week.js';
import { setHoliday, endHoliday, holidayStatus, tick } from '../../engine/keeper.js';
import { health } from './more-health.js';
import * as fmt from '../fmt.js';
import { accountSummary } from '../account-summary.js';

const GOALS = [
  { id: 'lose', label: 'Lose fat' }, { id: 'maintain', label: 'Maintain' }, { id: 'gain', label: 'Build muscle' },
  { id: 'recomp', label: 'Recomposition' }, { id: 'habits', label: 'Habits only' },
];

/** A text input that saves on change (not on every keystroke), with validation. */
function saveInput({ value, inputmode = 'decimal', placeholder = '', ariaLabel = null, onSave }) {
  const el = h('input', { class: 'input', type: 'text', inputmode, value: value ?? '', placeholder, 'aria-label': ariaLabel, autocomplete: 'off' });
  el.addEventListener('change', () => {
    const ok = onSave(el.value.trim().replace(',', '.'));
    if (ok === false) { el.value = value ?? ''; }
  });
  return el;
}

function profile(ctx) {
  const state = ctx.state;
  const p = state.profile;
  const u = p.units;
  const set = (fn) => ctx.update((s) => fn(s.profile));
  const ftIn = p.heightCm ? cmToFtIn(p.heightCm) : { ft: '', in: '' };
  return h('div', { class: 'stack' },
    accountSummary(ctx),
    card({ title: 'Units' },
      field({ label: 'Weight', inline: true }, segmented({ label: 'Weight unit', small: true, options: [{ label: 'lb', value: 'lb' }, { label: 'kg', value: 'kg' }], value: u.weight, onChange: (v) => set((x) => { x.units.weight = v; }) })),
      field({ label: 'Height', inline: true }, segmented({ label: 'Height unit', small: true, options: [{ label: 'ft, in', value: 'in' }, { label: 'cm', value: 'cm' }], value: u.height, onChange: (v) => set((x) => { x.units.height = v; }) })),
      field({ label: 'Energy', inline: true }, segmented({ label: 'Energy unit', small: true, options: [{ label: 'kcal', value: 'kcal' }, { label: 'kJ', value: 'kJ' }], value: u.energy, onChange: (v) => set((x) => { x.units.energy = v; }) })),
      field({ label: 'Drinks', inline: true }, segmented({ label: 'Volume unit', small: true, options: [{ label: 'fl oz', value: 'floz' }, { label: 'ml', value: 'ml' }], value: u.volume, onChange: (v) => set((x) => { x.units.volume = v; }) }))),
    card({ title: 'About you' },
      field({ label: 'Name (optional)', hint: 'Only used by your coach to greet you.' }, saveInput({ value: p.name, inputmode: 'text', onSave: (v) => { set((x) => { x.name = v.slice(0, 40); }); } })),
      u.height === 'cm'
        ? field({ label: 'Height (cm)' }, saveInput({ value: p.heightCm ? String(Math.round(p.heightCm)) : '', inputmode: 'numeric', onSave: (v) => { const cm = lengthIn(v, 'cm'); if (!(cm > 90 && cm < 250)) { toast('That height does not look right.'); return false; } set((x) => { x.heightCm = cm; }); return true; } }))
        : h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'Height' }), h('div', { class: 'input-row' },
            saveInput({ value: String(ftIn.ft), inputmode: 'numeric', ariaLabel: 'Height, feet', onSave: (v) => { const cm = ftInToCm(v, ftIn.in || 0); if (!(cm > 90 && cm < 250)) { toast('That height does not look right.'); return false; } set((x) => { x.heightCm = cm; }); return true; } }), h('span', { class: 'input-unit', text: 'ft' }),
            saveInput({ value: String(ftIn.in), inputmode: 'numeric', ariaLabel: 'Height, inches', onSave: (v) => { const cm = ftInToCm(ftIn.ft || 0, v); if (!(cm > 90 && cm < 250)) { toast('That height does not look right.'); return false; } set((x) => { x.heightCm = cm; }); return true; } }), h('span', { class: 'input-unit', text: 'in' }))),
      field({ label: 'Date of birth', hint: p.screen.minorLocked ? 'This cannot be changed here. Email help@batesai.org if it is wrong.' : '' }, (() => {
        const el = h('input', { class: 'input', type: 'date', value: p.birthDate || '', max: ctx.today(), disabled: !!p.screen.minorLocked });
        el.addEventListener('change', () => {
          const age = isDayKey(el.value) ? ageOf({ birthDate: el.value }, ctx.today()) : null;
          if (age === null || age < 0 || age > 110) { toast('Check your date of birth.'); el.value = p.birthDate || ''; return; }
          set((x) => { x.birthDate = el.value; x.birthYear = Number(el.value.slice(0, 4)); if (age < 18) x.screen.minorLocked = true; });
        });
        return el;
      })()),
      h('div', { class: 'field' }, h('p', { class: 'field-label', text: 'Sex (for the energy equation only)' }),
        segmented({ label: 'Sex', options: [{ label: 'Female', value: 'female' }, { label: 'Male', value: 'male' }, { label: 'Skip', value: null }], value: p.sex, onChange: (v) => set((x) => { x.sex = v; }) })),
      field({ label: 'Body fat %, if measured (optional)', hint: 'From a scan, callipers or a body-composition scale. Leave empty rather than guess.' },
        saveInput({ value: Number.isFinite(p.bodyFatPct) ? String(p.bodyFatPct) : '', onSave: (v) => { if (v === '') { set((x) => { x.bodyFatPct = null; }); return true; } const n = Number(v); if (!(n >= 3 && n <= 70)) { toast('Body fat is usually between 5 and 50%.'); return false; } set((x) => { x.bodyFatPct = n; }); return true; } })),
      switchRow({ label: 'I track a menstrual cycle', hint: 'The app compares four weeks apart, so cycle water weight is not mistaken for a stall.', checked: !!p.cycle, onChange: (v) => set((x) => { x.cycle = v; }) })),
    card({ title: 'Activity' },
      h('div', { role: 'radiogroup', 'aria-label': 'A typical day' }, ACTIVITY_LEVELS.map((a) => h('button', { class: 'choice', type: 'button', role: 'radio', 'aria-checked': String(p.activity === a.id), onClick: () => set((x) => { x.activity = a.id; }) },
        h('span', { class: 'grow' }, h('span', { class: 'choice-title', text: a.label }), h('span', { class: 'choice-sub', text: a.hint }))))),
      switchRow({ label: 'I do strength training', hint: 'Weights, machines, bands or bodyweight, most weeks', checked: !!p.resistanceTraining, onChange: (v) => set((x) => { x.resistanceTraining = v; if (v && !x.trainingDaysPerWeek) x.trainingDaysPerWeek = 3; }) }),
      p.resistanceTraining ? h('div', { class: 'stack' },
        field({ label: 'Sessions a week', inline: true }, stepper({ label: 'Sessions a week', value: p.trainingDaysPerWeek || 3, min: 1, max: 14, onChange: (v) => set((x) => { x.trainingDaysPerWeek = v; }) })),
        field({ label: 'Hours of training a week', inline: true }, stepper({ label: 'Training hours a week', value: p.trainingHoursPerWeek || 0, min: 0, max: 30, onChange: (v) => set((x) => { x.trainingHoursPerWeek = v; }) })),
        field({ label: 'Years of consistent training', inline: true }, stepper({ label: 'Years of training', value: Math.round(p.trainingYears || 0), min: 0, max: 50, onChange: (v) => set((x) => { x.trainingYears = v; }) }))) : null));
}

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

/**
 * The shape of the week (rules I1, G5): even days by default; one to three
 * higher days, or two refeed days for strength-trained users in a loss phase.
 * The engine holds every day inside its limits; this card only records the choice.
 */
function weekCard(ctx, d) {
  const state = ctx.state;
  const c = tidyShape(state.plan.cycling);
  const mode = !c.enabled ? 'even' : c.kind;
  const kindArgs = { safety: d.safety, phaseKind: d.plan.effectiveKind || d.phaseKind, profile: state.profile, mode: d.plan.mode, holiday: d.holiday };
  const flexOff = shapeOff({ ...kindArgs, kind: 'flex' });
  const refeedOff = shapeOff({ ...kindArgs, kind: 'refeed' });
  if (flexOff === 'numbersOff') return null;   // no daily numbers: nothing to shape, and nothing to explain here
  const set = (fn) => ctx.update((s) => { const next = tidyShape(s.plan.cycling); fn(next); s.plan.cycling = tidyShape(next); });
  const options = [{ label: 'Even days', value: 'even' }, { label: 'Higher days', value: 'flex' }];
  if (!refeedOff || mode === 'refeed') options.push({ label: 'Refeed days', value: 'refeed' });
  const off = mode === 'flex' ? flexOff : mode === 'refeed' ? refeedOff : null;
  const shape = d.shape;
  const rows = shape ? weekRows(d.targets, shape) : [];
  const limitText = {
    share: 'At most 15% of the week can be moved between days, so the higher days are held there.',
    floor: 'The other days may not go under the minimum the app plans for, so the higher days are held there.',
    cap: 'The other days may not sit further below the energy you use than the app allows, so the higher days are held there.',
    energyUse: 'In a loss phase no day goes above the energy you use, so the higher days stop there.',
  };
  return card({ title: 'Shape of your week', iconName: 'calendar' },
    h('p', { class: 'muted small', text: 'Every day has the same target unless you choose otherwise. An uneven week is a matter of taste: the week\'s total is the same, and so is the result.' }),
    segmented({ label: 'Shape of the week', options, value: mode, onChange: (v) => set((x) => {
      x.enabled = v !== 'even';
      if (v === 'refeed') { x.kind = 'refeed'; x.highDays = refeedDays(x.highDays.length ? x.highDays[0] : 6); }
      if (v === 'flex') { x.kind = 'flex'; if (!x.highDays.length) x.highDays = [6]; if (!(x.highDeltaKcal > 0)) x.highDeltaKcal = 200; }
    }) }),
    mode === 'flex' ? h('div', { class: 'field' },
      h('p', { class: 'field-label', text: 'Higher days (up to three)' }),
      h('div', { class: 'chips', role: 'group', 'aria-label': 'Higher days' }, DAY_ORDER.map((wd) => h('button', { class: 'chip-btn', type: 'button', 'aria-pressed': String(c.highDays.includes(wd)), 'aria-label': `${DAY_SHORT[wd]}, higher day`, text: DAY_SHORT[wd],
        onClick: () => {
          if (!c.highDays.includes(wd) && c.highDays.length >= WEEK.HIGH_DAYS_MAX) { toast('Up to three higher days. Take one off first.'); return; }
          if (c.highDays.includes(wd) && c.highDays.length === 1) { toast('Choose "Even days" to have no higher day.'); return; }
          set((x) => { x.highDays = x.highDays.includes(wd) ? x.highDays.filter((n) => n !== wd) : [...x.highDays, wd]; });
        } }))),
      h('p', { class: 'field-label', text: 'Extra on each higher day' }),
      segmented({ label: 'Extra on each higher day', small: true, options: WEEK.CHOICES_KCAL.map((k) => ({ label: `+${fmt.energyNum(state, k)}`, value: k })), value: c.highDeltaKcal, onChange: (v) => set((x) => { x.highDeltaKcal = v; }) }),
      h('p', { class: 'field-hint', text: `In ${fmt.energyUnit(state)}. The other days are lowered so the week adds up to the same total.` })) : null,
    mode === 'refeed' ? h('div', { class: 'field' },
      h('p', { class: 'field-label', text: 'The two refeed days start on' }),
      h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'First refeed day' }, DAY_ORDER.map((wd) => h('button', { class: 'chip-btn', type: 'button', role: 'radio', 'aria-checked': String(c.highDays[0] === wd), 'aria-pressed': String(c.highDays[0] === wd), text: DAY_SHORT[wd],
        onClick: () => set((x) => { x.highDays = refeedDays(wd); }) }))),
      h('p', { class: 'field-hint', text: 'Two days in a row at, or toward, the energy you use, with the extra as carbohydrate. The other five days carry the week\'s deficit. Planned and logged like any other day.' })) : null,
    off ? banner({ tone: 'info', text: SHAPE_OFF_TEXT[off] }) : null,
    mode !== 'even' && !off && !shape ? banner({ tone: 'info', text: 'There is no room to move energy between days right now (your target is at, or close to, a limit the app keeps for every day), so the days stay even.' }) : null,
    shape ? h('div', { class: 'stack' },
      h('ul', { class: 'plain-list', 'aria-label': 'Your week' }, rows.map((r) => h('li', { class: 'row', 'data-high': String(r.high) },
        h('span', { class: 'grow', text: r.name }), r.high ? h('span', { class: 'badge', text: shape.kind === 'refeed' ? 'Refeed' : 'Higher' }) : null, h('strong', { text: fmt.energy(state, r.kcal) })))),
      h('p', { class: 'small muted', text: `Weekly average: ${fmt.energy(state, d.targets.kcal)} a day, unchanged. Protein is the same every day.` }),
      shape.limitedBy ? h('p', { class: 'small muted', text: limitText[shape.limitedBy] }) : null) : null);
}

/** A holiday at maintenance (rule B7): set the dates; the plan holds at energy use and resumes afterwards. */
function holidayCard(ctx, d) {
  const state = ctx.state;
  const today = ctx.today();
  const status = holidayStatus(state, today);
  const shown = fmt.numbersShown(state, d.safety);
  const span = (a, b) => (a === b ? fmt.dayLong(a) : `${fmt.dayLong(a)} to ${fmt.dayLong(b)}`);
  if (status) {
    return card({ title: 'Holiday or time away', iconName: 'calendar' },
      banner({ tone: 'ok', title: status.active ? 'Holiday at maintenance' : 'Holiday set', text: status.active
        ? `${span(status.start, status.end)}. ${status.daysLeft} ${status.daysLeft === 1 ? 'day' : 'days'} left${shown && Number.isFinite(d.targets.kcal) ? `, at about ${fmt.energy(state, d.targets.kcal)} a day` : ''}. Your plan resumes afterwards where it left off.`
        : `${span(status.start, status.end)}, starting in ${status.daysUntil} ${status.daysUntil === 1 ? 'day' : 'days'}. Until then nothing changes.` }),
      h('button', { class: 'btn btn-secondary', type: 'button', text: status.active ? 'End the holiday now' : 'Cancel this holiday',
        onClick: () => { ctx.update((s) => { endHoliday(s, today); tick(s, today); }); toast(status.active ? 'Holiday ended. Your plan picks up where it left off.' : 'Holiday cancelled.'); } }));
  }
  const start = h('input', { class: 'input', type: 'date', value: today, min: today, 'aria-label': 'First day' });
  const end = h('input', { class: 'input', type: 'date', value: addDays(today, 6), min: today, 'aria-label': 'Last day' });
  const WHY = { dates: 'Choose both dates.', order: 'The last day is before the first day.', past: 'Those dates are already over.', long: 'A holiday here is up to four weeks. For longer, switch your goal to Maintain.' };
  return card({ title: 'Holiday or time away', iconName: 'calendar' },
    h('p', { class: 'muted small', text: 'Going away, or a stretch of celebrations? Set the dates and the app holds you at maintenance for them, then picks your plan up where it left off and checks in two weeks later. Nothing needs paying back afterwards.' }),
    h('div', { class: 'input-row' }, field({ label: 'First day' }, start), field({ label: 'Last day' }, end)),
    h('button', { class: 'btn btn-secondary', type: 'button', text: 'Set holiday',
      onClick: () => {
        let res = null;
        ctx.update((s) => { res = setHoliday(s, today, { start: start.value, end: end.value }); if (res.ok) tick(s, today); });
        toast(res && res.ok ? `Holiday set: ${res.days} ${res.days === 1 ? 'day' : 'days'} at maintenance.` : WHY[(res && res.reason) || 'dates']);
      } }));
}

function goal(ctx) {
  const state = ctx.state;
  const d = ctx.derived();
  const g = state.goal;
  const unit = fmt.weightUnit(state);
  const kg = d.kg;
  const set = (fn) => ctx.update((s) => fn(s.goal));
  const rate = g.type === 'lose' && kg ? lossRate(state.profile, kg, d.safety, g.ratePctPerWeek) : g.type === 'gain' ? gainRate(state.profile, g.ratePctPerWeek) : null;
  const min = minGoalKg(state.profile.heightCm);
  const rateOptions = rate ? [...new Set([rate.min, rate.default, (rate.min + rate.max) / 2, rate.max].map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b) : [];
  const recomp = kg ? recompEligible(state.profile, kg) : { eligible: true };
  return h('div', { class: 'stack' },
    card({ title: 'What you are working on' },
      h('div', { role: 'radiogroup', 'aria-label': 'Goal' }, GOALS.map((o) => h('button', { class: 'choice', type: 'button', role: 'radio', 'aria-checked': String(g.type === o.id), onClick: () => set((x) => { x.type = o.id; x.ratePctPerWeek = null; }) }, h('span', { class: 'choice-title', text: o.label })))),
      g.type === 'recomp' && !recomp.eligible ? banner({ tone: 'info', text: 'Losing fat and gaining muscle at once works best for people new to lifting or carrying more body fat. A loss phase or a gain phase is likely to serve you better.' }) : null,
      g.type === 'gain' && !state.profile.resistanceTraining ? banner({ tone: 'info', text: 'Extra calories build muscle only alongside strength training. Until you train, the app holds you at maintenance.' }) : null),
    g.type === 'lose' || g.type === 'gain' ? card({ title: 'Goal weight and pace' },
      field({ label: `Goal weight (${unit}), optional`, hint: g.type === 'lose' && min ? `The lowest goal the app accepts for your height is ${round(weightOut(min, unit), 1)} ${unit}.` : '' },
        saveInput({ value: Number.isFinite(g.targetWeightKg) ? String(round(weightOut(g.targetWeightKg, unit), 1)) : '', onSave: (v) => {
          if (v === '') { set((x) => { x.targetWeightKg = null; }); return true; }
          const next = weightIn(v, unit);
          if (!(next > 25 && next < 350)) { toast('That weight does not look right.'); return false; }
          if (g.type === 'lose' && min && next < min) {
            // Repeated attempts to set a goal under the healthy range are one of the in-use risk signs (D6, S10).
            ctx.update((st) => { st.safetyFlags = [...(st.safetyFlags || []), { date: ctx.today(), code: 'lowGoalAttempt' }].slice(-60); });
            toast(`The lowest goal for your height is ${round(weightOut(min, unit), 1)} ${unit}.`);
            return false;
          }
          set((x) => { x.targetWeightKg = next; });
          return true;
        } })),
      rate && rateOptions.length > 1 ? h('div', { class: 'field' },
        h('p', { class: 'field-label', text: 'Pace, as % of body weight a week' }),
        segmented({ label: 'Pace', options: rateOptions.map((r) => ({ label: `${r}%`, value: r })), value: rateOptions.includes(rate.pct) ? rate.pct : rate.default, onChange: (v) => set((x) => { x.ratePctPerWeek = v; }) }),
        kg ? h('p', { class: 'field-hint', text: `${rate.pct}% is about ${fmt.weight(state, (rate.pct / 100) * kg, 1)} a week for you. Slower is easier to sustain and kinder to muscle.` }) : null) : null,
      rate && rateOptions.length === 1 ? h('p', { class: 'muted', text: `Pace: ${rate.pct}% of body weight a week (the only pace offered with your health details).` }) : null,
      rate ? rate.notes.map((n) => banner({ tone: 'info', text: n.text })) : null) : null,
    weekCard(ctx, d),
    g.type !== 'habits' ? holidayCard(ctx, d) : null,
    card({ title: 'Why it matters to you' },
      field({ label: 'In your own words', hint: 'Your coach brings this back when things get hard, and at the start of every maintenance phase.' },
        (() => { const el = h('textarea', { class: 'textarea', maxlength: '300', value: g.why || '' }); el.addEventListener('change', () => set((x) => { x.why = el.value.trim(); })); return el; })())));
}

function targets(ctx) {
  const state = ctx.state;
  const d = ctx.derived();
  const plan = d.plan;
  const t = plan.targets;
  const eu = fmt.energyUnit(state);
  const manual = state.plan.mode === 'manual';
  const allow = d.safety.allow;
  const blocks = [];

  if (allow.manualTargets === false) {
    return h('div', { class: 'stack' }, banner({ tone: 'info', title: 'Numbers are switched off', text: 'Targets are off because of your health check answers. The food diary and habits still work.' }),
      card({}, h('div', { class: 'list' }, listRow({ title: 'Health check', sub: 'Review your answers', iconName: 'heart', href: '#/more/health' }))));
  }

  blocks.push(card({ title: 'Who sets your targets' },
    segmented({ label: 'Target mode', options: [{ label: 'Portion Daily', value: 'auto' }, { label: 'My own numbers', value: 'manual' }], value: manual ? 'manual' : 'auto',
      onChange: (v) => ctx.update((s) => {
        s.plan.mode = v;
        if (v === 'manual' && !s.plan.manualTargets) s.plan.manualTargets = { kcal: t.kcal || 2000, proteinG: t.proteinG || 120, fatG: t.fatG || 65, carbsG: t.carbsG || 220, fiberG: null, waterMl: null, proteinIsFloor: true };
      }) }),
    h('p', { class: 'muted small', text: manual ? 'You set the numbers. The app still watches your trend and tells you what it sees.' : 'The app sets your numbers from the rules and adjusts them as your results come in.' })));

  if (manual) {
    const m = state.plan.manualTargets || {};
    const numField = (label, key, { toStore = (x) => x, toShow = (x) => x, min = 0, max = 100000 } = {}) => field({ label }, saveInput({
      value: Number.isFinite(m[key]) ? String(Math.round(toShow(m[key]))) : '', inputmode: 'numeric',
      onSave: (v) => { if (v === '' && key !== 'kcal') { ctx.update((s) => { s.plan.manualTargets[key] = null; }); return true; } const n = toStore(Number(v)); if (!(n >= min && n <= max)) { toast('That number does not look right.'); return false; } ctx.update((s) => { s.plan.manualTargets[key] = Math.round(n); }); return true; },
    }));
    blocks.push(card({ title: 'My numbers' },
      h('div', { class: 'grid-2' },
        numField(`Calories (${eu})`, 'kcal', { toStore: (x) => energyIn(x, eu), toShow: (x) => energyOut(x, eu), min: 800, max: 8000 }),
        numField('Protein (g)', 'proteinG', { max: 500 }),
        numField('Fat (g)', 'fatG', { max: 400 }),
        numField('Carbs (g)', 'carbsG', { max: 1000 }),
        numField('Fiber (g)', 'fiberG', { max: 120 })),
      plan.notes.map((n) => banner({ tone: 'info', text: n.text }))));
  } else if (plan.mode === 'auto') {
    blocks.push(card({ title: 'Today\'s targets' },
      h('div', { class: 'stat-row' },
        h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: fmt.energyNum(state, t.kcal) }), h('span', { class: 'stat-label', text: eu })),
        h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: `${t.proteinG} g` }), h('span', { class: 'stat-label', text: 'protein' })),
        h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: `${t.carbsG} g` }), h('span', { class: 'stat-label', text: 'carbs' })),
        h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: `${t.fatG} g` }), h('span', { class: 'stat-label', text: 'fat' }))),
      h('p', { class: 'muted small', text: `Rules: calories ${plan.because.kcal.join(', ')}; protein ${plan.because.proteinG.join(', ')}; fat and carbs ${[...new Set(plan.because.fatG)].join(', ')}.` }),
      plan.notes.map((n) => banner({ tone: 'info', text: n.text }))));

    if (!plan.protein.fixed && plan.protein.max > plan.protein.min) {
      blocks.push(card({ title: 'Protein' },
        field({ label: `Daily protein (${plan.protein.min}–${plan.protein.max} g)`, inline: true },
          stepper({ label: 'Daily protein', value: t.proteinG, min: plan.protein.min, max: plan.protein.max, step: 5, format: (v) => `${v} g`,
            onChange: (v) => ctx.update((s) => { s.plan.custom.proteinPerKg = Math.round((v / plan.protein.basisKg) * 100) / 100; }) })),
        h('p', { class: 'muted small', text: `The app suggests ${plan.protein.default} g. Anything in this range works; more is not better beyond it.` }),
        state.plan.custom.proteinPerKg !== null ? h('button', { class: 'btn btn-ghost btn-small', type: 'button', onClick: () => ctx.update((s) => { s.plan.custom.proteinPerKg = null; }) }, 'Use the suggested amount') : null));
    }

    const styles = DIET_STYLES.filter((s) => (allow.lowCarb !== false || !['lowCarb', 'keto'].includes(s.id)) && (allow.highProtein !== false || s.id !== 'highProtein'));
    blocks.push(card({ title: 'Eating pattern' },
      h('p', { class: 'muted small', text: 'A preference, not a prescription: at the same calories and protein, every pattern loses fat equally well. Pick what you can keep doing.' }),
      h('div', { role: 'radiogroup', 'aria-label': 'Eating pattern' }, styles.map((s) => h('button', { class: 'choice', type: 'button', role: 'radio', 'aria-checked': String(state.prefs.diet.style === s.id), onClick: () => ctx.update((st) => { st.prefs.diet.style = s.id; }) },
        h('span', { class: 'grow' }, h('span', { class: 'choice-title', text: s.label }), h('span', { class: 'choice-sub', text: s.hint }))))),
      state.prefs.diet.style === 'custom' ? field({ label: 'Fat, % of calories (20–35)', inline: true },
        stepper({ label: 'Fat percent', value: Math.round((plan.split.fatShare || 0.3) * 100), min: 15, max: 35, format: (v) => `${v}%`, onChange: (v) => ctx.update((s) => { s.plan.custom.fatPct = v; }) })) : null));
  } else {
    blocks.push(banner({ tone: 'info', text: plan.notes.map((n) => n.text).join(' ') || 'Add your details in Profile and the app will work out your targets.' }));
  }

  const vu = fmt.volumeUnit(state);
  const waterShown = Math.round(volumeOut(t.waterMl, vu));
  blocks.push(card({ title: 'Water' },
    field({ label: `Daily drink goal (${vu === 'floz' ? 'fl oz' : 'ml'})`, inline: true },
      stepper({ label: 'Water goal', value: waterShown, min: vu === 'floz' ? 34 : 1000, max: vu === 'floz' ? 135 : 4000, step: vu === 'floz' ? 4 : 100,
        onChange: (v) => ctx.update((s) => { s.plan.custom.waterMl = Math.round(volumeIn(v, vu)); }) })),
    h('p', { class: 'muted small', text: 'Optional. There is no universal requirement; thirst is a good guide.' })));
  return h('div', { class: 'stack' }, blocks);
}

export function planSections(ctx) {
  const d = ctx.derived();
  const state = ctx.state;
  return [
    { id: 'profile', group: 'You and your plan', title: 'Profile', sub: () => [state.profile.heightCm ? fmt.height(state, state.profile.heightCm) : null, d.kg ? fmt.weight(state, d.kg) : null].filter(Boolean).join(' · ') || 'Units, body details, activity', icon: 'user', render: profile },
    { id: 'goal', group: 'You and your plan', title: 'Goal and pace', sub: () => (GOALS.find((g) => g.id === state.goal.type) || GOALS[0]).label, icon: 'target', render: goal },
    { id: 'targets', group: 'You and your plan', title: 'Targets', sub: () => (Number.isFinite(d.targets.kcal) ? `${fmt.energy(state, d.targets.kcal)} · ${d.targets.proteinG} g protein` : 'Calories, protein, eating pattern'), icon: 'flame', render: targets },
    { id: 'health', group: 'You and your plan', title: 'Health check', sub: () => (d.safety.needs.screen ? 'Not answered yet' : d.safety.level === 'ok' ? 'No concerns' : 'Adjustments in place'), icon: 'heart', render: health },
  ];
}
