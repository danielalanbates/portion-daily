// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the language food names must be in (Dec 14 2026: "When the
// user searches for food, it should only return results that are in the
// user's language"). Packaged-food results from Open Food Facts, in Search,
// Describe and Photo, keep only products that have a name in this language.
// The person's own saved foods are always shown, and the app's built-in list
// of common foods is in English. The choice is prefs.foodLanguage: null means
// "this device's language", else one of FOOD_LANGUAGES. It is asked in setup
// and in More → How you track (every setting is a setup answer).

export const FOOD_LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español (Spanish)' },
  { value: 'fr', label: 'Français (French)' },
  { value: 'de', label: 'Deutsch (German)' },
  { value: 'it', label: 'Italiano (Italian)' },
  { value: 'pt', label: 'Português (Portuguese)' },
  { value: 'nl', label: 'Nederlands (Dutch)' },
];
const CODES = new Set(FOOD_LANGUAGES.map((l) => l.value));

/** A stored choice, cleaned: one of FOOD_LANGUAGES or null (the device's language). */
export function cleanFoodLanguage(v) {
  const c = String(v || '').toLowerCase();
  return CODES.has(c) ? c : null;
}

/** This device's first supported language ('en' when none is supported). */
export function deviceLanguage(nav = (typeof navigator !== 'undefined' ? navigator : null)) {
  const list = nav ? [...(nav.languages || []), nav.language].filter(Boolean) : [];
  for (const tag of list) {
    const c = String(tag).toLowerCase().split(/[-_]/)[0];
    if (CODES.has(c)) return c;
  }
  return 'en';
}

/** The language in force for a diary. */
export function foodLanguage(state, nav) {
  return cleanFoodLanguage(state && state.prefs && state.prefs.foodLanguage) || deviceLanguage(nav);
}

export function languageLabel(code) {
  const l = FOOD_LANGUAGES.find((x) => x.value === code);
  return l ? l.label.replace(/\s*\(.*\)$/, '') : 'English';
}

// Every supported language is written in the Latin alphabet, so a name with
// letters from another script (Cyrillic, Greek, Arabic, Hebrew, Thai, Chinese,
// Japanese, Korean and so on) is never in it.
const OTHER_SCRIPT = /[Ͱ-ϿЀ-ԯ֐-ࣿ฀-๿ᄀ-ᇿ぀-ヿ㐀-鿿가-힯豈-﫿]/;

export function latinOnly(name) {
  return !OTHER_SCRIPT.test(String(name || ''));
}

/**
 * The name of an Open Food Facts product in language `lc`, or '' when it has
 * none. A product counts when it has a name in that language
 * (product_name_<lc>), or when that is its main language (lang or lc) and it
 * has a main name. A product whose main language is not given and that has
 * no name in `lc` does not count, so a French or Dutch product never shows
 * for an English user.
 */
export function nameIn(p, lc) {
  if (!p) return '';
  const own = String(p[`product_name_${lc}`] || '').trim();
  const main = String(p.lang || p.lc || '').toLowerCase();
  const name = own || (main === lc ? String(p.product_name || '').trim() : '');
  return nameFits(name, lc) ? name : '';
}

// Words that only one of the supported languages uses in food names. Open
// Food Facts often files a product under the wrong language (Dec 14 2026:
// "Ben et Jerry" and "Ben en Jerry's chocola" were both marked English), so a
// name is also read: one with another language's word and none of this
// language's is left out. Words shared with English food names ("de" in pico
// de gallo, "con" in chili con carne, "latte") are not on the lists.
const MARKERS = {
  en: ['and', 'with', 'flavored', 'flavor', 'cream', 'chocolate', 'cheese', 'milk', 'sauce', 'bar', 'chips'],
  fr: ['et', 'avec', 'aux', 'sans', 'saveur', 'lait', 'glace', 'fromage', 'chocolat', 'sucre', 'beurre'],
  de: ['mit', 'und', 'ohne', 'fur', 'eis', 'milch', 'schokolade', 'kase', 'zucker', 'butter'],
  nl: ['en', 'met', 'zonder', 'chocola', 'melk', 'ijs', 'kaas', 'suiker', 'boter', 'smaak'],
  es: ['sin', 'leche', 'helado', 'sabor', 'queso', 'azucar', 'mantequilla'],
  it: ['senza', 'gelato', 'sapore', 'formaggio', 'zucchero', 'burro', 'cioccolato'],
  pt: ['com', 'sem', 'leite', 'sorvete', 'sabor', 'queijo', 'acucar', 'manteiga'],
};
const MARKER_SETS = Object.fromEntries(Object.entries(MARKERS).map(([k, v]) => [k, new Set(v)]));

function nameWords(name) {
  return String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z]+/).filter(Boolean);
}

/** Is this name written in language `lc` as far as its words show (and in the Latin alphabet)? */
export function nameFits(name, lc) {
  if (!name || !latinOnly(name)) return false;
  const own = MARKER_SETS[lc];
  if (!own) return true;
  const ws = nameWords(name);
  if (ws.some((w) => own.has(w))) return true;
  return !ws.some((w) => Object.entries(MARKER_SETS).some(([k, set]) => k !== lc && set.has(w)));
}
