// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — dietary rules, enforced as code. A food is checked against
// the user's presets (allergens, diets) and their own terms, on its name,
// brand, ingredient list and categories. A match blocks the food from search
// results, plans and logging.
//
// LIMIT (shown to the user wherever a filter is on): a word filter lowers the
// chance of logging a food you avoid; it cannot see cross-contamination or an
// ingredient list that is missing or wrong. People with allergies must still
// read the label. `check().unverified` is true when an allergen preset is on
// and the food has no ingredient list to check.

/** Terms the user types themselves, by group. */
export const RULE_GROUPS = [
  { key: 'allergies', label: 'Allergies' },
  { key: 'histamine', label: 'High-histamine foods' },
  { key: 'notKosher', label: 'Not kosher' },
  { key: 'bannedOther', label: 'Other foods to avoid' },
];

/**
 * Ready-made term lists. `except` holds phrases that contain a term but are
 * not that food ("peanut butter" is not dairy butter). `passIf` holds words
 * that, when the food says them of itself ("vegan meatballs"), satisfy a diet
 * preset outright; presets it `includes` inherit that. Allergen presets used
 * on their own have no passIf: a label claim is not checked against them.
 */
export const PRESETS = [
  { id: 'milk', kind: 'allergen', label: 'Milk', terms: ['milk', 'cream', 'butter', 'buttermilk', 'cheese', 'whey', 'casein', 'caseinate', 'lactose', 'lactalbumin', 'yogurt', 'yoghurt', 'ghee', 'curd', 'custard', 'kefir', 'paneer', 'dairy', 'milkfat', 'half and half'],
    except: ['almond milk', 'oat milk', 'soy milk', 'soya milk', 'coconut milk', 'rice milk', 'cashew milk', 'hemp milk', 'pea milk', 'macadamia milk', 'hazelnut milk', 'coconut cream', 'peanut butter', 'almond butter', 'cashew butter', 'nut butter', 'seed butter', 'sunflower butter', 'cocoa butter', 'shea butter', 'apple butter', 'cream of tartar', 'cream of wheat', 'ice cream salt', 'bean curd', 'lemon curd', 'milk thistle'] },
  { id: 'egg', kind: 'allergen', label: 'Eggs', terms: ['egg', 'eggnog', 'albumin', 'albumen', 'mayonnaise', 'meringue', 'ovalbumin', 'lysozyme'], except: ['egg free', 'eggplant'] },
  { id: 'peanut', kind: 'allergen', label: 'Peanuts', terms: ['peanut', 'groundnut', 'arachis'], except: [] },
  { id: 'treenut', kind: 'allergen', label: 'Tree nuts', terms: ['almond', 'walnut', 'cashew', 'pecan', 'pistachio', 'hazelnut', 'filbert', 'macadamia', 'brazil nut', 'pine nut', 'praline', 'marzipan', 'nougat', 'gianduja', 'tree nut', 'nut'],
    except: ['nutmeg', 'coconut', 'water chestnut', 'butternut', 'doughnut', 'donut', 'peanut', 'nut free', 'tiger nut'] },
  { id: 'soy', kind: 'allergen', label: 'Soy', terms: ['soy', 'soya', 'soybean', 'edamame', 'tofu', 'tempeh', 'miso', 'tamari', 'natto'], except: [] },
  { id: 'wheat', kind: 'allergen', label: 'Wheat', terms: ['wheat', 'flour', 'semolina', 'durum', 'spelt', 'farro', 'kamut', 'einkorn', 'bulgur', 'couscous', 'seitan', 'breadcrumb', 'graham'],
    except: ['buckwheat', 'rice flour', 'almond flour', 'coconut flour', 'oat flour', 'corn flour', 'chickpea flour', 'tapioca flour', 'potato flour', 'cassava flour', 'sorghum flour', 'lentil flour'] },
  { id: 'fish', kind: 'allergen', label: 'Fish', terms: ['fish', 'salmon', 'tuna', 'cod', 'haddock', 'trout', 'tilapia', 'anchovy', 'anchovies', 'sardine', 'mackerel', 'herring', 'halibut', 'bass', 'pollock', 'catfish', 'snapper', 'swordfish', 'mahi', 'surimi', 'worcestershire', 'caviar', 'roe'], except: ['shellfish', 'crayfish', 'cuttlefish', 'fish free'] },
  { id: 'shellfish', kind: 'allergen', label: 'Shellfish', terms: ['shellfish', 'shrimp', 'prawn', 'crab', 'lobster', 'crayfish', 'crawfish', 'langoustine', 'krill', 'clam', 'mussel', 'oyster', 'scallop', 'squid', 'calamari', 'octopus', 'cuttlefish', 'abalone', 'cockle', 'whelk', 'escargot'], except: ['oyster mushroom', 'crab apple'] },
  { id: 'sesame', kind: 'allergen', label: 'Sesame', terms: ['sesame', 'tahini', 'benne', 'gomasio'], except: [] },
  { id: 'gluten', kind: 'allergen', label: 'Gluten', terms: ['gluten', 'wheat', 'barley', 'rye', 'malt', 'triticale', 'spelt', 'farro', 'kamut', 'einkorn', 'semolina', 'durum', 'bulgur', 'couscous', 'seitan', 'breadcrumb', 'graham', 'brewer s yeast'],
    except: ['buckwheat', 'gluten free', 'maltodextrin', 'maltitol', 'maltose'] },
  { id: 'celery', kind: 'allergen', label: 'Celery', terms: ['celery', 'celeriac'], except: [] },
  { id: 'mustard', kind: 'allergen', label: 'Mustard', terms: ['mustard'], except: [] },
  { id: 'lupin', kind: 'allergen', label: 'Lupin', terms: ['lupin', 'lupine'], except: [] },
  { id: 'sulphites', kind: 'allergen', label: 'Sulfites', terms: ['sulphite', 'sulfite', 'sulphur dioxide', 'sulfur dioxide', 'metabisulphite', 'metabisulfite'], except: [] },

  { id: 'vegetarian', kind: 'diet', label: 'Vegetarian', passIf: ['vegetarian', 'vegan', 'plant based', 'meatless', 'meat free', 'veggie'], terms: ['beef', 'pork', 'chicken', 'turkey', 'lamb', 'mutton', 'veal', 'venison', 'duck', 'goose', 'bacon', 'ham', 'hamburger', 'cheeseburger', 'hot dog', 'meatball', 'pastrami', 'bratwurst', 'poultry', 'sausage', 'salami', 'pepperoni', 'prosciutto', 'chorizo', 'meat', 'steak', 'jerky', 'gelatin', 'gelatine', 'lard', 'tallow', 'suet', 'rennet', 'fish', 'salmon', 'tuna', 'cod', 'anchovy', 'anchovies', 'sardine', 'shrimp', 'prawn', 'crab', 'lobster', 'clam', 'mussel', 'oyster', 'scallop', 'squid', 'bone broth', 'chicken broth', 'beef broth'],
    except: ['meat free', 'meatless', 'plant based meat', 'vegan', 'vegetarian', 'oyster mushroom', 'beefsteak tomato', 'coconut meat', 'ham free', 'chicken of the woods', 'duck sauce'] },
  { id: 'vegan', kind: 'diet', label: 'Vegan', passIf: ['vegan', 'plant based'], includes: ['vegetarian', 'milk', 'egg'], terms: ['honey', 'beeswax', 'shellac', 'carmine', 'cochineal', 'isinglass', 'collagen', 'royal jelly'], except: ['honeydew'] },
  { id: 'pescatarian', kind: 'diet', label: 'Pescatarian', passIf: ['vegetarian', 'vegan', 'plant based', 'meatless', 'meat free', 'veggie'], terms: ['beef', 'pork', 'chicken', 'turkey', 'lamb', 'mutton', 'veal', 'venison', 'duck', 'goose', 'bacon', 'ham', 'hamburger', 'cheeseburger', 'hot dog', 'meatball', 'pastrami', 'bratwurst', 'poultry', 'sausage', 'salami', 'pepperoni', 'prosciutto', 'chorizo', 'steak', 'jerky', 'lard', 'tallow', 'suet', 'chicken broth', 'beef broth'],
    except: ['meat free', 'meatless', 'vegan', 'vegetarian', 'beefsteak tomato', 'tuna steak', 'salmon steak', 'swordfish steak', 'duck sauce', 'chicken of the woods'] },
  { id: 'halal', kind: 'faith', label: 'Halal-style (no pork, no alcohol)', passIf: ['halal'], terms: ['pork', 'bacon', 'ham', 'lard', 'prosciutto', 'pancetta', 'pepperoni', 'chorizo', 'salami', 'gelatin', 'gelatine', 'wine', 'beer', 'rum', 'vodka', 'whiskey', 'whisky', 'brandy', 'liqueur', 'bourbon', 'sake', 'mirin', 'alcohol'],
    except: ['alcohol free', 'non alcoholic', 'turkey bacon', 'beef bacon', 'turkey ham', 'halal', 'wine vinegar', 'root beer', 'ginger beer', 'sugar alcohol'] },
  { id: 'kosher', kind: 'faith', label: 'Kosher-style (no pork, no shellfish)', passIf: ['kosher'], includes: ['shellfish'], terms: ['pork', 'bacon', 'ham', 'lard', 'prosciutto', 'pancetta', 'pepperoni', 'chorizo', 'salami', 'rabbit', 'catfish', 'eel', 'shark', 'swordfish', 'sturgeon', 'gelatin', 'gelatine'],
    except: ['turkey bacon', 'beef bacon', 'turkey ham', 'kosher gelatin', 'kosher'] },
  { id: 'lowHistamine', kind: 'medical', label: 'Lower-histamine', terms: ['aged cheese', 'parmesan', 'cheddar', 'gouda', 'blue cheese', 'camembert', 'brie', 'sauerkraut', 'kimchi', 'kombucha', 'vinegar', 'soy sauce', 'fish sauce', 'miso', 'tempeh', 'wine', 'beer', 'champagne', 'salami', 'pepperoni', 'prosciutto', 'cured', 'smoked', 'canned tuna', 'anchovy', 'anchovies', 'sardine', 'mackerel', 'herring', 'spinach', 'eggplant', 'avocado', 'tomato', 'ketchup', 'pickle', 'pickled', 'fermented', 'yeast extract', 'bone broth'], except: [] },
];

