// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — body check-ins by choice (rules J19, J20, S24): the figures,
// who may use them, what is saved, and that none of it reaches a target.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { defaultState, normalize } from '../../public/portion-daily/js/core/schema.js';
import { BODY } from '../../public/portion-daily/js/engine/constants.js';
import * as B from '../../public/portion-daily/js/engine/body.js';
import * as S from '../../public/portion-daily/js/engine/safety.js';
import { deriveNow } from '../../public/portion-daily/js/engine/derive.js';
import { weeklyFacts } from '../../public/portion-daily/js/engine/keeper.js';
import { endTrigger } from '../../public/portion-daily/js/engine/phases.js';
import { exportBodyCSV } from '../../public/portion-daily/js/core/store.js';

const TODAY = '2026-12-15';
const NOW = new Date(2026, 11, 15, 12);

/** A screened adult of 30, outside the caution group. */
function person({ profile = {}, screen = {}, goal = {} } = {}) {
  const s = defaultState(NOW);
  Object.assign(s.profile, { sex: 'male', birthDate: '1996-06-15', birthYear: 1996, heightCm: 180, activity: 'moderate' }, profile);
  Object.assign(s.profile.screen, { answeredAt: '2026-12-01T00:00:00.000Z', scoff: [false, false, false, false, false] }, screen);
  Object.assign(s.goal, { type: 'lose' }, goal);
  return s;
}

test('waist to height, and the Relative Fat Mass equation as published', () => {
  assert.equal(B.waistToHeight(90, 180), 0.5);
  assert.equal(B.waistToHeight(88.9, 177.8), 0.5);
  assert.equal(B.waistToHeight(90, null), null);
  assert.equal(B.waistToHeight(30, 180), null, 'a waist under 40 cm is a typing slip');
  assert.equal(B.waistToHeight(260, 180), null);
  // 64 − 20 × (height ÷ waist) + 12 × (1 for women): Woolcott & Bergman 2018.
  assert.equal(B.relativeFatMass(0.5, 'male'), 24);
  assert.equal(B.relativeFatMass(0.5, 'female'), 36);
  assert.equal(B.relativeFatMass(0.625, 'male'), 32);
  assert.equal(B.relativeFatMass(0.5, null), null, 'no estimate without a sex');
  assert.equal(B.relativeFatMass(0.5, 'other'), null);
  assert.equal(B.relativeFatMass(0.3, 'male'), null, 'below the span the engine accepts for body fat');
  assert.equal(B.relativeFatMass(1.2, 'male'), null);
});

test('the estimate is always a range, wider for a photo, inside 3 to 70', () => {
  assert.deepEqual(B.bodyFatRange(0.5, 'male', 'tape'), { low: 20, high: 28 });
  assert.deepEqual(B.bodyFatRange(0.5, 'male', 'photo'), { low: 18, high: 30 });
  assert.deepEqual(B.bodyFatRange(0.5, 'female'), { low: 32, high: 40 });
  assert.equal(B.bodyFatRange(0.5, null), null);
  const lean = B.bodyFatRange(0.36, 'male', 'photo');   // 64 − 55.6 = 8.4
  assert.deepEqual(lean, { low: 3, high: 14 });
  assert.equal(BODY.RFM_RANGE_PHOTO > BODY.RFM_RANGE_TAPE, true);
});

