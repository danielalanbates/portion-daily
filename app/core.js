// Portion Daily core — no DOM. © All rights reserved, Daniel Alan Bates. https://batesai.org/portion-daily
// Hard-coded nutrition science (docs/COACHING_SCIENCE.md). The conversational layer may be AI; these numbers are not.
import { searchFoods, tokenize } from "./search.js";

// ---------- dates ----------
export const isoDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function addDays(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  return isoDate(new Date(y, m - 1, d + n));
}
export const daysBetween = (a, b) => {
  const pa = a.split("-").map(Number), pb = b.split("-").map(Number);
  return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 864e5);
};

// ---------- energy + macro targets ----------
export function mifflin(sex, kg, cm, age) {
  const s = sex === "female" ? -161 : 5;
  return 10 * kg + 6.25 * cm - 5 * age + s;
}
export const ACTIVITY = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, athlete: 1.9 };
const GOAL_ADJ = { cut: 0.82, surplus: 1.12, maintain: 1.0 };

export function targets(profile) {
  const bmr = mifflin(profile.sex, profile.kg, profile.cm, profile.age);
  const tdee = bmr * (ACTIVITY[profile.activity] || 1.55);
  const adj = GOAL_ADJ[profile.goal] ?? 1;
  // kcalAdjust = accepted weight-trend adaptation (stall rule, ±10%), see trend.js
  let kcal = Math.round(tdee * adj + (profile.kcalAdjust || 0));
  const floor = profile.sex === "female" ? 1200 : 1500; // never plan below a conventional safety floor
  const floored = kcal < floor;
  if (floored) kcal = floor;
  const protein = Math.round(profile.kg * (profile.goal === "cut" ? 2.2 : 1.8));
  const fat = Math.round(Math.max(profile.kg * 0.8, kcal * 0.2 / 9));
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { kcal, protein, fat, carbs, fiber: Math.round(kcal / 1000 * 14), bmr: Math.round(bmr), tdee: Math.round(tdee), floored };
}

/** Hand-portion guide for beginners: palm ≈ 25 g protein, cupped hand ≈ 25 g carbs, thumb ≈ 10 g fat, fist of veg. */
export function handPortions(tg, meals = 3) {
  const per = Math.max(1, meals);
  const r = x => Math.max(0, Math.round(x * 2) / 2);
  return {
    palms: r(tg.protein / per / 25),
    cupped: r(tg.carbs / per / 25),
    thumbs: r(tg.fat / per / 10),
    fists: 1.5,
  };
}

// ---------- nutrients ----------
export function nutrients(food, grams) {
  const k = grams / 100;
  const r1 = x => Math.round(x * 10) / 10;
  return {
    kcal: Math.round((food.kcal || 0) * k), protein: r1((food.p || 0) * k), carbs: r1((food.c || 0) * k),
    fat: r1((food.f || 0) * k), fiber: r1((food.fiber || 0) * k),
  };
}
export const emptyTotals = () => ({ kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 });
export function sumEntries(entries) {
  const t = emptyTotals();
  for (const e of entries) {
    t.kcal += e.kcal || 0; t.protein += e.protein || 0; t.carbs += e.carbs || 0; t.fat += e.fat || 0; t.fiber += e.fiber || 0;
  }
  return { kcal: Math.round(t.kcal), protein: Math.round(t.protein * 10) / 10, carbs: Math.round(t.carbs * 10) / 10, fat: Math.round(t.fat * 10) / 10, fiber: Math.round(t.fiber * 10) / 10 };
}

