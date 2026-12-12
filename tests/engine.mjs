import { estimateDescribe, targets, handPortions, nutrients, sumEntries, isoDate, addDays, mesoTimeline, adherence, dayScore } from "../app/core.js";
import { searchFoods } from "../app/search.js";
import { smooth, weeklyRate, adaptTargets } from "../app/trend.js";
import { makeStore, memoryStorage, users } from "../app/store.js";
import { insights, answer, suggestFoods } from "../app/coach.js";
import { defaultRules } from "../app/rules.js";
import { readFileSync } from "node:fs";
const starter = JSON.parse(readFileSync(new URL("../app/foods.json", import.meta.url)));
const usda = JSON.parse(readFileSync(new URL("../app/foods-usda.json", import.meta.url)));
const all = [...starter, ...usda];
const ok = (n, c) => { if (!c) { console.error("FAIL", n); process.exit(1); } console.log("pass", n); };

// search
ok("search-exact-curated-first", searchFoods(all, "chicken breast")[0].food.id === "chicken-breast");
ok("search-prefix-typing", searchFoods(all, "chick brea")[0].food.id === "chicken-breast");
ok("search-plural", searchFoods(all, "eggs")[0].food.id === "egg");
ok("search-usda-reachable", searchFoods(all, "acerola").length > 0);
ok("search-miss-empty", searchFoods(all, "zzzzqqq").length === 0);
ok("search-favorite-boost", searchFoods(all, "rice", { favorites: new Set(["white-rice"]) })[0].food.id === "white-rice");

// targets + portions
const male = { sex: "male", kg: 80, cm: 180, age: 30, activity: "moderate", goal: "maintain" };
const tg = targets(male);
ok("targets-macro-energy-consistent", Math.abs(tg.protein * 4 + tg.carbs * 4 + tg.fat * 9 - tg.kcal) <= 12);
ok("targets-cut-lower", targets({ ...male, goal: "cut" }).kcal < tg.kcal && targets({ ...male, goal: "surplus" }).kcal > tg.kcal);
ok("targets-adjust-applied", targets({ ...male, kcalAdjust: -150 }).kcal === tg.kcal - 150);
const tiny = targets({ sex: "female", kg: 45, cm: 150, age: 60, activity: "sedentary", goal: "cut" });
ok("targets-safety-floor", tiny.kcal === 1200 && tiny.floored);
ok("hand-portions", handPortions(tg).palms >= 1);

// describe
const d1 = estimateDescribe("3 slices of bread, 2 tbsp peanut butter and a banana", all);
ok("describe-multi", d1.items.length === 3 && d1.items.find(i => i.foodId === "bread").grams === 90 && d1.items.find(i => i.foodId === "peanut-butter").grams === 28);
const d2 = estimateDescribe("fried egg", all);
ok("describe-fried-adds-oil", d2.items.some(i => i.foodId === "olive-oil"));
const d3 = estimateDescribe("zxqv blorp", all);
ok("describe-unknown-low", d3.confidence === "low" && d3.unmatched.length > 0 && d3.kcal === 0);
const d4 = estimateDescribe("1/2 avocado", all);
ok("describe-fraction", d4.items[0].foodId === "avocado" && d4.items[0].grams === 50);
const d5 = estimateDescribe("200 g salmon and 1 cup brown rice", all);
ok("describe-grams-and-cup", d5.items.find(i => i.foodId === "salmon").grams === 200 && d5.items.find(i => i.foodId === "brown-rice").grams === 195);

// nutrients + totals
const n = nutrients(starter.find(f => f.id === "egg"), 100);
ok("nutrients", n.kcal === 143 && n.protein === 12.6);
ok("sum", sumEntries([{ kcal: 100, protein: 5 }, { kcal: 50, protein: 2.5, fiber: 1 }]).kcal === 150);
ok("dates", addDays("2026-12-31", 1) === "2027-01-01" && addDays("2026-03-01", -1) === "2026-02-28");

// trend
const pts = (start, n, kg0, perWeek) => Array.from({ length: n }, (_, i) => ({ date: addDays(start, i), kg: kg0 + perWeek * (i / 7) + (i % 2 ? 0.25 : -0.25) }));
const cut = { ...male, goal: "cut" }, tgc = targets(cut);
ok("trend-needs-data", adaptTargets(cut, pts("2026-11-01", 3, 80, -0.5), tgc, "2026-11-03").status === "need-data");
const good = adaptTargets(cut, pts("2026-11-01", 24, 80, -0.5), tgc, "2026-11-24");
ok("trend-on-track", good.status === "on-track" && good.suggestion === null);
const stall = adaptTargets(cut, pts("2026-11-01", 24, 80, 0), tgc, "2026-11-24");
ok("trend-stall-trims-10pct", stall.status === "stalled" && stall.suggestion.kcalDelta < 0 && Math.abs(stall.suggestion.kcalDelta) <= Math.round(tgc.kcal * 0.1));
const fast = adaptTargets(cut, pts("2026-11-01", 24, 80, -1.4), tgc, "2026-11-24");
ok("trend-too-fast-adds-back", fast.status === "too-fast" && fast.suggestion.kcalDelta > 0);
const sur = adaptTargets({ ...male, goal: "surplus" }, pts("2026-11-01", 24, 80, 0), targets({ ...male, goal: "surplus" }), "2026-11-24");
ok("trend-surplus-stall-adds", sur.status === "too-slow" && sur.suggestion.kcalDelta > 0);
ok("rate-sign", weeklyRate(pts("2026-11-01", 24, 80, -0.5), 21, "2026-11-24") < -0.3);
ok("smooth-dedupes", smooth([{ date: "2026-01-01", kg: 80 }, { date: "2026-01-01", kg: 81 }]).length === 1);

