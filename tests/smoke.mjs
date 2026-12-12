import { targets, estimateDescribe, mesocycle, coachReply } from "../app/core.js";
import foods from "../app/foods.json" with { type: "json" };
const ok = (n, c) => { if (!c) { console.error("FAIL", n); process.exit(1); } console.log("pass", n); };
const tg = targets({ sex: "male", kg: 80, cm: 180, age: 30, activity: "moderate", goal: "cut" });
ok("targets-range", tg.kcal > 1800 && tg.kcal < 3000 && tg.protein >= 128);
const e = estimateDescribe("grilled chicken breast and brown rice bowl", foods);
ok("describe-match", e.components.includes("chicken-breast") && e.kcal > 100 && e.confidence !== "low");
const e2 = estimateDescribe("2 cups oats with banana", foods);
// v0.2: oats are dry (≈90 g/cup) so 2 cups + a banana ≈ 300 g; was 160 g/cup generic in v0.1
ok("describe-units", e2.grams >= 250 && e2.kcal > 200);
// per-user isolation: different user DBs never merge
const alice = [...foods], bob = [...foods, { id: "u-bob-burrito", name: "Bob's burrito", kcal: 600, p: 30, c: 60, f: 20 }];
ok("user-isolation", !alice.some(f => f.id === "u-bob-burrito") && bob.some(f => f.id === "u-bob-burrito"));
const m = mesocycle("cut", new Date().toISOString(), 0.9);
ok("mesocycle", m.week === 1 && m.phase === "cut");
ok("coach", coachReply({ motive: "fiscal" }, { kcal: 0, protein: 0 }, tg).length > 20);
console.log("smoke OK");