// ---------- describe-your-food (offline heuristic; always works) ----------
const NUMWORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5, quarter: 0.25, couple: 2, few: 3 };
export const UNITS = {
  g: 1, gram: 1, grams: 1, kg: 1000, oz: 28.35, ounce: 28.35, ounces: 28.35, lb: 453.6, lbs: 453.6, pound: 453.6,
  cup: 160, cups: 160, tbsp: 14, tablespoon: 14, tablespoons: 14, tsp: 5, teaspoon: 5, teaspoons: 5,
  slice: 30, slices: 30, piece: 100, pieces: 100, bowl: 300, bowls: 300, scoop: 30, scoops: 30, can: 340,
  handful: 30, glass: 240, bottle: 500, ml: 1, serving: null, servings: null,
};
const FILLER = new Set(["of", "my", "some", "homemade", "grilled", "baked", "roasted", "steamed", "boiled", "cooked", "fresh", "plain", "bowl", "plate", "side", "the", "me", "for", "on", "top", "i", "had", "ate", "eating", "just"]);
const SIZE = { large: 1.3, big: 1.3, huge: 1.6, small: 0.7, mini: 0.6, medium: 1, light: 0.8 };
const OILY = /\b(fried|deep|sauteed|sautéed|pan|crispy|stir)\b/;
const SPLIT = /\s*(?:,|;|\band\b|\bwith\b|\bplus\b|&|\+|\bover\b|\bserved on\b)\s*/;

function qtyToken(w) {
  if (/^\d+(\.\d+)?$/.test(w)) return parseFloat(w);
  const m = w.match(/^(\d+)\/(\d+)$/);
  if (m && +m[2]) return +m[1] / +m[2];
  return null;
}

function parseSegment(seg) {
  const words = seg.toLowerCase().replace(/(\d)([a-z])/g, "$1 $2").replace(/[^a-z0-9./\s]/g, " ").split(/\s+/).filter(Boolean);
  let qty = null, unit = null, size = 1, oily = OILY.test(seg.toLowerCase());
  const rest = [];
  let prevWasNum = false;
  for (const w of words) {
    const n = qtyToken(w);
    if (n != null) {
      if (qty != null && prevWasNum && w.includes("/")) qty += n; else if (qty == null) qty = n; else rest.push(w);
      prevWasNum = true; continue;
    }
    prevWasNum = false;
    if (qty == null && NUMWORDS[w] != null && words.length > 1) { qty = NUMWORDS[w]; continue; }
    if (unit == null && qty != null && w in UNITS) { unit = w; continue; }
    if (SIZE[w]) { size = SIZE[w]; continue; }
    if (FILLER.has(w) || OILY.test(w)) continue;
    rest.push(w);
  }
  return { qty, unit, size, oily, phrase: rest.join(" ").trim() };
}

function bestMatch(foods, phrase) {
  if (!phrase) return null;
  let hit = searchFoods(foods, phrase, { limit: 1 })[0];
  if (hit) return hit;
  // progressively relax: drop leading/trailing words, then try each long word alone
  const toks = tokenize(phrase);
  for (let n = toks.length - 1; n >= 1 && !hit; n--) {
    hit = searchFoods(foods, toks.slice(0, n).join(" "), { limit: 1 })[0] || searchFoods(foods, toks.slice(toks.length - n).join(" "), { limit: 1 })[0];
  }
  if (hit) return { ...hit, score: hit.score - 2 };
  return null;
}

function gramsFor(food, p) {
  const sv = food.serving?.g;
  let g;
  if (p.unit && /^cups?$/.test(p.unit) && food.cupG) g = (p.qty ?? 1) * food.cupG;
  else if (p.unit && /^servings?$/.test(p.unit)) g = (p.qty ?? 1) * (sv ?? 100);
  else if (p.unit) g = (p.qty ?? 1) * UNITS[p.unit];
  else if (p.qty != null) g = p.qty * (sv ?? 100);
  else g = sv ?? 150;
  return Math.max(1, Math.round(g * (p.qty == null && !p.unit ? p.size : 1)));
}

