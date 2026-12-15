// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — every setting is a setup answer (Daniel, Dec 13 2026:
// "The settings should only exist to modify question answers").
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { manualTargetsFrom } from '../../public/portion-daily/js/ui/screens/welcome.js';
import { MORE_LAYOUT, layoutSections } from '../../public/portion-daily/js/ui/screens/more.js';
import { paceToPct, pctToPace } from '../../public/portion-daily/js/ui/options.js';

const dir = new URL('../../public/portion-daily/js/ui/screens/', import.meta.url);
const read = (f) => readFileSync(new URL(f, dir), 'utf8');

test('setup pace maps onto the rule range', () => {
  const rate = { min: 0.25, default: 0.5, max: 1 };
  assert.equal(paceToPct('gentle', rate), 0.25);
  assert.equal(paceToPct('steady', rate), null);
  assert.equal(paceToPct('faster', rate), 1);
  assert.equal(paceToPct('faster', null), null);
  assert.equal(pctToPace(0.25, rate), 'gentle');
  assert.equal(pctToPace(null, rate), 'steady');
  assert.equal(pctToPace(1, rate), 'faster');
});

test('my own numbers from setup: fat at 30%, carbs fill the rest', () => {
  assert.deepEqual(manualTargetsFrom('2000', '150', 'kcal'), { kcal: 2000, proteinG: 150, fatG: 67, carbsG: 199, fiberG: null, waterMl: null, proteinIsFloor: true });
  assert.equal(manualTargetsFrom('8368', '', 'kJ').kcal, 2000);
  assert.equal(manualTargetsFrom('8368', '', 'kJ').proteinG, 125);
  assert.equal(manualTargetsFrom('500', '100', 'kcal'), null);
  assert.equal(manualTargetsFrom('', '', 'kcal'), null);
  const base = { kcal: 1800, proteinG: 140, fatG: 50, carbsG: 210, fiberG: 30, waterMl: null, proteinIsFloor: true };
  assert.deepEqual(manualTargetsFrom('1800', '140', 'kcal', base), base);
});

test('every More section is placed in the setup-mirroring layout', () => {
  const ids = [];
  for (const f of readdirSync(dir).filter((x) => /^more(-\w+)?\.js$/.test(x))) {
    for (const m of read(f).matchAll(/\{ id: '(\w+)', group:/g)) ids.push(m[1]);
  }
  const placed = MORE_LAYOUT.flatMap((g) => g.ids);
  for (const id of ids) assert.ok(placed.includes(id), `More section "${id}" is not in MORE_LAYOUT`);
  assert.equal(MORE_LAYOUT[0].group, 'Your setup answers');
  const laid = layoutSections([{ id: 'about', group: 'App' }, { id: 'goal', group: 'You' }, { id: 'zzz', group: 'X' }]);
  assert.deepEqual(laid.map((s) => s.id), ['goal', 'about', 'zzz']);
});

test('setup asks every answer that More edits', () => {
  const src = read('welcome.js');
  const finish = src.slice(src.indexOf('function finish(ctx)'), src.indexOf('function render(ctx)'));
  const previewFn = src.slice(src.indexOf('function preview(ctx)'), src.indexOf('function choiceList('));
  for (const step of ['goal', 'you', 'health', 'food', 'tracking', 'motivation', 'meals', 'coach', 'plan']) assert.match(src, new RegExp(`'${step}'`));
  // profile, goal, plan answers go through preview()
  for (const re of [/units\.energy/, /units\.volume/, /profile\.name/, /bodyFatPct/, /profile\.cycle/, /ratePctPerWeek/, /diet\.style/, /trackers/, /plan\.mode/, /waterMl/, /plan\.cycling/]) assert.match(previewFn, re);
  // the rest are written on Start
  for (const re of [/weighing\.frequency/, /weighing\.display/, /prefs\.body/, /bannedOther/, /dayStartHour/, /theme/, /accent/, /largeText/, /checkInWeekday/, /cloudAI/, /tone/, /mealAlarms/, /motivation/]) assert.match(finish, re);
});