const PRESET_BY_ID = new Map(PRESETS.map((p) => [p.id, p]));

const presetTerms = (id) => { const p = PRESETS.find((x) => x.id === id); return p ? p.terms : []; };
const presetExcept = (id) => { const p = PRESETS.find((x) => x.id === id); return (p && p.except) || []; };
const MEATS = ['beef', 'pork', 'lamb', 'mutton', 'veal', 'venison', 'bison', 'goat', 'steak', 'hamburger', 'bacon', 'ham', 'sausage', 'salami', 'pepperoni'];

/**
 * Rule groups a person can pick by one name in the food-rule box ("dairy",
 * "fried foods"). Each stands for a list of words, with phrases that contain a
 * word but are not that food (`except`). Picking a group is the same as
 * picking every word in it.
 */
export const CATEGORIES = {
  dairy: { terms: presetTerms('milk'), except: presetExcept('milk') },
  eggs: { terms: presetTerms('egg'), except: presetExcept('egg') },
  gluten: { terms: presetTerms('gluten'), except: presetExcept('gluten') },
  'tree nuts': { terms: presetTerms('treenut'), except: presetExcept('treenut') },
  nuts: { terms: [...presetTerms('treenut'), ...presetTerms('peanut')], except: presetExcept('treenut').filter((x) => x !== 'peanut') },
  seafood: { terms: [...presetTerms('fish'), ...presetTerms('shellfish')], except: ['oyster mushroom', 'crab apple', 'fish free'] },
  shellfish: { terms: presetTerms('shellfish'), except: presetExcept('shellfish') },
  'red meat': { terms: MEATS, except: ['beefsteak tomato', 'turkey bacon', 'turkey ham', 'chicken sausage', 'turkey sausage', 'plant based', 'meatless', 'vegan'] },
  meat: { terms: presetTerms('vegetarian'), except: presetExcept('vegetarian') },
  poultry: { terms: ['chicken', 'turkey', 'duck', 'goose', 'quail', 'poultry', 'cornish game hen'], except: ['chicken of the woods', 'duck sauce'] },
  'processed meat': { terms: ['bacon', 'ham', 'salami', 'pepperoni', 'hot dog', 'frankfurter', 'bologna', 'sausage', 'jerky', 'pastrami', 'corned beef', 'prosciutto', 'chorizo', 'luncheon meat', 'deli meat', 'spam'], except: [] },
  'fried foods': { terms: ['fried', 'fries', 'deep fried', 'tempura', 'fritter', 'hush puppies', 'onion rings', 'chicken nuggets', 'potato chips', 'doughnut', 'donut'], except: ['stir fried', 'oven fried', 'air fried', 'unfried', 'not fried'] },
  alcohol: { terms: ['alcohol', 'alcoholic', 'beer', 'wine', 'vodka', 'whiskey', 'whisky', 'rum', 'gin', 'tequila', 'brandy', 'liqueur', 'bourbon', 'sake', 'cider', 'champagne', 'margarita', 'cocktail'], except: ['alcohol free', 'non alcoholic', 'wine vinegar', 'root beer', 'ginger beer', 'sugar alcohol', 'apple cider vinegar', 'cider vinegar'] },
  'added sugar': { terms: ['candy', 'candies', 'soda', 'soft drink', 'cola', 'cake', 'cookie', 'pastry', 'doughnut', 'donut', 'syrup', 'frosting', 'icing', 'chocolate bar', 'ice cream', 'sweetened', 'sugar', 'honey', 'jam', 'jelly'], except: ['sugar free', 'no sugar added', 'unsweetened', 'sugar snap', 'jelly fish'] },
  caffeine: { terms: ['coffee', 'espresso', 'energy drink', 'cola', 'black tea', 'green tea', 'matcha', 'caffeine', 'yerba mate'], except: ['decaf', 'decaffeinated', 'caffeine free'] },
  'spicy foods': { terms: ['chili', 'chile', 'jalapeno', 'habanero', 'cayenne', 'hot sauce', 'sriracha', 'buffalo', 'chipotle', 'spicy', 'wasabi'], except: ['chili free', 'mild'] },
  'artificial sweeteners': { terms: ['aspartame', 'sucralose', 'saccharin', 'acesulfame', 'neotame', 'advantame'], except: [] },
  soy: { terms: presetTerms('soy'), except: presetExcept('soy') },
  pork: { terms: ['pork', 'bacon', 'ham', 'lard', 'prosciutto', 'pancetta', 'pepperoni', 'chorizo', 'salami'], except: ['turkey bacon', 'beef bacon', 'turkey ham'] },
};
export const CATEGORY_NAMES = Object.keys(CATEGORIES);
export const DAY_LETTERS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Suggestions for the food-rule box, from a fixed list only (groups first,
 * then words that start with what was typed, then words that contain a word
 * starting with it). `words` is RULE_WORDS from data/rule-words.js.
 */
