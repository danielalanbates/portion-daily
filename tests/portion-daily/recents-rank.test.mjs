// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — recent foods ranked by meal and time of day (rule J11).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recentFoods, rankRecents } from '../../public/portion-daily/js/engine/insights.js';

const per100 = { kcal: 100, protein: 5, carbs: 10, fat: 3 };
const entry = (name, meal, at) => ({ id: `${name}-${meal}-${at}`, name, meal, at, grams: 100, per100, source: 'generic', foodId: `g:${name}` });
const day = (...entries) => ({ entries });

function sampleDays() {
  const days = {};
  // Oatmeal every breakfast, chicken salad every dinner, and yogurt logged once, most recently, at lunch.
  for (let i = 1; i <= 10; i++) {
    const key = `2026-12-${String(i).padStart(2, '0')}`;
    days[key] = day(entry('oatmeal', 'Breakfast', '07:30'), entry('chicken salad', 'Dinner', '19:00'));
  }
  days['2026-12-12'] = day(entry('yogurt', 'Lunch', '12:15'));
  return days;
}

test('recentFoods keeps per-meal counts and logging times', () => {
  const r = recentFoods(sampleDays(), '2026-12-13', 45, 60);
  const oats = r.find((x) => x.name === 'oatmeal');
  assert.equal(oats.times, 10);
  assert.deepEqual(oats.meals, { Breakfast: 10 });
  assert.equal(oats.minutes.length, 10);
  assert.equal(r[0].name, 'yogurt', 'unranked list stays most recent first');
});

test('breakfast in the morning puts the usual breakfast first', () => {
  const r = recentFoods(sampleDays(), '2026-12-13', 45, 60);
  const ranked = rankRecents(r, { meal: 'Breakfast', minutes: 7 * 60 + 45, today: '2026-12-13' });
  assert.equal(ranked[0].name, 'oatmeal');
});

test('dinner in the evening puts the usual dinner first', () => {
  const r = recentFoods(sampleDays(), '2026-12-13', 45, 60);
  const ranked = rankRecents(r, { meal: 'Dinner', minutes: 18 * 60 + 50, today: '2026-12-13' });
  assert.equal(ranked[0].name, 'chicken salad');
  assert.equal(ranked[ranked.length - 1].name, 'yogurt');
});

test('clock gap wraps past midnight and old entries without times still rank', () => {
  const days = { '2026-12-12': day(entry('tea', 'Snack', '23:50'), { ...entry('toast', 'Snack', null), at: null }) };
  const r = recentFoods(days, '2026-12-13', 45, 60);
  const ranked = rankRecents(r, { meal: 'Snack', minutes: 10, today: '2026-12-13' });
  assert.equal(ranked[0].name, 'tea');
  assert.equal(ranked.length, 2);
});

test('same input gives the same order', () => {
  const r = recentFoods(sampleDays(), '2026-12-13', 45, 60);
  const a = rankRecents(r, { meal: 'Lunch', minutes: 720, today: '2026-12-13' }).map((x) => x.name);
  const b = rankRecents(r, { meal: 'Lunch', minutes: 720, today: '2026-12-13' }).map((x) => x.name);
  assert.deepEqual(a, b);
  assert.equal(a[0], 'yogurt');
});
