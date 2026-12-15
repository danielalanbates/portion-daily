// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — micronutrients (rules V1–V5) and the USDA extractor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as M from '../../public/portion-daily/js/engine/micros.js';
import { splitCsv } from '../../tools/portion-daily/extract_micros.mjs';

test('reference intakes follow the adult DRI tables (V1, V2)', () => {
  const man = M.referenceFor({ sex: 'male', age: 35 });
  const woman = M.referenceFor({ sex: 'female', age: 35 });
  assert.equal(man.iron, 8);
  assert.equal(woman.iron, 18);
  assert.equal(M.referenceFor({ sex: 'female', age: 55 }).iron, 8);
  assert.equal(M.referenceFor({ sex: 'female', age: 55 }).calcium, 1200);
  assert.equal(M.referenceFor({ sex: 'male', age: 75 }).calcium, 1200);
  assert.equal(M.referenceFor({ sex: 'male', age: 75 }).vitD, 20);
  assert.equal(M.referenceFor({ sex: 'male', age: 25 }).magnesium, 400);
  assert.equal(man.magnesium, 420);
  assert.equal(man.potassium, 3400);
  assert.equal(woman.potassium, 2600);
  // Sex unknown: the higher of the two, never lower than may be needed.
  const any = M.referenceFor({});
  assert.equal(any.iron, 18);
  assert.equal(any.vitA, 900);
  for (const k of M.MICRO_KEYS) assert.ok(any[k] > 0, k);
});

test('sums by foodId, scales by grams, treats null as unknown (V3)', () => {
  const fields = M.MICRO_KEYS;
  const row = fields.map((k) => (k === 'vitC' ? 50 : k === 'iron' ? 2 : k === 'vitD' ? null : 1));
  const table = { fields, foods: { 123: row } };
  const entries = [
    { foodId: 'usda:123', grams: 200, per100: { kcal: 50 } },
    { foodId: null, grams: 100, per100: { kcal: 100 } },
  ];
  const s = M.sumMicros(entries, table);
  assert.equal(s.totals.vitC, 100);
  assert.equal(s.totals.iron, 4);
  assert.equal(s.totals.vitD, 0);
  assert.equal(s.coverage, 0.5);
  assert.equal(s.known.vitD, 0);
  const rows = M.microRows(s, M.referenceFor({ sex: 'male', age: 30 }));
  const c = rows.find((r) => r.key === 'vitC');
  assert.equal(c.pct, 111);
  assert.equal(c.status, 'met');
  assert.equal(rows.find((r) => r.key === 'vitD').status, 'unknown');
  assert.equal(rows.find((r) => r.key === 'iron').status, 'part');   // 50 % exactly
});

test('empty days and missing tables are safe', () => {
  const s = M.sumMicros([], null);
  assert.equal(s.coverage, 0);
  assert.equal(M.microRows(s, M.referenceFor({}), { judge: false }).every((r) => r.status === 'unknown'), true);
  assert.deepEqual(M.foodMicros('usda:1', 100, null), []);
  assert.equal(M.fdcIdOf('off:123'), null);
  assert.equal(M.fdcIdOf('usda:171287'), '171287');
  assert.equal(M.microAmount(2.345, 'mg'), '2.3 mg');
  assert.equal(M.microAmount(1234.6, 'mg'), '1,235 mg');
  assert.equal(M.microAmount(0.044, 'mg'), '0.04 mg');
});

test('CSV splitter handles quotes and commas', () => {
  assert.deepEqual(splitCsv('"1","a, b","say ""hi"""'), ['1', 'a, b', 'say "hi"']);
  assert.deepEqual(splitCsv('1,,3'), ['1', '', '3']);
});

test('extractor keeps only known foods and maps nutrient numbers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pd-micros-'));
  const out = mkdtempSync(join(tmpdir(), 'pd-micros-out-'));
  writeFileSync(join(dir, 'nutrient.csv'), [
    '"id","name","unit_name","nutrient_nbr","rank"',
    '"1162","Vitamin C","MG","401","6300"',
    '"1089","Iron, Fe","MG","303","5400"',
    '"1087","Calcium, Ca","MG","301","5300"',
    '"1177","Folate, total","UG","417","6800"',
    '"1008","Energy","KCAL","208","300"',
  ].join('\n'));
  writeFileSync(join(dir, 'food_nutrient.csv'), [
    '"id","fdc_id","nutrient_id","amount"',
    '"1","167782","1162","5.3"',
    '"2","167782","1089","0.7"',
    '"3","167782","1087","12"',
    '"4","167782","1177","24"',
    '"5","167782","1008","69"',
    '"6","999999999","1162","40"',
  ].join('\n'));
  const script = fileURLToPath(new URL('../../tools/portion-daily/extract_micros.mjs', import.meta.url));
  execFileSync(process.execPath, [script, dir], { env: { ...process.env, PD_MICROS_OUT: out }, stdio: 'pipe' });
  const data = JSON.parse(readFileSync(join(out, 'foods-micros.json'), 'utf8'));
  assert.deepEqual(Object.keys(data.foods), ['167782']);
  const row = data.foods['167782'];
  assert.equal(row[data.fields.indexOf('vitC')], 5.3);
  assert.equal(row[data.fields.indexOf('folate')], 24);   // fallback number 417
  assert.equal(row[data.fields.indexOf('vitA')], null);
  assert.match(readFileSync(join(out, 'micros-meta.js'), 'utf8'), /MICROS_COUNT = 1;/);
});

test('the old "Everything" level becomes Micronutrients; the ladder never pushes it', async () => {
  const { defaultState, normalize } = await import('../../public/portion-daily/js/core/schema.js');
  const L = await import('../../public/portion-daily/js/engine/ladder.js');
  const s = defaultState(new Date(2026, 11, 13));
  s.prefs.trackingMode = 'advanced';
  assert.equal(normalize(s).prefs.trackingMode, 'micros');
  s.prefs.trackingMode = 'micros';
  assert.equal(normalize(s).prefs.trackingMode, 'micros');
  assert.equal(L.tierOf('micros'), 3);
  assert.equal(L.levelFor('micros').level, 4);
  const t = defaultState(new Date(2026, 11, 13));
  L.setLevel(t, '2026-12-13', 'micros');
  assert.equal(t.prefs.trackingMode, 'micros');
  assert.equal(t.prefs.skillLevel, 4);
});
