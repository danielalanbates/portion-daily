// Portion Daily core — no DOM. (c) All rights reserved, Daniel Alan Bates.
export function mifflin(sex, kg, cm, age) {
  const s = sex === "female" ? -161 : 5;
  return 10 * kg + 6.25 * cm - 5 * age + s;
}
const ACT = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, athlete: 1.9 };
export function targets(profile) {
  const bmr = mifflin(profile.sex, profile.kg, profile.cm, profile.age);
  const tdee = bmr * (ACT[profile.activity] || 1.55);
  const adj = profile.goal === "cut" ? 0.82 : profile.goal === "surplus" ? 1.12 : 1.0;
  const kcal = Math.round(tdee * adj);
  const protein = Math.round(profile.kg * (profile.goal === "cut" ? 2.2 : 1.8));
  const fat = Math.round(profile.kg * 0.8);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { kcal, protein, fat, carbs, fiber: Math.round(kcal / 1000 * 14) };
}
const UNITS = { g: 1, gram: 1, grams: 1, oz: 28.35, ounce: 28.35, cup: 160, cups: 160, tbsp: 14, tsp: 5, slice: 30, slices: 30, piece: 100, pieces: 100, bowl: 300, bowls: 300, scoop: 30, scoops: 30, can: 340 };
export function estimateDescribe(text, foods) {
  const lower = text.toLowerCase();
  const words = lower.replace(/[^a-z0-9.\s]/g, " ").split(/\s+/).filter(Boolean);
  let grams = 0, qty = 1, matched = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i], n = parseFloat(w);
    if (!isNaN(n) && words[i + 1] && UNITS[words[i + 1]]) { qty = n; grams = n * UNITS[words[i + 1]]; break; }
    if (!isNaN(n) && i === 0) qty = n;
  }
  if (!grams) {
    if (/\b(double|large|big)\b/.test(lower)) grams = 300;
    else if (/\b(small|light|snack)\b/.test(lower)) grams = 120;
    else grams = 200;
    grams *= qty > 1 && qty < 10 ? qty : 1;
  }
  for (const f of foods) {
    const name = f.name.toLowerCase().replace(/[^a-z\s]/g, "");
    if (name.split(/\s+/).some(t => t.length > 3 && lower.includes(t))) matched.push(f);
    if (matched.length >= 3) break;
  }
  const pool = matched.length ? matched : [foods[0]];
  const per = { kcal: 0, p: 0, c: 0, f: 0 };
  for (const f of pool) { per.kcal += f.kcal; per.p += f.p; per.c += f.c; per.f += f.f; }
  const k = grams / 100 / pool.length;
  return {
    grams: Math.round(grams), kcal: Math.round(per.kcal * k),
    protein: Math.round(per.p * k * 10) / 10, carbs: Math.round(per.c * k * 10) / 10,
    fat: Math.round(per.f * k * 10) / 10,
    components: pool.map(f => f.id), confidence: matched.length ? (pool.length > 1 ? "medium" : "high") : "low"
  };
}
export function mesocycle(goal, startISO, adherence) {
  const week = Math.max(1, Math.floor((Date.now() - new Date(startISO).getTime()) / 6048e5) + 1);
  const dietBreak = goal === "cut" && week % 8 === 0;
  const phase = dietBreak ? "diet-break" : goal;
  return { phase, week, note: dietBreak ? "2-week maintenance break" : adherence < 0.7 ? "adherence low: shrink targets, keep anchors" : "on track" };
}
const NUDGE = {
  social: "Tell one person your anchor meal for tomorrow.",
  fiscal: "Home-cooked anchor meals: ~$3 vs ~$14 takeout. Bank the gap.",
  self: "Rate energy 1-5 tonight; chase the pattern, not the number."
};
export function coachReply(profile, totals, tg) {
  const gap = tg.kcal - totals.kcal;
  const pGap = tg.protein - totals.protein;
  const lines = [gap > 300 ? `Room for ~${gap} kcal more today.` : gap < -200 ? `~${-gap} kcal over target — lighter evening, same anchors tomorrow.` : "Calories on target. Hold the pattern."];
  if (pGap > 20) lines.push(`Protein ~${pGap}g short — add a palm-sized portion.`);
  lines.push(NUDGE[profile.motive] || NUDGE.self);
  return lines.join(" ");
}
