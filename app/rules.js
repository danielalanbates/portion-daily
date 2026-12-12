// Portion Daily — food safety rules. No DOM. © All rights reserved, Daniel Alan Bates. https://batesai.org/portion-daily
// Closes GAPS #1: allergy / histamine / kosher / diet / banned-food enforcement, as code.
// Tagging is a conservative keyword heuristic on name + ingredients + categories (+ tags the user sets by hand).
// It reduces risk; it is NOT a medical guarantee. The UI says so and tells people to read labels.

export const ALLERGENS = [
  { id: "peanut", label: "Peanuts" },
  { id: "treenut", label: "Tree nuts" },
  { id: "milk", label: "Milk / dairy" },
  { id: "egg", label: "Eggs" },
  { id: "wheat", label: "Wheat / gluten" },
  { id: "soy", label: "Soy" },
  { id: "fish", label: "Fish" },
  { id: "shellfish", label: "Shellfish" },
  { id: "sesame", label: "Sesame" },
];

export const DIETS = [
  { id: "none", label: "No restriction" },
  { id: "pescatarian", label: "Pescatarian" },
  { id: "vegetarian", label: "Vegetarian" },
  { id: "vegan", label: "Vegan" },
];

// [tag, include, exclude] — exclusions are removed from the text before the include test.
const R = (inc, exc) => ({ inc, exc });
const TAGS = {
  peanut: R(/\b(peanuts?|groundnuts?|arachis)\b/, null),
  treenut: R(/\b(almonds?|walnuts?|pecans?|cashews?|pistachios?|hazelnuts?|filberts?|macadamias?|brazil nuts?|pine nuts?|pignoli|chestnuts?|pralines?|marzipan|nutella|gianduja)\b/, /\b(water chestnuts?|nutmeg|butternut)\b/),
  milk: R(/\b(milk|cheese|cheddar|mozzarella|parmesan|parmigiano|yogh?urt|butter|cream|whey|casein|caseinate|ghee|kefir|custard|ice cream|buttermilk|lactose|paneer|ricotta|feta|brie|camembert|gouda|gruyere|halloumi|mascarpone|curds?|cottage cheese|milkshake|latte|cappuccino)\b/,
    /\b(peanut butter|almond butter|nut butter|cashew butter|cocoa butter|shea butter|butter ?beans?|butternut|coconut (milk|cream)|almond milk|soy ?milk|oat milk|rice milk|cashew milk|hemp milk|sunflower (seed )?butter|apple butter|cream of tartar|non[- ]dairy|dairy[- ]free|vegan (cheese|butter)|soy (yogh?urt|cheese))\b/),
  egg: R(/\b(eggs?|omelet+e?s?|mayonnaise|mayo|meringue|albumen|aioli|eggnog|frittata|quiche)\b/, /\b(eggplants?|egg[- ]free|vegan mayo)\b/),
  wheat: R(/\b(wheat|flour|bread|buns?|bagels?|pasta|noodles?|spaghetti|macaroni|couscous|bulgur|semolina|barley|rye|seitan|crackers?|cereal|corn ?flakes|pancakes?|waffles?|muffins?|croissants?|tortillas?|pizza|biscuits?|cakes?|cookies?|farina|durum|spelt|malt|beer|breaded|battered|pitas?|naan|ramen|udon|burgers?|cheeseburgers?|pretzels?|granola|gluten)\b/,
    /\b(gluten[- ]free|rice flour|corn tortillas?|rice noodles?|rice crackers?|rice cakes?|buckwheat|almond flour|coconut flour|chickpea flour|corn ?bread meal)\b/),
  soy: R(/\b(soy|soya|soybeans?|tofu|tempeh|edamame|miso|tamari|shoyu|natto|soy sauce)\b/, null),
  fish: R(/\b(fish|salmon|tuna|cod|haddock|trout|tilapia|sardines?|anchov(y|ies)|mackerel|herring|halibut|bass|snapper|catfish|pollock|swordfish|mahi|sole|flounder|perch|pike|carp|eels?|caviar|roe|monkfish|shark|sushi|sashimi)\b/,
    /\b(fish oil|goldfish|swedish fish|fish[- ]free)\b/),
  shellfish: R(/\b(shrimps?|prawns?|crabs?|lobsters?|crayfish|crawfish|scallops?|clams?|mussels?|oysters?|squid|calamari|octopus|abalone|cockles?|langoustines?|krill)\b/, null),
  sesame: R(/\b(sesame|tahini|halvah?|hummus|gomashio|benne)\b/, null),
  pork: R(/\b(pork|bacon|ham|prosciutto|pancetta|lard|pepperoni|salami|chorizo|gammon|spare ?ribs?|hot ?dogs?|sausages?|bratwurst|mortadella)\b/, /\b(turkey bacon|turkey ham|beef bacon|chicken sausage|turkey sausage|plant[- ]based)\b/),
  poultry: R(/\b(chicken|turkey|duck|goose|quail|hen|poultry|drumsticks?|wings?)\b/, /\b(chicken of the sea)\b/),
  redmeat: R(/\b(beef|steaks?|veal|lamb|mutton|goat|venison|bison|brisket|sirloin|ribeye|meatballs?|meatloaf|jerky|burgers?|cheeseburgers?|liver|hot ?dogs?|sausages?|pastrami|corned beef|ground (beef|meat))\b/, /\b(veggie burgers?|plant[- ]based|bean burgers?|garden burgers?)\b/),
  alcohol: R(/\b(wine|beer|vodka|whisk(e)?y|rum|gin|tequila|liquor|cocktails?|champagne|prosecco|sake|brandy|bourbon|lager|ale|stout|mimosa|margarita)\b/, /\b(non[- ]alcoholic|alcohol[- ]free|root beer|ginger beer|rum extract)\b/),
  gelatin: R(/\b(gelatin|gelatine|marshmallows?|gummy|gummies|jello|aspic)\b/, null),
  honey: R(/\bhoney\b/, null),
  histamine: R(/\b(cheddar|parmesan|parmigiano|gouda|gruyere|swiss cheese|blue cheese|roquefort|stilton|brie|camembert|aged cheese|salami|pepperoni|prosciutto|bacon|ham|sausages?|hot ?dogs?|jerky|chorizo|smoked|cured|sauerkraut|kimchi|kombucha|kefir|yogh?urt|vinegar|pickles?|pickled|miso|soy sauce|tempeh|natto|fish sauce|tuna|mackerel|sardines?|anchov(y|ies)|herring|canned fish|wine|beer|champagne|liquor|tomato(es)?|ketchup|spinach|eggplants?|aubergine|avocados?|chocolate|cocoa|cacao|sushi|sashimi|leftovers?)\b/, /\b(fresh tuna steak|tomato[- ]free)\b/),
};

