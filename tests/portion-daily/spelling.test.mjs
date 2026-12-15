// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Typo fixes for food search (data/foods.js): "bananna" finds bananas, known
// words are never "fixed", and the user's own foods do not match on brand words alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { editDistance, fixSpelling, searchRows, loadGeneric, searchGeneric, correctedQuery } from '../../public/portion-daily/js/data/foods.js';

test('edit distance counts added, dropped, changed and swapped letters', () => {
  assert.equal(editDistance('bananna', 'banana'), 1);
  assert.equal(editDistance('brocoli', 'broccoli'), 1);
  assert.equal(editDistance('yougrt', 'yogurt'), 1);
  assert.equal(editDistance('apple', 'zebra', 2), 3);
});

test('fixSpelling picks the closest known word and leaves known words alone', () => {
  const vocab = new Map([['banana', 40], ['bandana', 1], ['bread', 30], ['latte', 50], ['late', 5]]);
  assert.deepEqual(fixSpelling(['bananna', 'bread'], vocab), ['banana', 'bread']);
  assert.equal(fixSpelling(['banana', 'bread'], vocab), null);
  assert.equal(fixSpelling(['latte'], vocab), null);
  assert.equal(fixSpelling(['ban'], vocab), null); // a word start is not a typo
});

test('the common-foods search fixes typos only when the words as typed find nothing', async () => {
  const data = JSON.parse(readFileSync(new URL('../../public/portion-daily/js/data/foods-generic.json', import.meta.url)));
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => data });
  try { assert.equal(await loadGeneric(), true); } finally { globalThis.fetch = real; }
  assert.equal(correctedQuery('bananna'), 'banana');
  assert.match(searchGeneric('bananna', 1)[0].name, /^Banana/);
  assert.equal(correctedQuery('chiken breast'), 'chicken breast');
  assert.equal(correctedQuery('peanut buter'), 'peanut butter');
  assert.equal(correctedQuery('eggs'), null);
  assert.equal(correctedQuery('fairlife milk'), null);
  assert.equal(correctedQuery('starbucks latte'), null);
  assert.equal(correctedQuery('starbuks latte'), 'starbucks latte');
});

test('the user\'s own foods do not match on brand words alone', () => {
  const rows = [["Phish Food - Non-Dairy Ben & Jerry's", { id: 'a' }, 3, 'Phish Food - Non-Dairy'], ['Cherry Garcia', { id: 'b' }, 3, 'Cherry Garcia']];
  assert.deepEqual(searchRows(rows, "Ben & Jerry's cherry garcia", 5).map((f) => f.id), ['b']);
  assert.deepEqual(searchRows(rows, "Ben & Jerry's phish", 5).map((f) => f.id), ['a']);
});
