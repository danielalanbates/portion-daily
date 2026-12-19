// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — reviewed restaurant dishes, bundled with the app.
//
// Why this table exists: restaurant menu items are in none of the other
// sources. They are not USDA FoodData Central (no restaurant menus there),
// not USDA Branded Foods (retail packages only), and what Open Food Facts
// holds for them is volunteer-typed — the only "IHOP Big Steak Omelette"
// there claims 1,160 kcal per 100 g, which is physically impossible (pure
// fat is 900), so the app drops it and the search comes back empty. Each
// entry here was read off the restaurant's own published nutrition panel
// and passes engine/verify.js checkNumbers; it carries source 'checked'
// with check { method: 'manufacturer-site', on } like any reviewed food,
// so the food sheet shows the verified mark and search ranks it first.
// Pure functions plus one small table; unit-tested under Node.
//
// Adding a dish: read the numbers off the restaurant's own panel (never a
// third-party aggregator's guess), record the serving weight in grams,
// convert to per-100 g, run checkNumbers, add aliases for how people type
// it INCLUDING the brand-less form, and extend tests/portion-daily/
// restaurants.test.mjs. No invented numbers: a dish without a published
// panel stays out.

import { words, queryWords, covers } from './packaged.js';

/**
 * Reviewed restaurant dishes. per100 is per 100 g eaten; portions[0] is the
 * panel's own serving (what the add form opens on). sodiumMg is per 100 g.
 */
export const RESTAURANTS = [
  {
    id: 'rest:ihop-big-steak-omelette',
    code: null,
    name: 'Big Steak Omelette',
    brand: 'IHOP',
    source: 'checked',
    check: { method: 'manufacturer-site', on: '2026-12-19' },
    per100: { kcal: 182, protein: 11.5, fat: 12.2, carbs: 6.7, sodiumMg: 315 },
    portions: [{ label: '1 omelette (556 g)', grams: 556 }],
    liquid: false,
    ingredients: '',
    categories: 'Omelettes',
    aliases: ['steak omelette', 'ihop steak omelette', 'big steak omelette', 'steak omelet'],
    origin: "IHOP published nutrition (ihop.com, Nov 2026): 1 omelette (556 g) = 1,010 kcal, 64 g protein, 68 g fat, 37 g carbs, 1,750 mg sodium; corroborated by three independent readings of that panel.",
  },
];

/**
 * Reviewed dishes matching a query, best first. Every query word must start
 * a word of the dish's brand, name or aliases; the brand-less form
 * ("steak omelette") still finds the IHOP dish. Pure; never throws.
 */
export function searchRestaurants(query, limit = 5) {
  const q = queryWords(query);
  if (!q.length) return [];
  return RESTAURANTS
    .map((dish) => {
      const text = words(`${dish.brand || ''} ${dish.name} ${(dish.aliases || []).join(' ')}`);
      let score = 0;
      for (const w of q) {
        const at = text.findIndex((t) => covers([t], w));
        if (at < 0) return null;
        // Earlier words and brand-first order rank higher.
        score += 10 + Math.max(0, 6 - at);
      }
      if (queryWords(dish.brand || '').some((w) => q.includes(w))) score += 5;
      return { dish, score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((r) => r.dish);
}