test('marks on two photos give a waist as the ellipse through the two widths', () => {
  // A circle: width = depth = 0.25 of the height, so the waist is π × 0.25 of the height.
  const circle = B.waistFromMarks({ top: 100, bottom: 1100, left: 300, right: 550 }, { top: 0, bottom: 500, left: 200, right: 325 });
  assert.equal(circle.whtr, Math.round(Math.PI * 0.25 * 1000) / 1000);
  assert.deepEqual([circle.front, circle.side], [0.25, 0.25]);
  // The two photos may be at different scales, and the marks may be given in either order.
  const a = B.waistFromMarks({ top: 80, bottom: 940, left: 380, right: 560 }, { top: 80, bottom: 940, left: 410, right: 545 });
  const b = B.waistFromMarks({ top: 1880, bottom: 160, left: 1120, right: 760 }, { top: 40, bottom: 470, left: 272.5, right: 205 });
  assert.equal(a.whtr, 0.578);
  assert.equal(b.whtr, a.whtr);
  // Ramanujan's approximation against the exact perimeter of a 2:1 ellipse (semi-axes 1 and 0.5: 4.84422).
  assert.ok(Math.abs(B.ellipseCircumference(2, 1) - 4.84422) < 0.001);
  assert.equal(B.ellipseCircumference(0, 1), null);
  // Marks that cannot be a person are refused, and say which photo to look at.
  assert.deepEqual(B.waistFromMarks({ top: 5, bottom: 5, left: 1, right: 2 }, { top: 0, bottom: 10, left: 1, right: 2 }), { error: 'height' });
  assert.deepEqual(B.waistFromMarks({ top: 0, bottom: 1000, left: 100, right: 900 }, { top: 0, bottom: 1000, left: 400, right: 600 }), { error: 'front' });
  assert.deepEqual(B.waistFromMarks({ top: 0, bottom: 1000, left: 400, right: 600 }, { top: 0, bottom: 1000, left: 490, right: 510 }), { error: 'side' });
  assert.deepEqual(B.waistFromMarks({ top: 0, bottom: 1000, left: 400, right: 600 }, null), { error: 'height' });
  assert.deepEqual(B.waistFromMarks({ top: 0, bottom: 1000, left: 380, right: 620 }, { top: 0, bottom: 1000, left: NaN, right: 600 }), { error: 'height' });
});

test('a direction is named only across four weeks, like with like, and only past what the method can tell', () => {
  const rows = [
    { date: '2026-10-01', waistCm: 96 },
    { date: '2026-10-20', photoWhtr: 0.56 },
    { date: '2026-11-01', waistCm: 94.5 },
    { date: '2026-11-25', waistCm: 93 },
    { date: '2026-12-01', photoWhtr: 0.52 },
  ];
  // Tape: the newest against the latest reading at least 28 days older (Oct 1, not Nov 1).
  assert.deepEqual(B.waistDirection(rows, 'tape'), { key: 'down', kind: 'tape', from: '2026-10-01', to: '2026-11-25', days: 55, deltaCm: -3 });
  assert.deepEqual(B.waistDirection(rows, 'photo'), { key: 'down', kind: 'photo', from: '2026-10-20', to: '2026-12-01', days: 42, deltaWhtr: -0.04 });
  assert.equal(B.waistDirection(rows.slice(0, 3), 'photo'), null, 'one photo check-in is not a direction');
  assert.equal(B.waistDirection([{ date: '2026-11-01', waistCm: 94 }, { date: '2026-11-20', waistCm: 90 }], 'tape'), null, 'three weeks apart is too soon');
  assert.equal(B.waistDirection([{ date: '2026-10-01', waistCm: 94 }, { date: '2026-11-20', waistCm: 92.5 }], 'tape').key, 'same', '1.5 cm is inside what a tape can tell');
  assert.equal(B.waistDirection([{ date: '2026-10-01', waistCm: 94 }, { date: '2026-11-20', waistCm: 96 }], 'tape').key, 'up');
  assert.equal(B.waistDirection([{ date: '2026-10-01', photoWhtr: 0.52 }, { date: '2026-11-20', photoWhtr: 0.54 }], 'photo').key, 'same');
  // The next photo check-in opens three weeks after the last.
  assert.equal(B.nextPhotoDay(rows, '2026-12-15'), '2026-12-22');
  assert.equal(B.nextPhotoDay(rows, '2026-12-22'), null);
  assert.equal(B.nextPhotoDay([], '2026-12-15'), null);
});