const NON_KOSHER_FISH = /\b(catfish|eels?|shark|monkfish|sturgeon|caviar)\b/;

export function normalize(s) {
  return String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9\s-]/g, " ").replace(/\s+/g, " ").trim();
}

export function foodText(food) {
  if (typeof food === "string") return food;
  return [food.name, food.brand, food.ingredients, food.categories].filter(Boolean).join(" | ");
}

/** Returns a Set of tags for a food (or free text). `food.tags` set by the user are always included. */
export function tagFood(food) {
  const text = normalize(foodText(food));
  const tags = new Set(typeof food === "object" && Array.isArray(food.tags) ? food.tags : []);
  for (const [tag, { inc, exc }] of Object.entries(TAGS)) {
    const clean = exc ? text.replace(new RegExp(exc.source, "g"), " ") : text;
    if (inc.test(clean)) tags.add(tag);
  }
  if (NON_KOSHER_FISH.test(text)) tags.add("nonkosher-fish");
  if (tags.has("poultry") || tags.has("redmeat") || tags.has("pork")) tags.add("meat");
  if (tags.has("fish") || tags.has("shellfish")) tags.add("seafood");
  return tags;
}

export const defaultRules = () => ({ allergens: [], diet: "none", kosher: false, histamine: false, banned: [] });

