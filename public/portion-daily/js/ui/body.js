// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
//
// Portion Daily — body check-ins by choice (rules J19, J20, S24): the card on
// Progress and its sheets. A person may log a waist, a measured body fat or a
// photo check-in, or none of them. Every figure comes from engine/body.js;
// nothing here reaches a calorie or protein target, except a measured body
// fat the person asks the plan to use (the same field as More → You).
//
// Wording (rule N13): the card describes and never judges. "Down", "up" and
// "about the same" are the only words used for a change; no praise for a
// smaller number and no comment on what a body looks like.

import { h, card, field, toast, openSheet, confirmSheet, emptyState, switchRow, icon } from './dom.js';
import { lengthIn, lengthOut, round } from '../engine/units.js';
import { bodySummary, putCheckin } from '../engine/body.js';
import { BODY } from '../engine/constants.js';
import { openPhotoCheckin } from './body-photo.js';
import * as fmt from './fmt.js';

const lengthUnit = (state) => (state.profile.units.height === 'cm' ? 'cm' : 'in');
const waistText = (state, cm) => `${round(lengthOut(cm, lengthUnit(state)), 1)} ${lengthUnit(state)}`;
const ratioText = (r) => r.toFixed(2);
export const rangeText = (r) => `${r.low}–${r.high}%`;

/** The one line that says which way the waist has gone. Plain description only (N13). */
export function directionText(state, dir) {
  if (!dir) return 'A direction shows once two check-ins of the same kind are at least four weeks apart.';
  const since = `Since ${fmt.dayLong(dir.from)}`;
  if (dir.kind === 'photo') {
    if (dir.key === 'same') return `${since}: about the same. A photo check-in cannot tell a change smaller than ${BODY.WHTR_NOISE_PHOTO} in the ratio from how the marks were placed.`;
    return `${since}: your waist-to-height ratio is ${dir.key} ${Math.abs(dir.deltaWhtr).toFixed(2)}.`;
  }
  const unit = lengthUnit(state);
  if (dir.key === 'same') return `${since}: about the same. A tape cannot tell a change under ${round(lengthOut(BODY.WAIST_NOISE_CM, unit), 1)} ${unit} from how it was held.`;
  return `${since}: your waist is ${dir.key} ${round(lengthOut(Math.abs(dir.deltaCm), unit), 1)} ${unit}.`;
}

function waistSheet(ctx) {
  const state = ctx.state;
  const unit = lengthUnit(state);
  const today = ctx.today();
  const had = (state.body || []).find((b) => b.date === today);
  const error = h('p', { class: 'field-error', hidden: true, role: 'alert' });
  const input = h('input', { class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': `Waist (${unit})`, value: had && had.waistCm ? String(round(lengthOut(had.waistCm, unit), 1)) : '', placeholder: unit === 'in' ? '34.5' : '88' });
  const save = (close) => {
    const cm = lengthIn(String(input.value).replace(',', '.'), unit);
    if (!(cm >= BODY.WAIST_MIN_CM && cm <= BODY.WAIST_MAX_CM)) { error.textContent = `Enter your waist in ${unit}.`; error.hidden = false; input.focus(); return; }
    ctx.update((s) => { putCheckin(s, today, { waistCm: Math.round(cm * 10) / 10 }); });
    toast('Waist saved.');
    close(true);
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(sheet.close); } });
  const sheet = openSheet({
    title: 'Log your waist',
    content: h('div', { class: 'stack' },
      field({ label: `Waist today (${unit})` }, input, error),
      h('p', { class: 'small muted', text: 'Stand and breathe out normally. Run the tape around your bare waist just above the hip bones, level all the way round, snug but not pressing in.' }),
      h('p', { class: 'small muted', text: 'Same spot and same time of day each time. Every two to four weeks is plenty: a waist changes slowly.' })),
    actions: [
      { label: 'Cancel', kind: 'secondary', run: (close) => close(false) },
      { label: 'Save', kind: 'primary', run: save },
    ],
  });
}