test('saved rows: one a day, only values a person could have, and never a photo', () => {
  const s = person();
  B.putCheckin(s, '2026-12-01', { waistCm: 92 });
  B.putCheckin(s, '2026-12-01', { photoWhtr: 0.51 });
  B.putCheckin(s, '2026-11-01', { bodyFatPct: 22.5 });
  assert.deepEqual(s.body, [{ date: '2026-11-01', bodyFatPct: 22.5 }, { date: '2026-12-01', waistCm: 92, photoWhtr: 0.51 }]);
  B.putCheckin(s, '2026-12-01', { waistCm: null });
  B.putCheckin(s, '2026-11-01', { bodyFatPct: null });
  assert.deepEqual(s.body, [{ date: '2026-12-01', photoWhtr: 0.51 }], 'a row with nothing left is dropped');

  const dirty = normalize({ ...JSON.parse(JSON.stringify(person())), body: [
    { date: '2026-12-01', waistCm: '92.04', photoWhtr: 0.5123456, photo: 'data:image/jpeg;base64,AAAA', image: 'x', note: 'n' },
    { date: '2026-12-01', bodyFatPct: 21 },
    { date: 'yesterday', waistCm: 90 },
    { date: '2026-12-02', waistCm: 5, bodyFatPct: 99, photoWhtr: 3 },
    'junk', null,
  ], prefs: { ...person().prefs, body: { waist: 1, bodyFat: true, photo: 'yes', other: true } } }, NOW);
  assert.deepEqual(dirty.body, [{ date: '2026-12-01', waistCm: 92, photoWhtr: 0.512, bodyFatPct: 21 }]);
  assert.deepEqual(dirty.prefs.body, { waist: false, bodyFat: true, photo: false }, 'only a real true switches a check-in on');
  assert.deepEqual(normalize({ version: 2 }, NOW).body, []);
  assert.deepEqual(defaultState(NOW).prefs.body, { waist: false, bodyFat: false, photo: false }, 'all off until the person asks');

  // A waist an older diary kept on a weigh-in is read too; the check-in of the same day wins.
  const old = person();
  old.weights = [{ date: '2026-10-01', kg: 90, waistCm: 97 }, { date: '2026-12-01', kg: 88, waistCm: 95 }];
  old.body = [{ date: '2026-12-01', waistCm: 94 }];
  assert.deepEqual(B.bodyRows(old), [{ date: '2026-10-01', waistCm: 97 }, { date: '2026-12-01', waistCm: 94 }]);
  assert.equal(exportBodyCSV(old), 'date,waist_cm,body_fat_pct,photo_waist_to_height\n"2026-12-01","94","",""');
});

test('who may use them (S24): nobody under 18 or in ED-safe mode; no estimate or photo in the caution group', () => {
  const keys = (st, kg = 85) => { const a = S.evaluate(st, TODAY, kg).allow; return [a.bodyCheckins, a.bodyEstimate, a.bodyPhoto]; };
  assert.deepEqual(keys(person()), [true, true, true]);
  // under 18, a past eating disorder, an unknown age, pregnancy and the weeks after a birth: nothing
  assert.deepEqual(keys(person({ profile: { birthDate: '2010-01-01', birthYear: 2010 } })), [false, false, false]);
  assert.deepEqual(keys(person({ screen: { edHistory: true } })), [false, false, false]);
  assert.deepEqual(keys(person({ profile: { birthDate: null, birthYear: null } })), [false, false, false]);
  assert.deepEqual(keys(person({ profile: { sex: 'female' }, screen: { pregnant: true } })), [false, false, false]);
  assert.deepEqual(keys(person({ profile: { sex: 'female' }, screen: { postnatal8w: true } })), [false, false, false]);
  // the caution group (18 to 24, one SCOFF answer, a positive screen, health check not answered): a tape, no estimate, no photo
  assert.deepEqual(keys(person({ profile: { birthDate: '2004-01-01', birthYear: 2004 } })), [true, false, false]);
  assert.deepEqual(keys(person({ screen: { scoff: [true, false, false, false, false] } })), [true, false, false]);
  assert.deepEqual(keys(person({ screen: { scoff: [true, true, false, false, false] } })), [true, false, false]);
  assert.deepEqual(keys(person({ screen: { answeredAt: null } })), [true, false, false]);
  // a body-mass index under the app's floor of 20, or an active pause: the same
  assert.deepEqual(keys(person(), 62), [true, false, false]);
  assert.deepEqual(keys(person({ screen: { paused: { since: '2026-12-10', reasons: [] } } })), [true, false, false]);
  // breastfeeding is not a reason to hide a tape
  assert.equal(keys(person({ profile: { sex: 'female' }, screen: { breastfeeding: true } }))[0], true);
});