export function bannedMatch(text, banned) {
  const t = " " + normalize(text) + " ";
  const hits = [];
  for (const raw of banned || []) {
    const b = normalize(raw);
    if (!b) continue;
    const re = new RegExp(`\\b${b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(s|es)?\\b`);
    if (re.test(t.trim())) hits.push(raw);
  }
  return hits;
}

/**
 * Evaluate a food against the user's rules.
 * -> { ok, blocked, reasons: [{severity: "block"|"warn", rule, text}], tags }
 * `mealTags` (optional): array of tag sets already in the same meal — used for kosher meat+dairy warnings.
 */
export function evaluate(food, rules, mealTags = []) {
  const r = { ...defaultRules(), ...(rules || {}) };
  const tags = tagFood(food);
  const reasons = [];
  const block = (rule, text) => reasons.push({ severity: "block", rule, text });
  const warn = (rule, text) => reasons.push({ severity: "warn", rule, text });
  const label = id => ALLERGENS.find(a => a.id === id)?.label ?? id;

  for (const a of r.allergens) if (tags.has(a)) block("allergy", `Contains or may contain ${label(a).toLowerCase()} (your allergy)`);
  if (r.diet === "vegan") {
    if (tags.has("meat") || tags.has("seafood") || tags.has("gelatin")) block("diet", "Animal product (vegan)");
    else if (tags.has("milk") || tags.has("egg") || tags.has("honey")) block("diet", "Dairy, egg or honey (vegan)");
  } else if (r.diet === "vegetarian") {
    if (tags.has("meat") || tags.has("seafood") || tags.has("gelatin")) block("diet", "Meat, fish or gelatin (vegetarian)");
  } else if (r.diet === "pescatarian") {
    if (tags.has("meat")) block("diet", "Meat (pescatarian)");
  }
  if (r.kosher) {
    if (tags.has("pork")) block("kosher", "Pork is not kosher");
    if (tags.has("shellfish")) block("kosher", "Shellfish is not kosher");
    if (tags.has("nonkosher-fish")) block("kosher", "This fish is not kosher");
    if ((tags.has("poultry") || tags.has("redmeat")) && mealTags.some(t => t.has("milk")))
      warn("kosher", "Meat with dairy in the same meal");
    if (tags.has("milk") && mealTags.some(t => t.has("poultry") || t.has("redmeat")))
      warn("kosher", "Dairy with meat in the same meal");
  }
  if (r.histamine && tags.has("histamine")) block("histamine", "High-histamine or histamine-releasing food");
  const hits = bannedMatch(foodText(food), r.banned);
  for (const h of hits) block("banned", `On your banned list: ${h}`);

  const blocked = reasons.some(x => x.severity === "block");
  return { ok: reasons.length === 0, blocked, reasons, tags };
}

export const rulesActive = rules => {
  const r = { ...defaultRules(), ...(rules || {}) };
  return r.allergens.length > 0 || r.diet !== "none" || r.kosher || r.histamine || r.banned.length > 0;
};

export function describeRules(rules) {
  const r = { ...defaultRules(), ...(rules || {}) };
  const out = [];
  if (r.allergens.length) out.push("Allergies: " + r.allergens.map(a => ALLERGENS.find(x => x.id === a)?.label ?? a).join(", "));
  if (r.diet !== "none") out.push(DIETS.find(d => d.id === r.diet)?.label);
  if (r.kosher) out.push("Kosher");
  if (r.histamine) out.push("Low histamine");
  if (r.banned.length) out.push("Banned: " + r.banned.join(", "));
  return out;
}