export function suggestRuleWords(typed, words, limit = 6) {
  const q = String(typed || '').toLowerCase().replace(/[^a-z' -]/g, ' ').replace(/\s+/g, ' ').trim();
  if (q.length < 2) return [];
  const starts = (w) => w.startsWith(q);
  const wordStarts = (w) => w.split(' ').some((x) => x.startsWith(q));
  const groups = CATEGORY_NAMES.filter((g) => starts(g) || wordStarts(g)).map((g) => ({ value: g, group: true }));
  const a = words.filter(starts).sort((x, y) => x.length - y.length || x.localeCompare(y));
  const b = words.filter((w) => !starts(w) && wordStarts(w)).sort((x, y) => x.length - y.length || x.localeCompare(y));
  return [...groups, ...[...a, ...b].map((value) => ({ value, group: false }))].slice(0, limit);
}

/** Is `value` something the rule box accepts (a group or a listed word)? */
export function isRuleWord(value, words) {
  const v = String(value || '').toLowerCase().trim();
  return CATEGORIES[v] !== undefined || words.includes(v);
}

/** Meal rules that apply on `dayKey` ('YYYY-MM-DD'); rules without days apply every day. */
export function activeMealRules(mealRules, dayKey) {
  if (!Array.isArray(mealRules)) return [];
  if (!dayKey) return mealRules.filter((r) => !Array.isArray(r.days) || r.days.length === 7);
  const [y, m, d] = String(dayKey).split('-').map(Number);
  const wd = new Date(y, m - 1, d).getDay();
  return mealRules.filter((r) => !Array.isArray(r.days) || r.days.includes(wd));
}

/** "No dairy except greek yogurt · Breakfast · Mon–Fri" */
export function describeRule(rule) {
  const exc = (rule.except || []).length ? ` except ${rule.except.join(', ')}` : '';
  const meal = rule.meal ? ` · ${rule.meal}` : '';
  let days = '';
  if (Array.isArray(rule.days) && rule.days.length && rule.days.length < 7) {
    const set = [...rule.days].sort();
    days = set.join(',') === '1,2,3,4,5' ? ' · weekdays' : set.join(',') === '0,6' ? ' · weekends' : ` · ${set.map((i) => DAY_LETTERS[i]).join(', ')}`;
  }
  return `No ${rule.term}${exc}${meal}${days}`;
}

export function presetById(id) {
  return PRESET_BY_ID.get(id) || null;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Lower-case, accents folded, everything but letters, digits and % becomes one space. */
export function normalizeText(s) {
  return ` ${String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9%À-￿]+/g, ' ')
    .trim()} `;
}

/** A regular-plural-insensitive pattern for one term: "berry" also matches "berries", "tomato" matches "tomatoes". */
function termPattern(term) {
  const t = normalizeText(term).trim();
  if (!t) return null;
  const words = t.split(' ');
  let last = words.pop();
  let tail;
  if (last.length > 3 && last.endsWith('ies')) { last = last.slice(0, -3); tail = '(?:y|ies)'; }
  else if (last.length > 3 && last.endsWith('es') && /(s|x|z|ch|sh|o)es$/.test(last)) { last = last.slice(0, -2); tail = '(?:es)?'; }
  else if (last.length > 3 && last.endsWith('s') && !last.endsWith('ss')) { last = last.slice(0, -1); tail = 's?'; }
  else if (last.length > 3 && /[^aeiou]y$/.test(last)) { last = last.slice(0, -1); tail = '(?:y|ies)'; }
  else if (/(s|x|z|ch|sh|o)$/.test(last)) tail = '(?:es|s)?';
  else tail = 's?';
  const body = [...words.map(escapeRegExp), escapeRegExp(last) + tail].join(' ');
  return body;
}

const patternCache = new Map();
function compiled(term) {
  if (patternCache.has(term)) return patternCache.get(term);
  const body = termPattern(term);
  const entry = body
    ? {
        hit: new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`, 'g'),
        // "gluten free", "free from gluten", "no gluten", "without gluten", "non dairy", "0% milk"
        negated: new RegExp(`(?:(?<![a-z0-9])${body} free(?![a-z0-9])|(?<![a-z0-9])free (?:from|of) ${body}(?![a-z0-9])|(?<![a-z0-9])(?:no|non|without|zero|0%) ${body}(?![a-z0-9]))`, 'g'),
      }
    : null;
  patternCache.set(term, entry);
  return entry;
}

/**
 * Does `term` appear in `text` as a whole word or phrase? A mention that
 * says the food does NOT contain it ("gluten free") does not count; any
 * other mention does ("may contain traces of milk" counts).
 */
export function termMatches(text, term) {
  const c = compiled(term);
  if (!c) return false;
  const hay = text.startsWith(' ') && text.endsWith(' ') ? text : normalizeText(text);
  const stripped = hay.replace(c.negated, ' ');
  c.hit.lastIndex = 0;
  return c.hit.test(stripped);
}

/** A preset and everything it includes, each with the pass-words in force for it. */
function expandPreset(id, inherited = [], seen = new Set()) {
  const p = PRESET_BY_ID.get(id);
  if (!p || seen.has(id)) return [];
  seen.add(id);
  const passIf = [...inherited, ...(p.passIf || [])];
  const out = [{ preset: p, passIf }];
  for (const inc of p.includes || []) out.push(...expandPreset(inc, passIf, seen));
  return out;
}

/**
 * Does one of the person's own rules hit this food? `term` is a word or a rule
 * group (CATEGORIES); `except` holds phrases they allowed ("greek yogurt").
 * Returns the word that matched, or null.
 */
function ruleHit(text, term, except = []) {
  const cat = CATEGORIES[term];
  let hay = text;
  for (const ex of [...(cat ? cat.except : []), ...(Array.isArray(except) ? except : [])]) {
    const c = compiled(ex);
    if (c) hay = hay.replace(c.hit, ' ');
  }
  if (!cat) return termMatches(hay, term) ? term : null;
  for (const t of cat.terms) if (termMatches(hay, t)) return `${term} (${t})`;
  return null;
}

function foodText(food) {
  return normalizeText([food.name, food.brand, food.ingredients, food.categories].filter(Boolean).join(' . '));
}

/**
 * Check one food.
 *   rules:     { presets: [id], allergies: [], histamine: [], notKosher: [], bannedOther: [] }
 *   mealName:  the meal it would be logged to (for per-meal rules), or null
 *   mealRules: [{ meal (null = any meal), term, days?: [0-6], except?: [] }], already narrowed to the day with activeMealRules()
 * Returns { banned, reasons: [{ group, term }], unverified } where unverified
 * means an allergen filter is on but this packaged food has no ingredient list.
 */
export function checkFood(food, rules, mealName = null, mealRules = null) {
  // rules.except: { term: [phrases allowed despite the term] }
  const reasons = [];
  if (!food) return { banned: false, reasons, unverified: false };
  const text = foodText(food);
  const r = rules || {};
  let allergenOn = (r.allergies || []).length > 0;
  // "Not suitable for vegetarians" names the diet without belonging to it.
  const disclaims = /(?:not|un) ?suitable for | not (?:a )?(?:vegan|vegetarian|halal|kosher) /.test(text);

  for (const id of r.presets || []) {
    for (const { preset: p, passIf } of expandPreset(id)) {
      if (p.kind === 'allergen') allergenOn = true;
      if (!disclaims && passIf.some((word) => termMatches(text, word))) continue;
      let hay = text;
      for (const ex of p.except || []) {
        const c = compiled(ex);
        if (c) hay = hay.replace(c.hit, ' ');
      }
      for (const term of p.terms) {
        if (termMatches(hay, term)) { reasons.push({ group: presetById(id).label, term }); break; }
      }
    }
  }
  const exceptions = r.except || {};
  for (const g of RULE_GROUPS) {
    for (const term of r[g.key] || []) {
      const hit = ruleHit(text, term, exceptions[term]);
      if (hit) reasons.push({ group: g.label, term: hit });
    }
  }
  if (Array.isArray(mealRules)) {
    for (const mr of mealRules) {
      if (!mr.term) continue;
      // A rule for one meal needs the meal; a rule for any meal (meal: null, set with days or exceptions) always applies.
      if (mr.meal ? mr.meal !== mealName : false) continue;
      const hit = ruleHit(text, mr.term, mr.except);
      if (hit) reasons.push({ group: mr.meal ? `${mr.meal} rule` : 'Your rule', term: hit });
    }
  }
  const packaged = food.source === 'off' || food.source === 'fdc' || food.source === 'checked';   // Open Food Facts, or a USDA label product (data/brands.js)
  const unverified = allergenOn && packaged && !String(food.ingredients || '').trim() && reasons.length === 0;
  return { banned: reasons.length > 0, reasons, unverified };
}

/** Split a result list into what the user may log and how many were hidden. */
export function filterFoods(foods, rules) {
  const allowed = [];
  let hidden = 0;
  for (const food of foods) {
    const c = checkFood(food, rules);
    if (c.banned) hidden += 1;
    else allowed.push(c.unverified ? { ...food, unverified: true } : food);
  }
  return { allowed, hidden };
}

/** True when any rule is switched on (so the UI can show the "filters are a help, not a guarantee" note). */
export function hasRules(rules, mealRules = []) {
  const r = rules || {};
  return (r.presets || []).length > 0 || RULE_GROUPS.some((g) => (r[g.key] || []).length > 0) || (mealRules || []).length > 0;
}

/** "Milk: whey; Other foods to avoid: cilantro" */
export function describeReasons(reasons) {
  return reasons.map((x) => `${x.group}: ${x.term}`).join('; ');
}