// meso + adherence
ok("meso-timeline", mesoTimeline("cut", new Date().toISOString()).filter(w => w.phase === "diet-break").length === 2);
ok("adherence", adherence([{ kcal: tg.kcal, protein: tg.protein }], tg) === 1 && dayScore({ kcal: 0, protein: 0 }, tg) === null);

// store
const st = memoryStorage();
const a = makeStore(st, "alice"), b = makeStore(st, "bob");
const e1 = a.addEntry("2026-12-01", { name: "Egg", kcal: 70, protein: 6, foodId: "egg", meal: "breakfast" });
ok("store-isolation", a.day("2026-12-01").length === 1 && b.day("2026-12-01").length === 0);
a.updateEntry("2026-12-01", e1.id, { kcal: 80 });
ok("store-update", a.day("2026-12-01")[0].kcal === 80);
a.addEntry("2026-12-02", { name: "Egg", kcal: 70, protein: 6, meal: "breakfast" });
ok("store-streak", a.streak("2026-12-02") === 2 && a.streak("2026-12-04") === 0);
ok("store-copy", a.copyDay("2026-12-02", "2026-12-03") === 1 && a.day("2026-12-03").length === 1);
a.logWeight("2026-12-01", 80); a.logWeight("2026-12-01", 79.5);
ok("store-weight-dedupes", a.weights().length === 1 && a.weights()[0].kg === 79.5);
const dump = a.exportAll(); a.clear();
ok("store-clear", a.day("2026-12-01").length === 0);
a.importAll(dump);
ok("store-roundtrip", a.day("2026-12-01").length === 1 && a.weights().length === 1);
let bad = false; try { a.importAll({ hello: 1 }); } catch { bad = true; }
ok("store-import-validates", bad);
users.setActive(st, "alice"); users.setActive(st, "bob"); users.remove(st, "alice");
ok("users-registry", users.list(st).join() === "bob" && a.day("2026-12-01").length === 0 && users.active(st) === "bob");

// v0.1 → v0.2 migration: live v0.1 data on the same origin must keep working
const legacy = memoryStorage();
legacy.setItem("pd.legacy.day.2026-12-01", JSON.stringify([{ meal: "lunch", name: "Egg", grams: 50, kcal: 70, protein: 6 }, { meal: "dinner", name: "Rice", grams: 150, kcal: 170, protein: 4 }]));
legacy.setItem("pd.legacy.offOptIn", "1");
legacy.setItem("pd.legacy.start", JSON.stringify("2026-11-01T00:00:00.000Z"));
const L = makeStore(legacy, "legacy");
ok("legacy-entries-get-ids", L.day("2026-12-01").every(e => typeof e.id === "string" && e.id.startsWith("legacy-")));
L.updateEntry("2026-12-01", L.day("2026-12-01")[0].id, { grams: 60 });
ok("legacy-entry-editable", L.day("2026-12-01")[0].grams === 60 && L.day("2026-12-01").length === 2);
L.removeEntry("2026-12-01", L.day("2026-12-01")[1].id);
ok("legacy-entry-deletable", L.day("2026-12-01").length === 1);
ok("legacy-offopt-in-kept", L.settings().offOptIn === true);
ok("legacy-start-kept", L.start() === "2026-11-01T00:00:00.000Z");

// coach
const ctx = { profile: { ...male, motive: "fiscal", skill: "beginner" }, tg, totals: { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }, foods: starter, rules: defaultRules(), hour: 9, loggedDays7: 0, streak: 0, weekAdherence: 0 };
ok("coach-start-insight", insights(ctx).some(i => i.id === "start"));
const mid = { ...ctx, totals: { kcal: 1200, protein: 60, carbs: 100, fat: 40, fiber: 8 }, hour: 18 };
const ins = insights(mid);
ok("coach-protein-gap-suggests-foods", ins.some(i => i.id === "protein" && i.foods.length > 0));
ok("coach-suggest-respects-rules", !suggestFoods({ kcal: 800, protein: 80 }, starter, { ...defaultRules(), diet: "vegan" }, { limit: 8 }).some(s => ["chicken-breast", "egg", "greek-yogurt", "salmon"].includes(s.food.id)));
ok("coach-answer-targets", /Mifflin/.test(answer("why is my calorie target this?", ctx).text));
ok("coach-answer-medical-deflects", /clinician|dietitian/.test(answer("I'm pregnant and diabetic, what should I eat", ctx).text));
ok("coach-answer-default", answer("blah", ctx).chips.length > 0);
console.log("engine OK");
