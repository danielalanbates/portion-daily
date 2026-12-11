// Portion Daily — coach. No DOM. © All rights reserved, Daniel Alan Bates. https://batesai.org/portion-daily
// The conversational shell is templated; every number comes from core.js / trend.js (hard-coded science).
// Same engine for every skill level, different verbosity (docs/COACHING_SCIENCE.md).
import { handPortions, NUDGES } from "./core.js";
import { evaluate } from "./rules.js";

const round = x => Math.round(x);

/** Foods that close a gap, filtered through the user's safety rules. */
export function suggestFoods(remaining, foods, rules, { limit = 4 } = {}) {
  const pool = foods.filter(f => (f.source === "starter" || f.source === "user") && f.kcal > 0 && !evaluate(f, rules).blocked);
  const needP = Math.max(0, remaining.protein), room = Math.max(0, remaining.kcal);
  let ranked;
  if (needP >= 15 && room >= 100) {
    ranked = pool.filter(f => f.p >= 10).map(f => ({ f, s: f.p / Math.max(f.kcal, 1) })).sort((a, b) => b.s - a.s);
  } else if (room >= 120) {
    ranked = pool.filter(f => (f.fiber || 0) >= 2 || f.kcal < 80).map(f => ({ f, s: (f.fiber || 0) + f.p / 5 - f.kcal / 100 })).sort((a, b) => b.s - a.s);
  } else {
    ranked = pool.filter(f => f.kcal < 60).map(f => ({ f, s: -f.kcal })).sort((a, b) => b.s - a.s);
  }
  return ranked.slice(0, limit).map(({ f }) => {
    let g = needP >= 15 ? (Math.min(needP, 35) / Math.max(f.p, 1)) * 100 : Math.min(room, 200) / Math.max(f.kcal, 1) * 100 * 0.6;
    const sv = f.serving?.g;
    if (sv) g = Math.max(sv * 0.5, Math.round(g / sv * 2) / 2 * sv); // snap to half-servings
    g = Math.max(20, Math.min(300, Math.round(g / 5) * 5));
    const k = g / 100;
    return { food: f, grams: g, kcal: round(f.kcal * k), protein: Math.round(f.p * k * 10) / 10 };
  });
}

const motive = p => NUDGES[p.motive] || NUDGES.self;

/**
 * ctx: { profile, tg, totals, weekAdherence, loggedDays7, streak, adapt, hour, foods, rules, meso }
 * -> [{ id, tone: "good"|"info"|"warn", title, text, action? }]
 */