function bodyFatSheet(ctx) {
  const state = ctx.state;
  const today = ctx.today();
  const had = (state.body || []).find((b) => b.date === today);
  const error = h('p', { class: 'field-error', hidden: true, role: 'alert' });
  const input = h('input', { class: 'input', type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': 'Body fat (%)', value: had && had.bodyFatPct ? String(had.bodyFatPct) : '', placeholder: '25' });
  let usePlan = false;
  const save = (close) => {
    const pct = Number(String(input.value).replace(',', '.'));
    if (!(pct >= BODY.BF_MIN && pct <= BODY.BF_MAX)) { error.textContent = `Enter a percentage between ${BODY.BF_MIN} and ${BODY.BF_MAX}.`; error.hidden = false; input.focus(); return; }
    const value = Math.round(pct * 10) / 10;
    ctx.update((s) => { putCheckin(s, today, { bodyFatPct: value }); if (usePlan) s.profile.bodyFatPct = value; });
    toast(usePlan ? 'Saved, and your plan now uses it.' : 'Body fat saved.');
    close(true);
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(sheet.close); } });
  const sheet = openSheet({
    title: 'Log a measured body fat',
    content: h('div', { class: 'stack' },
      field({ label: 'Body fat (%)', hint: 'From a scan, calipers or a body-composition scale. Home scales swing with how much water you hold, so compare like with like.' }, input, error),
      switchRow({ label: 'Use it in my plan', hint: 'Only for a scan or a careful caliper reading. It sharpens the protein and pace rules; you can change or clear it in More → You.', checked: false, onChange: (v) => { usePlan = v; } })),
    actions: [
      { label: 'Cancel', kind: 'secondary', run: (close) => close(false) },
      { label: 'Save', kind: 'primary', run: save },
    ],
  });
}

function historySheet(ctx, sum) {
  const state = ctx.state;
  const rows = [...sum.rows].reverse().slice(0, 120);
  const parts = (r) => [
    Number.isFinite(r.waistCm) ? `waist ${waistText(state, r.waistCm)}` : null,
    Number.isFinite(r.photoWhtr) ? `photo ratio ${ratioText(r.photoWhtr)}` : null,
    Number.isFinite(r.bodyFatPct) ? `body fat ${r.bodyFatPct}% (measured)` : null,
  ].filter(Boolean).join(' · ');
  const sheet = openSheet({
    title: 'Body check-ins',
    content: rows.length
      ? h('div', { class: 'list' }, rows.map((r) => h('div', { class: 'list-row' },
          h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: parts(r) }), h('span', { class: 'list-sub', text: fmt.dayLong(r.date) })),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': `Delete the check-in of ${fmt.dayLong(r.date)}`, onClick: async () => {
            if (!(await confirmSheet({ title: 'Delete this check-in?', message: `${parts(r)} on ${fmt.dayLong(r.date)}.`, confirmLabel: 'Delete', danger: true }))) return;
            ctx.update((s) => {
              s.body = (s.body || []).filter((b) => b.date !== r.date);
              // An older diary kept these on the weigh-in of the day: clear them there too, and keep the weight.
              for (const w of s.weights) if (w.date === r.date) { delete w.waistCm; delete w.bodyFatPct; }
            });
            sheet.close();
          } }, icon('trash', 20)))))
      : emptyState({ iconName: 'scale', title: 'No check-ins yet' }),
  });
}

/** What the figures are and how far to trust them (rules J19, J20). Opened from the card, so the card itself stays short. */
function aboutSheet(sum) {
  openSheet({
    title: 'About these numbers',
    content: h('div', { class: 'stack' },
      h('p', { text: `Waist ÷ height is your waist as a share of your height. A common public-health guide is a waist under half your height (${BODY.WHTR_LINE.toFixed(2)}).` }),
      sum.estimate ? h('p', { text: sum.lead === 'photo'
        ? `The body-fat range comes from the marks you placed on your photos and a published equation (Relative Fat Mass). This photo method has not been checked against a scan, so the range is wide: ${BODY.RFM_RANGE_PHOTO} points either side.`
        : `The body-fat range comes from your waist, height and sex through a published equation (Relative Fat Mass). For about two people in three it lands within ${BODY.RFM_RANGE_TAPE} points of a scan, which is why you see a range and not one figure.` }) : null,
      h('p', { text: 'For the same person measured the same way, the change over months is the useful part. A change is only named across check-ins at least four weeks apart, and only when it is larger than the method can tell.' }),
      h('p', { class: 'muted', text: 'None of this sets your calories or protein. Those come from your weight trend and food log, or from the formula when you do not weigh.' })),
    actions: [{ label: 'Close', kind: 'primary', run: (close) => close() }],
  });
}

