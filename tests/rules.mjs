import { evaluate, tagFood, defaultRules } from "../app/rules.js";
import { estimateDescribe } from "../app/core.js";
import foods from "../app/foods.json" with { type: "json" };
const ok = (n, c) => { if (!c) { console.error("FAIL", n); process.exit(1); } console.log("pass", n); };
const R = o => ({ ...defaultRules(), ...o });
const by = id => foods.find(f => f.id === id);

ok("peanut-allergy-blocks-pb", evaluate(by("peanut-butter"), R({ allergens: ["peanut"] })).blocked);
ok("peanut-allergy-allows-almond", !evaluate(by("almonds"), R({ allergens: ["peanut"] })).blocked);
ok("treenut-blocks-almond", evaluate(by("almonds"), R({ allergens: ["treenut"] })).blocked);
ok("milk-allergy-blocks-cheddar", evaluate(by("cheddar"), R({ allergens: ["milk"] })).blocked);
ok("milk-allergy-allows-peanut-butter", !evaluate(by("peanut-butter"), R({ allergens: ["milk"] })).blocked);
ok("milk-allergy-allows-almond-milk", !evaluate(by("almond-milk"), R({ allergens: ["milk"] })).blocked);
ok("milk-allergy-blocks-whey", evaluate(by("whey-protein"), R({ allergens: ["milk"] })).blocked);
ok("egg-allergy-allows-eggplant", !evaluate("grilled eggplant", R({ allergens: ["egg"] })).blocked);
ok("egg-allergy-blocks-egg", evaluate(by("egg"), R({ allergens: ["egg"] })).blocked);
ok("wheat-blocks-bread-pasta", evaluate(by("bread"), R({ allergens: ["wheat"] })).blocked && evaluate(by("pasta"), R({ allergens: ["wheat"] })).blocked);
ok("wheat-allows-rice", !evaluate(by("brown-rice"), R({ allergens: ["wheat"] })).blocked);
// conservative by design: a "gluten-free" label on a pasta is still flagged (labels can be wrong; user can set a manual tag)
ok("gluten-free-pasta-still-flagged", evaluate("gluten-free pasta", R({ allergens: ["wheat"] })).blocked);
ok("shellfish-blocks-shrimp", evaluate(by("shrimp"), R({ allergens: ["shellfish"] })).blocked);
ok("fish-allergy-blocks-salmon-not-shrimp", evaluate(by("salmon"), R({ allergens: ["fish"] })).blocked && !evaluate(by("shrimp"), R({ allergens: ["fish"] })).blocked);
ok("sesame-blocks-hummus", evaluate(by("hummus"), R({ allergens: ["sesame"] })).blocked);
ok("soy-blocks-tofu", evaluate(by("tofu-firm"), R({ allergens: ["soy"] })).blocked);

ok("vegan-blocks-egg-milk-chicken-honey", ["egg", "milk", "chicken-breast", "honey"].every(id => evaluate(by(id), R({ diet: "vegan" })).blocked));
ok("vegan-allows-lentils-oats", ["lentils", "oats", "tofu-firm"].every(id => !evaluate(by(id), R({ diet: "vegan" })).blocked));
ok("vegetarian-allows-egg-blocks-salmon", !evaluate(by("egg"), R({ diet: "vegetarian" })).blocked && evaluate(by("salmon"), R({ diet: "vegetarian" })).blocked);
ok("pescatarian-allows-salmon-blocks-beef", !evaluate(by("salmon"), R({ diet: "pescatarian" })).blocked && evaluate(by("ground-beef-90"), R({ diet: "pescatarian" })).blocked);

ok("kosher-blocks-pork-bacon-shrimp", ["bacon", "pork-loin", "shrimp"].every(id => evaluate(by(id), R({ kosher: true })).blocked));
ok("kosher-allows-chicken-salmon", !evaluate(by("chicken-breast"), R({ kosher: true })).blocked && !evaluate(by("salmon"), R({ kosher: true })).blocked);
const meat = tagFood(by("chicken-breast"));
const mw = evaluate(by("cheddar"), R({ kosher: true }), [meat]);
ok("kosher-meat+dairy-warns-not-blocks", !mw.blocked && mw.reasons.some(r => r.severity === "warn"));

ok("histamine-blocks-cheddar-bacon-wine", ["cheddar", "bacon", "red-wine"].every(id => evaluate(by(id), R({ histamine: true })).blocked));
ok("histamine-allows-chicken-rice", !evaluate(by("chicken-breast"), R({ histamine: true })).blocked && !evaluate(by("white-rice"), R({ histamine: true })).blocked);

ok("banned-list-matches-plural", evaluate("Bananas, ripe", R({ banned: ["banana"] })).blocked);
ok("banned-list-no-substring", !evaluate("Plantain chips", R({ banned: ["plan"] })).blocked);
ok("manual-tags-respected", evaluate({ name: "Mystery bar", tags: ["peanut"] }, R({ allergens: ["peanut"] })).blocked);
ok("ingredients-scanned", evaluate({ name: "Granola bar", ingredients: "oats, honey, almonds, rice syrup" }, R({ allergens: ["treenut"] })).blocked);
ok("no-rules-no-blocks", foods.every(f => !evaluate(f, defaultRules()).blocked));

// describe-your-food must be checkable by the same engine: the description itself is evaluated
ok("describe-text-blockable", evaluate("peanut butter toast", R({ allergens: ["peanut"] })).blocked);
const est = estimateDescribe("2 eggs and bacon", foods);
ok("describe-eggs-bacon-items", est.items.length >= 2 && est.items.some(i => i.foodId === "egg" && i.grams === 100));
console.log("rules OK");
