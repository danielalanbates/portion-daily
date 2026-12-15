#!/usr/bin/env node
// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
//
// Portion Daily — build the vitamin and mineral table from USDA FoodData
// Central CSV downloads (public domain).
//
//   node tools/portion-daily/extract_micros.mjs <folder> [<folder> ...]
//
// Each folder is an unzipped FDC CSV download that holds nutrient.csv and
// food_nutrient.csv: the full download (FoodData_Central_csv_YYYY-MM-DD),
// or the SR Legacy and Foundation downloads given together. Only the foods
// already in public/portion-daily/js/data/foods-generic.json are kept, so the
// output stays small. food_nutrient.csv is read as a stream, so the 1.7 GB
// full file works on an ordinary laptop. No dependencies.
//
// Writes:
//   public/portion-daily/js/data/foods-micros.json  { source, fields, foods: { fdcId: [values per 100 g] } }
//   public/portion-daily/js/data/micros-meta.js     MICROS_COUNT (turns the level on in the app)
// Then run: node tools/portion-daily/build_precache.mjs

import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MICROS } from '../../public/portion-daily/js/engine/micros.js';

const DATA = fileURLToPath(new URL('../../public/portion-daily/js/data/', import.meta.url));
const OUT = process.env.PD_MICROS_OUT || DATA;   // tests write elsewhere

/** Split one CSV line (FDC quotes every field; commas may sit inside quotes). */
export function splitCsv(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

/** nutrient.csv -> Map(nutrient id -> nutrient number). */
function nutrientNumbers(folder) {
  const lines = readFileSync(join(folder, 'nutrient.csv'), 'utf8').split(/\r?\n/).filter(Boolean);
  const head = splitCsv(lines[0]);
  const idAt = head.indexOf('id');
  const nbrAt = head.indexOf('nutrient_nbr');
  if (idAt < 0 || nbrAt < 0) throw new Error(`${folder}/nutrient.csv: no id or nutrient_nbr column`);
  const map = new Map();
  for (const line of lines.slice(1)) {
    const r = splitCsv(line);
    const nbr = String(r[nbrAt] || '').replace(/\.0+$/, '');
    if (nbr) map.set(r[idAt], nbr);
  }
  return map;
}

async function main() {
  const folders = process.argv.slice(2);
  if (!folders.length) {
    console.error('Usage: node tools/portion-daily/extract_micros.mjs <FDC csv folder> [<folder> ...]');
    process.exit(2);
  }
  for (const f of folders) {
    for (const file of ['nutrient.csv', 'food_nutrient.csv']) {
      if (!existsSync(join(f, file))) { console.error(`Missing ${file} in ${f}`); process.exit(2); }
    }
  }

  const generic = JSON.parse(readFileSync(join(DATA, 'foods-generic.json'), 'utf8'));
  const idAt = generic.fields.indexOf('id');
  const wanted = new Set(generic.foods.map((row) => String(row[idAt])));

  // nutrient number -> micro key (primary numbers win over the fallback "alt").
  const byNbr = new Map();
  for (const m of MICROS) byNbr.set(m.nbr, { key: m.key, alt: false });
  for (const m of MICROS) if (m.alt && !byNbr.has(m.alt)) byNbr.set(m.alt, { key: m.key, alt: true });

  const found = new Map();   // fdcId -> { key: value, `${key}~alt`: value }
  for (const folder of folders) {
    const nbrOf = nutrientNumbers(folder);
    const rl = createInterface({ input: createReadStream(join(folder, 'food_nutrient.csv')), crlfDelay: Infinity });
    let col = null;
    let n = 0;
    for await (const line of rl) {
      if (!col) { const head = splitCsv(line); col = { fdc: head.indexOf('fdc_id'), nut: head.indexOf('nutrient_id'), amount: head.indexOf('amount') }; continue; }
      if (!line) continue;
      const r = splitCsv(line);
      const fdc = r[col.fdc];
      if (!wanted.has(fdc)) continue;
      const hit = byNbr.get(nbrOf.get(r[col.nut]));
      if (!hit) continue;
      const v = Number(r[col.amount]);
      if (!Number.isFinite(v) || v < 0) continue;
      const slot = found.get(fdc) || {};
      slot[hit.alt ? `${hit.key}~alt` : hit.key] = v;
      found.set(fdc, slot);
      if (++n % 100000 === 0) process.stdout.write(`  ${basename(folder)}: ${n.toLocaleString('en-US')} values kept\r`);
    }
    process.stdout.write('\n');
  }

  const fields = MICROS.map((m) => m.key);
  const foods = {};
  let count = 0;
  for (const id of [...found.keys()].sort((a, b) => Number(a) - Number(b))) {
    const slot = found.get(id);
    const row = fields.map((k) => {
      const v = slot[k] ?? slot[`${k}~alt`];
      return v === undefined ? null : Math.round(v * 1000) / 1000;
    });
    if (row.filter((v) => v !== null).length < 3) continue;   // too thin to be useful
    foods[id] = row;
    count++;
  }

  const source = 'USDA FoodData Central (SR Legacy and Foundation Foods), public domain. Amounts per 100 g. Built by tools/portion-daily/extract_micros.mjs.';
  const body = `{"source":${JSON.stringify(source)},"fields":${JSON.stringify(fields)},"foods":{\n${Object.entries(foods).map(([id, row]) => `${JSON.stringify(id)}:${JSON.stringify(row)}`).join(',\n')}\n}}\n`;
  writeFileSync(join(OUT, 'foods-micros.json'), body);
  writeFileSync(join(OUT, 'micros-meta.js'), `// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Generated by tools/portion-daily/extract_micros.mjs — do not edit by hand.
// How many foods in js/data/foods-micros.json carry vitamin and mineral data.
// While this is 0 the "Micronutrients" tracking level stays hidden.
export const MICROS_COUNT = ${count};
export const MICROS_SOURCE = ${JSON.stringify(source)};
`);
  console.log(`Wrote vitamin and mineral data for ${count.toLocaleString('en-US')} of ${wanted.size.toLocaleString('en-US')} foods (${Math.round(body.length / 1024)} KB).`);
  console.log('Next: node tools/portion-daily/build_precache.mjs');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => { console.error(e.message); process.exit(1); });