export function insights(ctx) {
  const { profile: p, tg, totals: t } = ctx;
  const out = [];
  const lvl = p.skill || "intermediate";
  const gap = tg.kcal - t.kcal, pGap = round(tg.protein - t.protein);
  const hour = ctx.hour ?? 12;
  const hp = handPortions(tg);

  if (tg.floored) out.push({ id: "floor", tone: "warn", title: "Target held at a safe minimum", text: "Your goal would put intake below a conventional safety floor, so I've held it at the minimum. If you want a faster change, talk to a clinician or registered dietitian first." });

  if (!t.kcal) {
    out.push({ id: "start", tone: "info", title: hour < 11 ? "Start with an anchor meal" : "Nothing logged yet today",
      text: lvl === "beginner" ? `Build your plate: ${hp.palms} palm${hp.palms === 1 ? "" : "s"} of protein, ${hp.cupped} cupped hand${hp.cupped === 1 ? "" : "s"} of carbs, ${hp.thumbs} thumb${hp.thumbs === 1 ? "" : "s"} of fat and a fist or two of vegetables at each meal.`
        : `Target ${tg.kcal} kcal · ${tg.protein} g protein. ~${round(tg.protein / 3)} g protein per meal across three meals is the easy way to hit it.` });
  } else {
    if (gap < -200) out.push({ id: "over", tone: "warn", title: `${-round(gap)} kcal over`, text: "One day doesn't move the trend. Keep your anchor meals tomorrow — don't 'make up' for it by skipping meals." });
    else if (Math.abs(gap) <= 200) out.push({ id: "on", tone: "good", title: "Calories on target", text: pGap > 20 ? `Right on calories. Protein is ~${pGap} g short, so swap carbs/fat for lean protein rather than adding more food.` : "Right on target. Hold the pattern." });
    else if (hour >= 16 && gap > 500) out.push({ id: "under", tone: "info", title: `${round(gap)} kcal still available`, text: "Eating far under target makes the evening harder. Plan a proper dinner and a protein-forward snack." });
    if (pGap > 20 && gap > 100) {
      const s = suggestFoods({ kcal: gap, protein: pGap }, ctx.foods || [], ctx.rules, { limit: 3 });
      if (s.length) out.push({ id: "protein", tone: "info", title: `Protein ~${pGap} g short`, text: "Easy ways to close it: " + s.map(x => `${x.grams} g ${x.food.name.split(",")[0].toLowerCase()} (${x.protein} g)`).join(" · "), foods: s });
    }
    if (hour >= 17 && t.fiber < tg.fiber * 0.6) out.push({ id: "fiber", tone: "info", title: "Fiber is light", text: `${round(t.fiber)} of ${tg.fiber} g so far. Beans, lentils, berries, oats or a big salad all help — and they keep you full.` });
  }

  if (ctx.adapt && ctx.adapt.status !== "need-data" && ctx.adapt.status !== "on-track")
    out.push({ id: "adapt", tone: "warn", title: "Trend check", text: ctx.adapt.message, action: ctx.adapt.suggestion ? { kind: "apply-adapt", label: `Apply ${ctx.adapt.suggestion.kcalDelta > 0 ? "+" : ""}${ctx.adapt.suggestion.kcalDelta} kcal/day`, suggestion: ctx.adapt.suggestion } : null });
  else if (ctx.adapt?.status === "on-track") out.push({ id: "adapt-ok", tone: "good", title: "Trend on track", text: ctx.adapt.message });

  if (ctx.meso?.phase === "diet-break") out.push({ id: "break", tone: "info", title: "Diet break week", text: "Eat at maintenance for the next two weeks. This is part of the plan, not a lapse." });
  if (ctx.streak >= 3) out.push({ id: "streak", tone: "good", title: `${ctx.streak}-day logging streak`, text: "Consistency beats perfection — logging is the habit that makes everything else work." });
  if (lvl === "advanced" && t.kcal) out.push({ id: "adv", tone: "info", title: "Adherence (7d)", text: `Score ${round((ctx.weekAdherence || 0) * 100)}% over ${ctx.loggedDays7} logged day${ctx.loggedDays7 === 1 ? "" : "s"} (60% calories vs target, 40% protein). Spread protein ≥ ~0.4 g/kg per meal across 3–5 meals.` });
  out.push({ id: "nudge", tone: "info", title: { social: "Social nudge", fiscal: "Money nudge", self: "Self-awareness nudge" }[p.motive] || "Nudge", text: motive(p) });
  return out;
}

const MEDICAL = /\b(diabet\w*|insulin|pregnan\w*|breastfeed\w*|eating disorder|anorex\w*|bulimi\w*|binge[- ]eating|kidney|dialysis|medicat\w*|blood pressure|cancer|chemo\w*)\b/;