test('the card: the newer kind leads, rules switch parts off, and nothing is shown that was not asked for', () => {
  const s = person();
  const all = S.evaluate(s, TODAY, 85).allow;
  let sum = B.bodySummary(s, TODAY, all);
  assert.deepEqual([sum.on, sum.tracks, sum.lead, sum.whtr, sum.estimate], [true, { waist: false, bodyFat: false, photo: false }, null, null, null]);

  s.prefs.body = { waist: true, bodyFat: true, photo: true };
  s.body = [{ date: '2026-10-20', waistCm: 99 }, { date: '2026-11-20', photoWhtr: 0.55 }, { date: '2026-12-10', waistCm: 95.4, bodyFatPct: 24 }];
  sum = B.bodySummary(s, TODAY, all);
  assert.equal(sum.lead, 'tape');
  assert.equal(sum.whtr, 0.53);
  assert.deepEqual(sum.estimate, { low: 22, high: 30 });      // 64 − 20 ÷ 0.53 = 26.3, ± 4
  assert.equal(sum.underLine, false);
  assert.deepEqual(sum.measured, { date: '2026-12-10', pct: 24 });
  assert.equal(sum.direction.key, 'down');
  assert.equal(sum.direction.deltaCm, -3.6);
  assert.equal(sum.nextPhoto, null, 'the last photo check-in was more than three weeks ago');

  // A photo check-in after the tape leads, with the wider range; a check-in dated after today is not shown.
  s.body.push({ date: '2026-12-14', photoWhtr: 0.5 }, { date: '2026-12-30', waistCm: 80 });
  sum = B.bodySummary(s, TODAY, all);
  assert.deepEqual([sum.lead, sum.whtr, sum.estimate, sum.underLine], ['photo', 0.5, { low: 18, high: 30 }, false]);
  assert.equal(sum.nextPhoto, '2027-01-04');
  assert.equal(B.bodySummary({ ...s, body: [{ date: '2026-12-14', photoWhtr: 0.49 }] }, TODAY, all).underLine, true);

  // Caution group: the tape and the ratio stay, the estimate and the photo go.
  const young = S.evaluate(person({ profile: { birthDate: '2004-01-01', birthYear: 2004 } }), TODAY, 85).allow;
  sum = B.bodySummary(s, TODAY, young);
  assert.deepEqual([sum.lead, sum.estimate, sum.photo, sum.tracks.photo, sum.nextPhoto], ['tape', null, null, false, null]);
  assert.equal(sum.whtr, 0.53);
  // Under 18: nothing at all, whatever was saved before.
  const minor = S.evaluate(person({ profile: { birthDate: '2010-01-01', birthYear: 2010 } }), TODAY, 85).allow;
  sum = B.bodySummary(s, TODAY, minor);
  assert.deepEqual([sum.on, sum.rows, sum.lead, sum.whtr, sum.estimate, sum.measured], [false, [], null, null, null, null]);
  // What the card asks for when a figure is missing.
  const noSex = person({ profile: { sex: null } });
  noSex.body = [{ date: '2026-12-10', waistCm: 95.4 }];
  assert.equal(B.bodySummary(noSex, TODAY, all).needs, 'sex');
  const noHeight = person({ profile: { heightCm: null } });
  noHeight.body = [{ date: '2026-12-10', waistCm: 95.4 }];
  assert.equal(B.bodySummary(noHeight, TODAY, all).needs, 'height');
});

