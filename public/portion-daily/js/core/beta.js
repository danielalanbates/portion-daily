// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — bring in diaries from the v0.1 open beta (live 2026-12-11).
//
// v0.1 kept everything in localStorage under `pd.<name>.<key>`:
//   pd.<name>.day.YYYY-MM-DD   [{ meal, name, grams, kcal, protein }]   (kcal, protein for the whole entry)
//   pd.<name>.userFoods        [{ id, name, grams, kcal, protein, carbs, fat, confidence }]  (for `grams`)
//   pd.<name>.start            ISO time of the first Save
//   pd.<name>.offOptIn         "1" when Open Food Facts search was on
// <name> was a free-text box ("you" by default). When a device holds more than
// one name, the one with the most logged days is brought in; the others stay
// untouched in localStorage. Nothing from v0.1 is deleted.

const KEY = /^pd\.(.+)\.(day\.\d{4}-\d{2}-\d{2}|userFoods|start|offOptIn)$/;

function parse(text) {
  if (typeof text !== 'string') return null;
  try { return JSON.parse(text); } catch (e) { return null; }
}
const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round1 = (v) => Math.round(v * 10) / 10;

/** Read v0.1 data from a Storage-like object (`length`, `key(i)`, `getItem`). Null when there is none. */
export function readBeta(storage) {
  if (!storage || typeof storage.length !== 'number') return null;
  const users = new Map();
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    const m = KEY.exec(key || '');
    if (!m) continue;
    const [, name, kind] = m;
    if (!users.has(name)) users.set(name, { name, days: {}, userFoods: [], start: null, offOptIn: false });
    const u = users.get(name);
    const raw = storage.getItem(key);
    if (kind.startsWith('day.')) {
      const list = parse(raw);
      if (Array.isArray(list) && list.length) u.days[kind.slice(4)] = list;
    } else if (kind === 'userFoods') {
      const list = parse(raw);
      if (Array.isArray(list)) u.userFoods = list;
    } else if (kind === 'start') {
      const t = parse(raw);
      if (typeof t === 'string') u.start = t;
    } else if (kind === 'offOptIn') u.offOptIn = raw === '1';
  }
  const best = [...users.values()]
    .filter((u) => Object.keys(u.days).length || u.userFoods.length)
    .sort((a, b) => Object.keys(b.days).length - Object.keys(a.days).length || b.userFoods.length - a.userFoods.length)[0];
  return best ? { ...best, others: users.size - 1 } : null;
}

/** "snacks" -> "Snack": the v2 meal whose name matches, else the old name with a capital. */
function mealName(old, names) {
  const o = String(old || '').trim().toLowerCase();
  const hit = names.find((x) => x.toLowerCase() === o || x.toLowerCase() === o.replace(/s$/, ''));
  return hit || (o ? o[0].toUpperCase() + o.slice(1) : names[0] || 'Meal');
}

/**
 * Merge v0.1 data into a v2 state (mutates and returns it). A day that already has
 * v2 entries is left as it is. Marks `meta.betaImportedAt` so this runs once.
 */
export function mergeBeta(state, beta, now = new Date()) {
  const result = { days: 0, entries: 0, foods: 0 };
  if (!beta) return result;
  const names = state.prefs.meals.names;
  for (const [date, list] of Object.entries(beta.days)) {
    const day = state.days[date];
    if (day && day.entries.length) continue;
    const entries = [];
    list.forEach((e, i) => {
      const grams = n(e && e.grams);
      const kcal = n(e && e.kcal);
      if (!e || !e.name || !grams || grams <= 0 || kcal === null) return;
      const protein = n(e.protein) ?? 0;
      entries.push({
        id: `beta-${date}-${i}`, foodId: null, name: String(e.name).slice(0, 120), brand: '',
        meal: mealName(e.meal, names), grams,
        per100: { kcal: round1((kcal * 100) / grams), protein: round1((protein * 100) / grams), fat: 0, carbs: 0 },
        source: 'beta', at: null,
      });
    });
    if (!entries.length) continue;
    state.days[date] = { ...(day || {}), entries, waterMl: day ? day.waterMl : 0, portions: day ? day.portions : { protein: 0, veg: 0, carbs: 0, fats: 0 }, habits: day ? day.habits : {} };
    result.days++;
    result.entries += entries.length;
  }
  const have = new Set(state.foods.custom.map((f) => f.name.toLowerCase()));
  for (const f of beta.userFoods) {
    const grams = n(f && f.grams) || 100;
    const kcal = n(f && f.kcal);
    if (!f || !f.name || kcal === null || have.has(String(f.name).toLowerCase())) continue;
    const per = (v) => round1(((n(v) ?? 0) * 100) / grams);
    state.foods.custom.push({
      id: `custom:beta-${String(f.id || result.foods)}`, name: String(f.name).slice(0, 120), brand: '', source: 'custom',
      per100: { kcal: per(kcal), protein: per(f.protein), fat: per(f.fat), carbs: per(f.carbs) },
      portions: [{ label: 'your portion', grams }], liquid: false, ingredients: '', categories: '', yieldFactor: null, costPer100: null,
    });
    have.add(String(f.name).toLowerCase());
    result.foods++;
  }
  state.meta.betaImportedAt = now.toISOString();
  state.meta.betaImport = result;
  return result;
}
