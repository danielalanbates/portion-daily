#!/usr/bin/env node
// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
//
// Portion Daily — build the brand-name food index from USDA FoodData Central
// "Branded Foods" (public domain; label data filed by manufacturers).
//
//   tools/portion-daily/fetch_usda.sh <folder> --branded
//   node tools/portion-daily/build_branded.mjs <folder> [--out <dir>] [--limit N]
//
// <folder> holds FoodData_Central_branded_food_json_<date>.zip (read straight
// from the zip as a stream: the JSON inside is about 3 GB) or the unzipped
// .json. The output is a folder of small static files, by default
// workers/portion-daily/brand-assets/ (not committed), laid out as the URL
// paths the app asks for: api/portion/brands/<version>/… See
// public/portion-daily/js/data/brands.js for the format; that module's own
// functions write it here, so the reader and the builder cannot drift.
//
// The Worker serves the folder as static assets (wrangler.toml [assets]):
// Cloudflare answers those requests from its edge without running the Worker.
// Deploy with tools/portion-daily/deploy_worker.sh, which refuses to deploy
// when the folder is missing or empty.

import { spawn } from 'node:child_process';
import { createReadStream, mkdirSync, rmSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { streamFoods, findBulk, nutrientAmounts } from './usda_bulk.mjs';
import { BRANDS, gtin14, brandTokens, wordCount, fileKey, prefixOf, encodePostings, plausibleLabel } from '../../public/portion-daily/js/data/brands.js';
import { words } from '../../public/portion-daily/js/data/packaged.js';

const r1 = (n) => Math.round(n * 10) / 10;

// ---- names ----

const SMALL = new Set(['a', 'an', 'and', 'the', 'with', 'of', 'in', 'on', 'for', 'to', 'by', 'or', 'n', 'de', 'la', 'le', 'el', 'del', 'con', 'en', 'au', 'aux', 'di', 'da']);
const UPPER = new Set(['bbq', 'usa', 'ipa', 'xl', 'blt', 'dha', 'mct', 'gmo', 'ny', 'uht', 'tv', 'ii', 'iii', 'pb&j', 'xo', 'usda', 'abv', 'bpa', 'hfcs', 'msg', 'nyc', 'la', 'dc', 'uk', 'omg', 'xxl', 'iqf']);

/** "HONEY NUT CHEERIOS, WHOLE GRAIN OAT CEREAL" -> "Honey Nut Cheerios, Whole Grain Oat Cereal". A name that already has lower-case letters is kept. */
export function titleCase(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s || /[a-z]/.test(s)) return s;
  let first = true;
  return s.toLowerCase().replace(/[a-z0-9&'’]+/g, (w) => {
    const bare = w.replace(/['’]s$/, '');
    let out;
    if (UPPER.has(bare) || /^[a-z]&[a-z]$/.test(bare)) out = bare.toUpperCase() + w.slice(bare.length);   // BBQ, M&M's, A&W
    else if (!first && SMALL.has(w)) out = w;
    else out = w.charAt(0).toUpperCase() + w.slice(1);
    first = false;
    return out;
  }).replace(/\bMc([a-z])/g, (m, c) => `Mc${c.toUpperCase()}`);
}

const CORPORATE = /,?\s+(incorporated|inc|llc|l\.l\.c|ltd|co|corp|corporation|company|lp|l\.p|usa|us|sales|foods company|north america|brands|holdings|group|international|enterprises|distribution|division)\.?$/i;

/** The brand a shopper knows: the label's brand name, else the owner without "Inc." and the like. */
export function tidyBrand(brandName, brandOwner) {
  let b = String(brandName || '').trim();
  if (!b || /^(not a branded item|n\/a|none|unbranded|generic)$/i.test(b)) {
    b = String(brandOwner || '').trim();
    for (let i = 0; i < 3; i += 1) b = b.replace(CORPORATE, '').trim();
    if (/^(not a branded item|n\/a|none)$/i.test(b)) b = '';
  }
  return titleCase(b).slice(0, 60);
}

/** The product's name without its own brand in front and without repeated parts. */
export function tidyName(description, brand) {
  let name = titleCase(description);
  const b = brand.toLowerCase();
  if (b && name.toLowerCase().startsWith(b)) {
    const rest = name.slice(b.length).replace(/^[\s,:\-–|]+/, '');
    if (rest.length >= 3 && /^[A-Za-z0-9(]/.test(rest)) name = rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  // Labels repeat themselves: "Creamy Peanut Butter, Creamy". A part after a
  // comma stays only when it says something the parts before it did not.
  const said = new Set();
  const parts = name.split(/\s*,\s*/).filter((p) => {
    const w = words(p);
    if (!p || (said.size && w.every((x) => said.has(x)))) return false;
    for (const x of w) said.add(x);
    return true;
  });
  return parts.join(', ').replace(/\s+/g, ' ').trim().slice(0, 120);
}

/** The label's household serving ("8 CRACKERS", "1 cup", "6 OZA") as people write it, or '' when it only repeats the weight. */
export function tidyServing(text) {
  let s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  s = s.toLowerCase();   // "1 Bottle", "2 TBSP", "1 CONTAINER (150g)": a serving is not a name
  if (/^(none|n\/?a|null|na|-+)$/i.test(s)) return '';
  s = s.replace(/\s*\(\s*(about\s*)?[\d.]+\s*(g|ml|oz|fl oz)\s*\)/gi, '').replace(/\s*\(age[^)]*\)/gi, '').replace(/[,\s]+about$/i, '').trim();
  s = s.replace(/\bonz\b/gi, 'oz').replace(/\boza\b/gi, 'fl oz').replace(/\bgrm\b/gi, 'g').replace(/\bmlt\b/gi, 'ml').replace(/\btbsp?s?\b\.?/gi, 'tbsp').replace(/\btsps?\b\.?/gi, 'tsp').replace(/\s*\|\s*/g, ', ');
  s = s.replace(/[\s,;:.]+$/, '').trim();
  if (/^[\d.,/ ]+\s*(g|grams?|ml|oz|fl oz)?$/i.test(s)) return '';   // only a weight or a bare number
  return s.slice(0, 40);
}

// Label categories the app leaves out: not food for an adult's diary.
const SKIP_CATEGORY = /baby|infant|toddler formula|vitamin|supplement|pet food|\bpet\b|medic|weight control/i;

/** One USDA branded food -> a record (see FIELDS in data/brands.js), or a reason it was left out. */
export function toRecord(food) {
  const code = String(food.gtinUpc || '').replace(/\D/g, '');
  const g = gtin14(code);
  if (!g) return 'no barcode';
  const country = String(food.marketCountry || '');
  if (!/^(united states|us)$/i.test(country)) return 'not sold in the US';
  const category = String(food.brandedFoodCategory || '').trim();
  if (SKIP_CATEGORY.test(category)) return 'category left out';
  const unit = String(food.servingSizeUnit || '').toLowerCase();
  const liquid = unit === 'ml' || unit === 'mlt';
  if (!liquid && !['g', 'grm', 'gm'].includes(unit)) return 'serving not in g or ml';
  const a = nutrientAmounts(food);
  const kcal = a['208'] ?? a['958'] ?? a['957'] ?? (a['268'] !== undefined ? a['268'] / 4.184 : undefined);
  const per100 = { kcal, protein: a['203'], fat: a['204'], carbs: a['205'] };
  if (![per100.kcal, per100.protein, per100.fat, per100.carbs].every(Number.isFinite)) return 'no energy or macronutrients';
  if (!plausibleLabel(per100)) return 'label not believable';
  const brand = tidyBrand(food.brandName, food.brandOwner);
  const name = tidyName(food.description, brand);
  if (name.length < 2) return 'no name';
  const opt = (v, places = 1) => (Number.isFinite(v) ? (places === 0 ? Math.round(v) : r1(v)) : null);
  const serving = Number(food.servingSize);
  let ingredients = String(food.ingredients || '').replace(/\s+/g, ' ').trim();
  if (ingredients && !/[a-z]/.test(ingredients)) ingredients = ingredients.toLowerCase();
  ingredients = ingredients.replace(/^ingredients?\s*:\s*/i, '').slice(0, 1500);
  const when = Date.parse(food.modifiedDate || food.publicationDate || '') || 0;
  return {
    g, when, fdcId: food.fdcId, category,
    rec: [code, food.fdcId, name, brand, Math.round(kcal), r1(per100.protein), r1(per100.fat), r1(per100.carbs),
      opt(a['291']), opt(a['269']), opt(a['606']), opt(a['307'], 0),
      serving > 0 && serving <= 2000 ? r1(serving) : null, tidyServing(food.householdServingFullText), liquid ? 1 : 0, 0, ingredients],
  };
}

export const HEADERS = `/api/portion/brands/*\n  Access-Control-Allow-Origin: *\n  Cache-Control: public, max-age=86400\n  X-Content-Type-Options: nosniff\n`;

/**
 * Write the whole index for a list of toRecord() results. put(path, body) is
 * called once per file with the path under brands/<version>/ and the JSON text.
 * Returns counts for the build report.
 */
export function writeIndex(items, release, put) {
  // Barcode order; categories as a list.
  items.sort((a, b) => (a.g < b.g ? -1 : a.g > b.g ? 1 : 0));
  const cats = [...new Set(items.map((it) => it.category))].sort();
  const catAt = new Map(cats.map((c, i) => [c, i]));
  for (const it of items) it.rec[15] = catAt.get(it.category);

  const sizes = { i: 0, p: 0, t: 0 };
  const counts = { i: 0, p: 0, t: 0 };
  let biggest = ['', 0];
  const save = (kind, name, data) => {
    const body = JSON.stringify(data);
    put(`${kind}/${name}.json`, body);
    sizes[kind] += body.length;
    counts[kind] += 1;
    if (body.length > biggest[1]) biggest = [`${kind}/${name}.json`, body.length];
  };

  const bounds = [];
  for (let n = 0; n * BRANDS.SHARD < items.length; n += 1) {
    const slice = items.slice(n * BRANDS.SHARD, (n + 1) * BRANDS.SHARD);
    bounds.push(slice[0].g);
    save('i', n, slice.map((it) => it.rec));
  }

  // The word index.
  const index = new Map();   // word -> [[id, count, position], …] (ids rise, since items are walked in order)
  // The same product in another package size (same name, brand and label
  // numbers, another barcode) is indexed once: the newest label stands for all.
  const keyOf = (it) => `${it.rec[3]}|${it.rec[2]}|${it.rec[4]}|${it.rec[5]}|${it.rec[6]}|${it.rec[7]}`.toLowerCase();
  const newest = new Map();
  items.forEach((it, id) => { const k = keyOf(it); const had = newest.get(k); if (had === undefined || it.when > items[had].when) newest.set(k, id); });
  const indexed = new Set(newest.values());
  newest.clear();
  items.forEach((it, id) => {
    if (!indexed.has(id)) return;
    const count = wordCount(it.rec[2], it.rec[3]);
    for (const [w, pos] of brandTokens(it.rec[2], it.rec[3])) {
      let list = index.get(w);
      if (!list) { list = []; index.set(w, list); }
      list.push([id, count, pos]);
    }
  });
  const prefixes = new Map();   // p/ file -> { word: postings or N }
  let postings = 0;
  for (const [w, list] of index) {
    postings += list.length;
    const key = prefixOf(w);
    if (!prefixes.has(key)) prefixes.set(key, {});
    if (list.length >= BRANDS.OWN_FILE) {
      prefixes.get(key)[w] = list.length;
      save('t', fileKey(w), encodePostings(list));
    } else prefixes.get(key)[w] = encodePostings(list);
  }
  for (const [key, obj] of prefixes) save('p', key, obj);

  put('meta.json', JSON.stringify({
    version: BRANDS.VERSION, release, built: new Date().toISOString().slice(0, 10),
    source: `USDA FoodData Central, Branded Foods${release ? ` (${release})` : ''}. Public domain. https://fdc.nal.usda.gov`,
    note: 'Label data as filed by each manufacturer; per 100 g, or per 100 ml where "liquid" is 1. Names are re-capitalised and trimmed by Portion Daily; values are unchanged.',
    count: items.length, indexed: indexed.size, shard: BRANDS.SHARD, bounds, cats,
  }));
  return { count: items.length, indexed: indexed.size, words: index.size, postings, sizes, counts, biggest };
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
  const outArg = flag('--out');
  const limit = Number(flag('--limit')) || Infinity;
  const src = args[0];
  if (!src) { console.error('usage: node tools/portion-daily/build_branded.mjs <folder with the branded zip> [--out <dir>] [--limit N]'); process.exit(2); }
  const out = outArg || fileURLToPath(new URL('../../workers/portion-daily/brand-assets/', import.meta.url));
  const file = /\.(zip|json)$/.test(src) ? src : (findBulk(src, /branded_food_json.*\.json$/) || findBulk(src, /branded_food_json.*\.zip$/));
  if (!file || !existsSync(file)) { console.error(`no FoodData_Central_branded_food_json_*.zip in ${src} (run tools/portion-daily/fetch_usda.sh ${src} --branded)`); process.exit(2); }
  const release = (file.match(/(\d{4}-\d{2}-\d{2})/) || [])[1] || '';

  let input;
  if (file.endsWith('.zip')) {
    const child = spawn('unzip', ['-p', file], { stdio: ['ignore', 'pipe', 'inherit'] });
    input = child.stdout;
  } else input = createReadStream(file, { highWaterMark: 1 << 20 });

  // 1. Read, clean, keep the newest label per barcode.
  const byCode = new Map();
  const dropped = {};
  let read = 0;
  for await (const food of streamFoods(input)) {
    read += 1;
    const r = toRecord(food);
    if (typeof r === 'string') { dropped[r] = (dropped[r] || 0) + 1; continue; }
    const had = byCode.get(r.g);
    if (had) dropped['older label of the same barcode'] = (dropped['older label of the same barcode'] || 0) + 1;
    if (!had || r.when > had.when || (r.when === had.when && r.fdcId > had.fdcId)) byCode.set(r.g, r);
    if (read % 50000 === 0) process.stdout.write(`  ${read.toLocaleString('en-US')} read, ${byCode.size.toLocaleString('en-US')} kept\r`);
    if (byCode.size >= limit) break;
  }
  if (input.destroy) input.destroy();
  process.stdout.write('\n');

  // 2. Write the files.
  const items = [...byCode.values()];
  byCode.clear();
  const base = join(out, 'api', 'portion', 'brands', BRANDS.VERSION);
  rmSync(join(out, 'api'), { recursive: true, force: true });
  for (const d of ['i', 'p', 't']) mkdirSync(join(base, d), { recursive: true });
  const stats = writeIndex(items, release, (path, body) => writeFileSync(join(base, path), body));
  const { sizes, counts, biggest, words: wordTotal, postings, indexed } = stats;

  // Headers for every file: any site may read them (the data is public), and
  // a browser keeps a file for a day, then asks if it changed.
  writeFileSync(join(out, '_headers'), HEADERS);

  const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
  const files = counts.i + counts.p + counts.t + 2;
  console.log(`${read.toLocaleString('en-US')} read, ${stats.count.toLocaleString('en-US')} products kept`);
  console.log(`left out: ${Object.entries(dropped).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v.toLocaleString('en-US')} ${k}`).join('; ') || 'none'}`);
  console.log(`${indexed.toLocaleString('en-US')} distinct products in the word index, ${wordTotal.toLocaleString('en-US')} words, ${postings.toLocaleString('en-US')} postings`);
  console.log(`files: ${files.toLocaleString('en-US')} (products ${counts.i}, ${mb(sizes.i)}; word lists ${counts.p}, ${mb(sizes.p)}; big words ${counts.t}, ${mb(sizes.t)}); largest ${biggest[0]} ${(biggest[1] / 1024).toFixed(0)} KB`);
  console.log(`written to ${base}`);
  if (files > 19000) console.log('WARNING: close to the 20,000-file limit of a free Worker; raise BRANDS.SHARD or OWN_FILE.');
  if (!readdirSync(join(base, 'i')).length) process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => { console.error(e); process.exit(1); });