/** The card on Progress. Null when the person tracks none of this and has no past check-ins, or a rule turns it off (S24). */
export function bodyCard(ctx, d) {
  const state = ctx.state;
  const today = ctx.today();
  const sum = bodySummary(state, today, d.safety.allow);
  if (!sum.on) return null;
  const any = sum.tracks.waist || sum.tracks.bodyFat || sum.tracks.photo;
  if (!any && !sum.rows.length) return null;

  const body = [];
  if (!sum.rows.length) {
    body.push(h('p', { class: 'muted', text: 'Nothing here is required and nothing here sets your targets. A check-in every few weeks is plenty.' }));
  } else {
    const stats = [
      sum.lead === 'tape' && sum.waist ? h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: waistText(state, sum.waist.cm) }), h('span', { class: 'stat-label', text: 'waist' })) : null,
      sum.whtr !== null ? h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: ratioText(sum.whtr) }), h('span', { class: 'stat-label', text: 'waist ÷ height' })) : null,
      sum.estimate ? h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: rangeText(sum.estimate) }), h('span', { class: 'stat-label', text: 'body fat, estimated' })) : null,
    ].filter(Boolean);
    if (stats.length) body.push(h('div', { class: 'stat-row', dataset: { body: sum.lead || '' } }, stats));
    if (sum.lead) {
      const when = sum.lead === 'tape' ? sum.waist.date : sum.photo.date;
      body.push(h('p', { class: 'small muted', text: `${sum.lead === 'photo' ? 'From your photo check-in' : 'From your tape'} of ${fmt.dayLong(when)}.` }));
      body.push(h('p', { class: 'small', dataset: { direction: sum.direction ? sum.direction.key : 'none' }, text: directionText(state, sum.direction) }));
    }
    if (sum.needs === 'height') body.push(h('p', { class: 'small muted', text: 'Add your height in More → You to see your waist-to-height ratio.' }));
    if (sum.needs === 'sex') body.push(h('p', { class: 'small muted', text: 'The body-fat estimate needs a sex of male or female, because the published equation differs between them. Without one, the ratio is still tracked.' }));
    if (sum.lead === 'photo') body.push(h('p', { class: 'small muted', text: 'Experimental: a rough tape measure from your own marks.' }));
    if (sum.measured) body.push(h('p', { class: 'small', text: `Measured body fat: ${sum.measured.pct}% (${fmt.dayLong(sum.measured.date)}).` }));
  }

  const buttons = [
    sum.tracks.waist ? h('button', { class: 'btn btn-secondary btn-small', type: 'button', onClick: () => waistSheet(ctx) }, 'Log waist') : null,
    sum.tracks.bodyFat ? h('button', { class: 'btn btn-secondary btn-small', type: 'button', onClick: () => bodyFatSheet(ctx) }, 'Log body fat') : null,
    sum.tracks.photo && !sum.nextPhoto ? h('button', { class: 'btn btn-secondary btn-small', type: 'button', onClick: () => openPhotoCheckin(ctx) }, 'Photo check-in') : null,
  ].filter(Boolean);
  if (buttons.length) body.push(h('div', { class: 'row row-wrap' }, buttons));
  if (sum.tracks.photo && sum.nextPhoto) body.push(h('p', { class: 'small muted', dataset: { nextPhoto: sum.nextPhoto }, text: `Next photo check-in from ${fmt.dayLong(sum.nextPhoto)}. Sooner than that, the marks vary more than a waist changes.` }));
  if (!any) body.push(h('p', { class: 'small muted', text: 'Check-ins are switched off. Turn one on in More → How you track.' }));
  if (sum.whtr !== null) body.push(h('button', { class: 'btn btn-ghost btn-small', type: 'button', onClick: () => aboutSheet(sum) }, 'About these numbers'));

  return card({ title: 'Body check-ins', iconName: 'scale', action: sum.rows.length ? { label: 'History', run: () => historySheet(ctx, sum) } : null }, body);
}