/** Free-text question → { text, chips[] }. Deterministic; no network. */
export function answer(q, ctx) {
  const s = String(q || "").toLowerCase();
  const { profile: p, tg, totals: t } = ctx;
  const gap = tg.kcal - t.kcal, pGap = round(tg.protein - t.protein);
  const chips = ["What should I eat next?", "How am I doing?", "Why this calorie target?", "I'm stuck — no progress"];
  const fmtS = list => list.map(x => `${x.grams} g ${x.food.name.split(",")[0].toLowerCase()} (${x.kcal} kcal, ${x.protein} g protein)`).join("; ");

  if (MEDICAL.test(s)) return { text: "That's outside what a food diary can safely guide. Please work with your clinician or a registered dietitian — they can set targets for your situation. I can still help you log and keep your data tidy to bring to them.", chips: ["How am I doing?"] };
  if (/(why|how).*(calorie|target|number|macro)|explain.*(target|plan)/.test(s))
    return { text: `Mifflin–St Jeor puts your resting burn at ~${tg.bmr} kcal; with "${p.activity}" activity that's ~${tg.tdee} kcal/day. Goal "${p.goal}" ${p.goal === "cut" ? "subtracts ~18%" : p.goal === "surplus" ? "adds ~12%" : "holds it flat"}${p.kcalAdjust ? `, plus your accepted trend adjustment of ${p.kcalAdjust > 0 ? "+" : ""}${p.kcalAdjust}` : ""} → ${tg.kcal} kcal. Protein ${tg.protein} g (${p.goal === "cut" ? "2.2" : "1.8"} g/kg), fat ${tg.fat} g (≥0.8 g/kg), carbs fill the rest, fiber ~14 g per 1,000 kcal.`, chips };
  if (/(stuck|plateau|stall|not (losing|gaining|working)|no progress)/.test(s)) {
    const a = ctx.adapt;
    return { text: a && a.status !== "need-data" ? a.message : "Stall rule: only call it a stall after 2–3 weeks of flat trend (not scale days). Log weight 3+ times a week and keep logging food — then I can read the trend and adjust by ~10%, not overhaul the plan.", chips };
  }
  if (/(what should i eat|suggest|ideas?|dinner|lunch|breakfast|snack|hungry|craving|eat next)/.test(s)) {
    const sug = suggestFoods({ kcal: gap, protein: pGap }, ctx.foods || [], ctx.rules, { limit: 4 });
    if (gap < 80) return { text: "You're at target. If you're truly hungry, go for volume: water, coffee/tea, cucumber, salad or berries. If it's a craving, wait 15 minutes first — then log whatever you choose.", chips };
    return { text: `You have ~${round(gap)} kcal and ~${Math.max(0, pGap)} g protein left. ${sug.length ? "Good fits that respect your food rules: " + fmtS(sug) + "." : "Log a few more foods and I can suggest fits."} ${/hungry|craving/.test(s) ? "Protein + fiber keeps you fullest per calorie." : ""}`.trim(), chips };
  }
  if (/\bprotein\b/.test(s)) {
    const sug = suggestFoods({ kcal: Math.max(gap, 250), protein: Math.max(pGap, 25) }, ctx.foods || [], ctx.rules, { limit: 3 });
    return { text: `Target ${tg.protein} g (${p.goal === "cut" ? "2.2" : "1.8"} g/kg). So far ${t.protein} g${pGap > 0 ? `, ${pGap} g to go` : " — done"}. ${sug.length && pGap > 0 ? "Options: " + fmtS(sug) + "." : ""}`.trim(), chips };
  }
  if (/(restaurant|eat(ing)? out|takeout|take-out|dining|fast food|party)/.test(s))
    return { text: "Eating out: pick the protein first, ask for sauces on the side, and log it as best you can — a rough entry beats no entry. Use Describe-your-food (e.g. “cheeseburger and fries”) and pick medium if unsure. Plan lighter earlier in the day, don't skip meals.", chips };
  if (/(alcohol|beer|wine|drink|cocktail)/.test(s))
    return { text: "Alcohol is ~7 kcal/g and isn't tracked by the macros, so it hides calories. A beer ≈ 150 kcal, a glass of wine ≈ 125. Log it, and budget it out of carbs/fat — not protein.", chips };
  if (/(weekend|cheat|binge|overate|over ate|ruined|blew it|bad day)/.test(s))
    return { text: "One high day is a rounding error against the weekly trend. Don't compensate by starving tomorrow — resume your anchor meals, log honestly, and let the weekly average do the work.", chips };
  if (/(water|hydrat)/.test(s)) return { text: `A practical start is ~30–35 ml per kg per day — about ${round(p.kg * 0.033 * 10) / 10} L for you, more with heat or training. Urine pale yellow is the check.`, chips };
  if (/(diet break|maintenance break)/.test(s)) return { text: "Every ~8 weeks of a cut, take two weeks at maintenance. It restores adherence and hunger signalling; weight usually holds or ticks up slightly. It's built into your mesocycle.", chips };
  if (/(motivat|discourag|give up|quit|tired of)/.test(s)) return { text: `${motive(p)} Also: shrink the goal, not the habit — log one anchor meal a day and build from there.`, chips };
  if (/(how am i|progress|summary|review|week)/.test(s)) {
    const a = ctx.adapt;
    return { text: `Today: ${t.kcal}/${tg.kcal} kcal, ${t.protein}/${tg.protein} g protein. Last 7 days: ${ctx.loggedDays7} logged, adherence ${round((ctx.weekAdherence || 0) * 100)}%, streak ${ctx.streak}. ${a && a.status !== "need-data" ? a.message : "Weight trend needs ~2 weeks of weigh-ins."}`, chips };
  }
  return { text: "I can help with what to eat next, protein, plateaus, eating out, alcohol, and why your targets are what they are. Ask in your own words.", chips };
}
