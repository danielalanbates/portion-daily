// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — reading USDA FoodData Central bulk downloads (public domain).
//
// The JSON downloads are one object holding one very long list
// ({"SRLegacyFoods":[{…},{…}]}); the branded file is about 3 GB. streamFoods()
// hands back one food at a time without ever holding the file in memory.
//
// Downloads (https://fdc.nal.usda.gov/download-datasets), unzipped into one folder:
//   FoodData_Central_sr_legacy_food_json_2018-04.zip
//   FoodData_Central_foundation_food_json_<date>.zip
//   FoodData_Central_survey_food_json_<date>.zip      (FNDDS)
//   FoodData_Central_branded_food_json_<date>.zip     (read straight from the zip by build_branded.mjs)

import { createReadStream, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Every element of the first list in a JSON stream, one at a time. `source` is a path or a readable stream. */
export async function* streamFoods(source) {
  const input = typeof source === 'string' ? createReadStream(source, { highWaterMark: 1 << 20 }) : source;
  let depth = 0;          // { and [ open at this point
  let inString = false;
  let escape = false;
  let parts = [];          // pieces of the element being read
  let reading = false;
  for await (const chunk of input) {
    let from = reading ? 0 : -1;
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i];
      if (inString) {
        if (escape) escape = false;
        else if (c === 92) escape = true;        // backslash
        else if (c === 34) inString = false;     // "
        continue;
      }
      if (c === 34) { inString = true; continue; }
      if (c === 123 || c === 91) {               // { [
        depth += 1;
        if (depth === 3 && c === 123) { reading = true; from = i; parts = []; }
      } else if (c === 125 || c === 93) {        // } ]
        depth -= 1;
        if (depth === 2 && reading) {
          parts.push(chunk.subarray(from, i + 1));
          reading = false;
          from = -1;
          yield JSON.parse(Buffer.concat(parts).toString('utf8'));
          parts = [];
        }
      }
    }
    if (reading) parts.push(chunk.subarray(from));
  }
}

/** The newest file in `dir` whose name matches, or null. */
export function findBulk(dir, pattern) {
  const hits = readdirSync(dir).filter((f) => pattern.test(f)).sort();
  return hits.length ? join(dir, hits[hits.length - 1]) : null;
}

const r1 = (n) => Math.round(n * 10) / 10;

/** 0.5 -> "1/2", 1.5 -> "1 1/2", 2 -> "2". */
export function amountText(n) {
  if (!Number.isFinite(n) || n <= 0) return '1';
  const whole = Math.floor(n);
  const frac = n - whole;
  const names = [[0.125, '1/8'], [0.25, '1/4'], [0.333, '1/3'], [0.5, '1/2'], [0.667, '2/3'], [0.75, '3/4']];
  const hit = names.find(([v]) => Math.abs(frac - v) < 0.02);
  if (frac < 0.02) return String(whole);
  if (hit) return whole ? `${whole} ${hit[1]}` : hit[1];
  return String(r1(n));
}

// Portion wording that tells a person nothing they can use at the table.
const DULL = /guideline amount|cubic inch|surface inch|^\s*$|\bRACC\b|per fl oz|undetermined|yield|refuse|\blb\b/i;

/**
 * Household portions of one USDA food as [label, grams] pairs, in the
 * dataset's own order. SR Legacy gives "1" + "cup, sliced"; Foundation gives
 * an amount and a unit; the survey foods (FNDDS) give a ready description,
 * with "Quantity not specified" for the usual amount eaten ("1 serving").
 */
export function usdaPortions(food) {
  const out = [];
  let usual = null;
  const list = [...(food.foodPortions || [])].sort((a, b) => (a.sequenceNumber || 0) - (b.sequenceNumber || 0));
  for (const p of list) {
    const grams = Number(p.gramWeight);
    if (!(grams > 0) || grams >= 1000) continue;   // a whole cake or a 40 fl oz bottle is not a portion
    let label;
    if (p.portionDescription) {
      if (/quantity not specified/i.test(p.portionDescription)) { usual = r1(grams); continue; }
      label = p.portionDescription;
    } else {
      const unit = p.measureUnit && p.measureUnit.name && !/undetermined/i.test(p.measureUnit.name) ? p.measureUnit.name : '';
      const words = [unit, p.modifier].filter((w) => w && !/^\d+$/.test(String(w))).join(', ');
      if (!words) continue;
      label = `${amountText(Number(p.amount ?? p.value ?? 1))} ${words}`;
    }
    label = String(label).replace(/\s+/g, ' ').replace(/,\s*NFS\b/g, '').replace(/\s*\(NFS\)/g, '')
      .replace(/\bMCDonald/g, 'McDonald')
      // SR Legacy: "serving 9 servings per 24 oz package" -> "serving (9 per 24 oz package)"
      .replace(/\bserving (\d+) servings? per (.+)$/i, 'serving ($1 per $2)')
      .replace(/\bNLEA serving\b/i, 'serving')
      .trim();
    if (label.length > 40) continue;             // a sentence is not a portion name
    if (DULL.test(label) || /^1 (g|gram|oz|ounce)$/i.test(label)) continue;
    if (out.some(([l, g]) => l.toLowerCase() === label.toLowerCase() || Math.abs(g - grams) < 0.5)) continue;
    out.push([label, r1(grams)]);
  }
  // The survey's usual amount leads: it is the size most people mean.
  if (usual) {
    const at = out.findIndex(([, g]) => Math.abs(g - usual) < 0.5);
    if (at > 0) out.unshift(out.splice(at, 1)[0]);
    else if (at < 0) out.unshift(['1 serving', usual]);
  }
  return out;
}

/** { number: amount } for one food's nutrients (numbers as USDA prints them: "208", "269.3"). */
export function nutrientAmounts(food) {
  const out = {};
  for (const n of food.foodNutrients || []) {
    const nbr = n.nutrient && n.nutrient.number;
    const v = Number(n.amount);
    if (nbr && Number.isFinite(v) && v >= 0 && out[nbr] === undefined) out[String(nbr)] = v;
  }
  return out;
}
