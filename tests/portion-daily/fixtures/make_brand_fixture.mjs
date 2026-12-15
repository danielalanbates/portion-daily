// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — a tiny brand-food index for tests. The products are
// invented (no real brand or barcode); the shape is USDA's Branded Foods JSON.
//
//   node tests/portion-daily/fixtures/make_brand_fixture.mjs
//
// writes tests/portion-daily/fixtures/brand-assets/ (committed), which the
// browser check serves in place of the live index. brands.test.mjs fails when
// the committed files no longer match what the builder writes.

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toRecord, writeIndex } from '../../../tools/portion-daily/build_branded.mjs';
import { BRANDS } from '../../../public/portion-daily/js/data/brands.js';

const food = (gtinUpc, brandName, description, serving, unit, household, [kcal, protein, fat, carbs, fiber, sugar, satFat, sodium], more = {}) => ({
  foodClass: 'Branded', dataType: 'Branded', fdcId: 9000000 + Number(String(gtinUpc).slice(-4)), gtinUpc, brandOwner: `${brandName} FOODS, INC.`, brandName, description,
  servingSize: serving, servingSizeUnit: unit, householdServingFullText: household, brandedFoodCategory: 'Test Foods', marketCountry: 'United States',
  modifiedDate: '3/14/2023', publicationDate: '4/1/2023', ingredients: 'CULTURED NONFAT MILK, CANE SUGAR, NATURAL FLAVOR.',
  foodNutrients: [['208', kcal], ['203', protein], ['204', fat], ['205', carbs], ['291', fiber], ['269', sugar], ['606', satFat], ['307', sodium]]
    .filter(([, v]) => v !== undefined && v !== null).map(([number, amount]) => ({ nutrient: { number }, amount })),
  ...more,
});

/** Fifteen label records: eleven good ones and four the builder must leave out. */
export function sampleFoods() {
  return [
    food('099999000017', 'ORCHARD LANE', 'GREEK YOGURT, VANILLA', 150, 'g', '1 CONTAINER (150g)', [80, 9.3, 0, 10, 0, 8.7, 0, 40]),
    food('099999000024', 'ORCHARD LANE', 'ORCHARD LANE, GREEK YOGURT, PLAIN, NONFAT', 170, 'g', '1 container', [59, 10.2, 0.4, 3.6, 0, 3.2, 0.1, 36]),
    food('099999000031', 'ORCHARD LANE', 'CHOCOLATE MILK, LOWFAT', 240, 'ml', '1 cup', [63, 3.3, 1, 10.4, 0.4, 9.6, 0.6, 79]),
    food('099999000048', 'BRIGHTSIDE', 'MILK CHOCOLATE BAR', 40, 'g', '1 BAR', [535, 7.5, 30, 60, 2.5, 52.5, 18.8, 75], { ingredients: 'SUGAR, COCOA BUTTER, MILK, CHOCOLATE, SOY LECITHIN. CONTAINS: MILK, SOY. MAY CONTAIN PEANUTS.' }),
    food('099999000055', 'BRIGHTSIDE', 'CHOCOLATE MILK', 240, 'MLT', '1 cup', [83, 3.3, 3.3, 10.8, 0.4, 10, 2.1, 71]),
    food('099999000062', 'NORTHFIELD OATS', 'HONEY NUT OAT RINGS CEREAL', 28, 'GRM', '3/4 CUP (28g)', [393, 10.7, 5.4, 78.6, 7.1, 32.1, 0, 571], { ingredients: 'WHOLE GRAIN OATS, SUGAR, HONEY, ALMONDS.' }),
    food('099999000079', 'NORTHFIELD OATS', 'OAT RINGS', 28, 'g', '1 cup', [357, 12.5, 7.1, 71.4, 10.7, 3.6, 0, 500], { ingredients: 'WHOLE GRAIN OATS, CORN STARCH, SALT.' }),
    // The family-size box: the same label under another barcode.
    food('099999000086', 'NORTHFIELD OATS', 'OAT RINGS', 28, 'g', '1 cup', [357, 12.5, 7.1, 71.4, 10.7, 3.6, 0, 500], { modifiedDate: '1/5/2021', ingredients: 'WHOLE GRAIN OATS, CORN STARCH, SALT.' }),
    food('099999000093', 'NORTHFIELD OATS', 'HONEY NUT OAT RINGS TREAT BARS', 24, 'g', '1 bar', [417, 4.2, 12.5, 70.8, 4.2, 33.3, 4.2, 313]),
    food('099999000109', 'KETTLE CREEK', 'CREAMY PEANUT BUTTER, CREAMY', 32, 'g', '2 Tbsp', [594, 21.9, 50, 21.9, 6.3, 9.4, 9.4, 438], { ingredients: 'ROASTED PEANUTS, SUGAR, SALT.' }),
    food('099999000116', 'KETTLE CREEK', 'STRAWBERRIES & CREAM PROTEIN BAR', 60, 'g', 'None', [317, 33.3, 11.7, 36.7, 21.7, 1.7, 5, 367]),
    // Left out: an older label of the first barcode, a label that cannot be right, a product not sold in the US, a supplement measured in IU.
    food('099999000017', 'ORCHARD LANE', 'GREEK YOGURT, VANILLA', 150, 'g', '1 container', [100, 8, 2, 12, 0, 10, 1, 45], { modifiedDate: '6/2/2018', fdcId: 8000017 }),
    food('099999000123', 'BRIGHTSIDE', 'COCOA NIBS', 30, 'g', '3 tbsp', [2000, 13, 43, 33, 30, 0, 26, 0]),
    food('099999000130', 'KIWI COAST', 'MANUKA HONEY', 21, 'g', '1 tbsp', [329, 0.3, 0, 82, 0, 82, 0, 4], { marketCountry: 'New Zealand' }),
    food('099999000147', 'BRIGHTSIDE', 'VITAMIN D DROPS', 400, 'IU', '1 drop', [0, 0, 0, 0]),
  ];
}

/** Map(path under brands/<version>/ -> JSON text) for the sample, and the build report. */
export function sampleIndex(released = '2026-01-01') {
  const kept = new Map();
  const left = {};
  for (const f of sampleFoods()) {
    const r = toRecord(f);
    if (typeof r === 'string') { left[r] = (left[r] || 0) + 1; continue; }
    const had = kept.get(r.g);
    if (had) left['older label of the same barcode'] = (left['older label of the same barcode'] || 0) + 1;
    if (!had || r.when > had.when) kept.set(r.g, r);
  }
  const files = new Map();
  const stats = writeIndex([...kept.values()], released, (path, body) => files.set(path, body));
  return { files, stats, left };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = fileURLToPath(new URL(`./brand-assets/api/portion/brands/${BRANDS.VERSION}/`, import.meta.url));
  rmSync(fileURLToPath(new URL('./brand-assets/', import.meta.url)), { recursive: true, force: true });
  const { files, stats } = sampleIndex();
  for (const [path, body] of files) {
    mkdirSync(dirname(join(out, path)), { recursive: true });
    // The build date changes every day; the committed fixture keeps a fixed one.
    writeFileSync(join(out, path), path === 'meta.json' ? JSON.stringify({ ...JSON.parse(body), built: '2026-01-01' }) : body);
  }
  console.log(`${stats.count} products, ${files.size} files written to ${out}`);
}
