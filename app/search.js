// Portion Daily — food search. No DOM. © All rights reserved, Daniel Alan Bates. https://batesai.org/portion-daily
// Token search with light stemming. Every query token must match a name token (the last one may be a
// still-being-typed prefix). Ranking favours short, exact, curated (starter / user) foods over long USDA names.

export function tokenize(s) {
  return String(s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
}

export function stem(t) {
  if (t.length > 4 && t.endsWith("ies")) return t.slice(0, -3) + "y";
  if (t.length > 4 && /(ches|shes|sses|xes|oes)$/.test(t)) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1);
  return t;
}

export function buildIndex(foods) {
  return foods.map(f => {
    const toks = tokenize(f.name).map(stem);
    return { f, toks, lname: toks.join(" ") };
  });
}

const SOURCE_BOOST = { user: 6.5, starter: 6, "usda-fdc": 0, off: 0.5 };

function scoreEntry(e, q, opts) {
  let score = 0;
  for (const qt of q) {
    let best = 0;
    for (const t of e.toks) {
      if (t === qt) { best = 3; break; }
      if (qt.length >= 2 && t.startsWith(qt)) best = Math.max(best, 2);
      else if (qt.length >= 4 && t.includes(qt)) best = Math.max(best, 1);
    }
    if (!best) return -1;
    score += best;
  }
  const qs = q.join(" ");
  if (e.lname === qs) score += 6;
  else if (e.lname.startsWith(qs)) score += 3;
  if (e.toks[0] === q[0]) score += 2;
  score -= 0.18 * Math.max(0, e.toks.length - q.length);
  score += SOURCE_BOOST[e.f.source] ?? (String(e.f.id).startsWith("u-") ? 6.5 : 2);
  if (opts.favorites?.has(e.f.id)) score += 1.5;
  const used = opts.recent?.get(e.f.id);
  if (used) score += Math.min(2, used * 0.3);
  return score;
}

export function searchIndex(index, query, opts = {}) {
  const q = tokenize(query).map(stem);
  if (!q.length) return [];
  const limit = opts.limit ?? 25;
  const out = [];
  for (const e of index) {
    const s = scoreEntry(e, q, opts);
    if (s >= 0) out.push({ food: e.f, score: s });
  }
  out.sort((a, b) => b.score - a.score || a.food.name.length - b.food.name.length);
  return out.slice(0, limit);
}

const cache = new WeakMap();
export function indexFor(foods) {
  let ix = cache.get(foods);
  if (!ix) { ix = buildIndex(foods); cache.set(foods, ix); }
  return ix;
}

export function searchFoods(foods, query, opts = {}) {
  return searchIndex(indexFor(foods), query, opts);
}