/** text → { items:[{foodId,name,grams,kcal,protein,carbs,fat,fiber}], unmatched:[], grams,kcal,protein,carbs,fat,components,confidence } */
export function estimateDescribe(text, foods) {
  const segs = String(text).split(SPLIT).map(s => s.trim()).filter(Boolean);
  const items = [], unmatched = [], scores = [];
  let oily = false;
  for (const seg of segs) {
    const p = parseSegment(seg);
    oily = oily || p.oily;
    const hit = bestMatch(foods, p.phrase);
    if (!hit) { if (p.phrase) unmatched.push(p.phrase); continue; }
    const grams = gramsFor(hit.food, p);
    items.push({ foodId: hit.food.id, name: hit.food.name, grams, ...nutrients(hit.food, grams) });
    scores.push(hit.score);
  }
  if (oily && items.length) {
    const oil = foods.find(f => f.id === "olive-oil");
    if (oil) items.push({ foodId: oil.id, name: "Cooking oil (fried / sautéed)", grams: 10, ...nutrients(oil, 10) });
  }
  const tot = sumEntries(items);
  const total = items.reduce((a, i) => a + i.grams, 0);
  const matchedShare = segs.length ? scores.length / segs.length : 0;
  const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
  const confidence = !scores.length ? "low" : matchedShare === 1 && avg >= 8 ? "high" : matchedShare >= 0.5 ? "medium" : "low";
  return {
    items, unmatched, grams: Math.round(total), kcal: tot.kcal, protein: tot.protein, carbs: tot.carbs, fat: tot.fat, fiber: tot.fiber,
    components: items.map(i => i.foodId), confidence,
  };
}

// ---------- mesocycles ----------
export function mesocycle(goal, startISO, adherence, now = Date.now()) {
  const week = Math.max(1, Math.floor((now - new Date(startISO).getTime()) / 6048e5) + 1);
  const dietBreak = goal === "cut" && (week % 10 === 9 || week % 10 === 0); // 8 weeks cutting, then a 2-week maintenance break
  const phase = dietBreak ? "diet-break" : goal;
  return { phase, week, note: dietBreak ? "2-week maintenance break (eat at maintenance)" : adherence < 0.7 ? "adherence low: shrink targets, keep anchors" : "on track" };
}

/** Plan of phases for the next `weeks`, per docs/COACHING_SCIENCE.md (8 wk cut → 2 wk diet break; surplus → deload every 12th week). */
export function mesoTimeline(goal, startISO, now = Date.now(), weeks = 16) {
  const cur = mesocycle(goal, startISO, 1, now).week;
  const out = [];
  for (let w = 1; w <= weeks; w++) {
    let phase = goal;
    if (goal === "cut" && (w % 10 === 9 || w % 10 === 0)) phase = "diet-break";
    if (goal === "surplus" && w % 12 === 0) phase = "deload";
    out.push({ week: w, phase, current: w === cur });
  }
  return out;
}

// ---------- adherence ----------
export function dayScore(totals, tg) {
  if (!totals.kcal) return null;
  const dev = Math.abs(totals.kcal - tg.kcal) / tg.kcal;
  const kcalScore = Math.max(0, 1 - dev / 0.25);
  const proteinScore = Math.min(1, totals.protein / tg.protein);
  return Math.round((0.6 * kcalScore + 0.4 * proteinScore) * 100) / 100;
}
export function adherence(dayTotals, tg) {
  const s = dayTotals.map(t => dayScore(t, tg)).filter(x => x != null);
  return s.length ? Math.round(s.reduce((a, b) => a + b, 0) / s.length * 100) / 100 : 0;
}

// ---------- coach (v0.1 one-liner, kept for the smoke test and as a compact fallback) ----------
const NUDGE = {
  social: "Tell one person your anchor meal for tomorrow.",
  fiscal: "Home-cooked anchor meals: ~$3 vs ~$14 takeout. Bank the gap.",
  self: "Rate energy 1-5 tonight; chase the pattern, not the number.",
};
export const NUDGES = NUDGE;
export function coachReply(profile, totals, tg) {
  const gap = tg.kcal - totals.kcal;
  const pGap = tg.protein - totals.protein;
  const lines = [gap > 300 ? `Room for ~${gap} kcal more today.` : gap < -200 ? `~${-gap} kcal over target — lighter evening, same anchors tomorrow.` : "Calories on target. Hold the pattern."];
  if (pGap > 20) lines.push(`Protein ~${pGap}g short — add a palm-sized portion.`);
  lines.push(NUDGE[profile.motive] || NUDGE.self);
  return lines.join(" ");
}