test('no check-in ever reaches a target; a growing waist can end a gain phase (G9)', () => {
  const s = person();
  for (let i = 0; i < 21; i++) s.weights.push({ date: `2026-11-${String(i + 5).padStart(2, '0')}`, kg: 90 - i * 0.05 });
  const before = deriveNow(s, TODAY);
  s.prefs.body = { waist: true, bodyFat: true, photo: true };
  s.body = [{ date: '2026-11-01', waistCm: 110, bodyFatPct: 35, photoWhtr: 0.7 }, { date: '2026-12-10', waistCm: 80, bodyFatPct: 12, photoWhtr: 0.4 }];
  const after = deriveNow(s, TODAY);
  assert.deepEqual(after.targets, before.targets);
  assert.deepEqual(after.dayTargets, before.dayTargets);
  assert.deepEqual(after.tdee, before.tdee);
  assert.equal(s.profile.bodyFatPct, null, 'a logged body fat does not become the plan\'s figure by itself');

  // The engine files that set targets never read the check-ins.
  for (const f of ['targets.js', 'energy.js', 'derive.js', 'review.js', 'safety.js']) {
    const src = readFileSync(new URL(`../../public/portion-daily/js/engine/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /state\.body|photoWhtr|body\.js/, `${f} must not read body check-ins`);
  }

  // G9: tape only, since the phase began, at least four weeks apart.
  const rows = [{ date: '2026-09-28', waistCm: 85 }, { date: '2026-10-20', photoWhtr: 0.5 }, { date: '2026-11-30', waistCm: 90.1 }];
  assert.equal(B.waistChangePct(rows, '2026-10-01', TODAY), 6);
  assert.equal(B.waistChangePct(rows, '2026-10-01', '2026-11-15'), null, 'only one tape reading by then');
  assert.equal(B.waistChangePct([{ date: '2026-11-20', waistCm: 85 }, { date: '2026-12-10', waistCm: 95 }], '2026-11-20', TODAY), null, 'under four weeks');
  assert.equal(B.waistChangePct([{ date: '2026-10-25', waistCm: 85 }, { date: '2026-12-10', waistCm: 88 }], '2026-10-01', TODAY), null, 'no reading near the start of the phase');
  const gain = person({ goal: { type: 'gain' } });
  gain.plan.phase = { id: 'p1', kind: 'gain', startDate: '2026-10-01', weeks: 16 };
  gain.body = rows;
  const facts = weeklyFacts(gain, TODAY, []);
  assert.equal(facts.waistChangePct, 6);
  assert.equal(endTrigger(gain.plan.phase, [], TODAY, { ...facts, goal: gain.goal }).code, 'waist');
  gain.body = [];
  assert.equal(weeklyFacts(gain, TODAY, []).waistChangePct, null, 'someone who logs no waist is never judged on one');
});

test('the photo screens keep the picture on the device: no network, no storage, no model', () => {
  const src = readFileSync(new URL('../../public/portion-daily/js/ui/body-photo.js', import.meta.url), 'utf8');
  const code = src.replace(/\/\/[^\n]*/g, '');
  assert.doesNotMatch(code, /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|core\/api\.js|localStorage|indexedDB|toDataURL|toBlob|download\(/);
  assert.match(code, /canvas\.width = 0/, 'the canvases are emptied when the sheet closes');
  assert.match(code, /putCheckin\(s, today, \{ photoWhtr: m\.whtr \}\)/, 'one number is saved');
  const card = readFileSync(new URL('../../public/portion-daily/js/ui/body.js', import.meta.url), 'utf8');
  assert.doesNotMatch(card, /well done|great|good job|congrat|keep it up|nice work/i, 'no praise for a smaller number (N13)');
});
