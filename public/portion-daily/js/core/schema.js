// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the state document: its default, and how any older or
// partial document becomes a valid current one. Shape and field meanings:
// docs/portion-daily/ARCHITECTURE.md ("State"). Pure: no storage, no DOM.

import { cleanAlarms } from '../engine/alarms.js';
import { isDayKey } from './dates.js';
import { cleanFoodLanguage } from '../data/language.js';

export const SCHEMA_VERSION = 2;
export const APP_VERSION = '2.5.0';

const LB_PER_KG = 2.2046226218;
const CM_PER_IN = 2.54;

export function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  // RFC 4122 version 4 from getRandomValues, or Math.random as the last resort.
  const b = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function defaultDay() {
  return {
    entries: [], waterMl: 0, steps: null, activeKcal: null, hunger: null, energy: null, mood: null, sleepH: null,
    habits: {}, portions: { protein: 0, veg: 0, carbs: 0, fats: 0 }, note: '', closed: false,
  };
}

export function defaultState(now = new Date()) {
  const stamp = now.toISOString();
  return {
    version: SCHEMA_VERSION,
    profile: {
      name: '', sex: null, birthDate: null, birthYear: null, heightCm: null, bodyFatPct: null,
      activity: 'light', trainingDaysPerWeek: 0, trainingHoursPerWeek: 0, trainingYears: 0, resistanceTraining: false,
      cycle: false,                 // tracks a menstrual cycle: longer comparison windows (rule B5)
      units: { weight: 'lb', height: 'in', energy: 'kcal', volume: 'floz' },
      screen: {
        answeredAt: null, declined: false, under18: false, minorLocked: false,
        pregnant: false, breastfeeding: false, postnatal8w: false,
        edHistory: false, scoff: [], conditions: [],   // condition ids from engine/safety.js CONDITIONS
        statement: null,          // { kind: 'reviewed' | 'advised', date } — "a clinician has reviewed my plan" (rules D10, S4); lapses after 180 days
        unwell: false,            // unwell mode (rule S21)
        paused: null,             // { since, reasons } — set by a safety monitor (rule S10)
        pauses: [],               // days on which a pause began (a second within 90 days → ED-safe mode)
        edSafe: null,             // { since, via, permanent } — latched ED-safe mode (rule S9)
        edSafeEnded: null,        // day ED-safe mode ended after review; the user stays in the caution group
        fromChat: {},             // { pregnant | breastfeeding | <condition id>: day } set by the coach's safety gate (N11); correctable in More → Health check
        minorLockedVia: null,     // 'chat' when the under-18 lock came from a chat message
        pausesFromChat: [],       // pause days whose only cause was a chat message (correctable, N11)
        logCheck: null,           // { askedAt, answer: null | 'complete' | 'incomplete' } — "is your log complete?" before a low-intake pause (S10)
        prescriberNoticeAt: null, // last day the "contact your prescriber" notice was shown (D8)
      },
    },
    goal: {
      type: 'lose', startDate: null, startWeightKg: null, targetWeightKg: null,
      ratePctPerWeek: null, why: '', identity: '', values: [],
    },
    plan: {
      mode: 'auto',
      tdee: { kcal: null, source: 'formula', confidence: 0, updatedAt: null },
      phase: null,
      phaseHistory: [],
      targets: { kcal: null, proteinG: null, fatG: null, carbsG: null, fiberG: null, waterMl: null, proteinIsFloor: true },
      manualTargets: null,
      custom: { proteinPerKg: null, fatPct: null, waterMl: null }, // the user's choices, clamped by the engine to the allowed ranges
      // The shape of the week (engine/week.js): kind 'flex' (rule I1) or 'refeed' (rule G5); highDays are weekdays, 0 = Sunday.
      cycling: { enabled: false, kind: 'flex', highDays: [], highDeltaKcal: 0 },
      holiday: null,            // { start, end, label, startKg } — a holiday at maintenance, set by the user (rule B7)
      holidayCheck: null,       // { due, end, startKg } — the check-in two weeks after a holiday (rule B7)
      reviews: [],
      nextReviewDate: null,
      // Kept by engine/keeper.js:
      committed: null,          // { signature, phaseId, setOn, kcal, lastChangeDay } — the calorie figure in force until the next review (H1, H4)
      pendingReview: null,      // this week's review, waiting for the user
      offer: null,              // { kind: 'dietBreak' | 'newLoss', since, message, rule }
      offerSnoozedUntil: null,
      notices: [],              // [{ id, date, kind, text, rule, seen }] — what changed and why
      audit: null,              // { phaseId, since } — a logging audit was asked for in this phase (H5)
      dietBreaks: true,         // offer a week at maintenance after every six of deficit (G3)
    },
    prefs: {
      skillLevel: 1,
      trackingMode: 'calories',
      hideNumbers: false,       // the user's own "Hide numbers" switch (rule S9b): log by name and size
      foodLanguage: null,       // packaged-food names shown in this language (data/language.js); null = this device's language
      activityInput: 'steps',   // the Activity card takes 'steps' or 'kcal' (active calories from a watch); recorded only, never added to food (rule M4)
      ladder: { changedAt: null, snoozedUntil: null }, // skill ladder (engine/ladder.js): last change of level, "not now" until
      motivation: { answeredAt: null, scores: { social: 0, fiscal: 0, self: 0, data: 0 }, primary: null, secondary: null },
      coach: { name: 'Coach', tone: 'warm', cloudAI: true, cloudAIChosen: false, checkInWeekday: 1 }, // cloud voice on by default (Dec 2026); cloudAIChosen = the person set the switch themselves
      diet: { style: 'balanced', carbPct: null, fatPct: null },
      meals: { names: ['Breakfast', 'Lunch', 'Snack', 'Dinner'], times: ['07:00', '12:00', '15:30', '18:00'] },
      rules: { presets: [], allergies: [], histamine: [], notKosher: [], bannedOther: [], except: {} }, // except: { term: [allowed phrases] }
      mealRules: [],
      trackers: { water: true, fiber: true, sugar: false, satFat: false, sodium: false, alcohol: false, steps: false, hunger: true, energy: false, mood: false, sleep: false },
      ui: { theme: 'auto', accent: 'green', homeCards: ['coach', 'targets', 'habits', 'meals', 'water'], dayStartHour: 3, largeText: false },
      reminders: { meals: false, mealAlarms: {}, weighIn: false, review: true }, // mealAlarms: { [meal name]: true }, all off by default (engine/alarms.js)
      weighing: { display: null, frequency: 'daily' }, // display: 'full' | 'trendOnly' | null (null = the default for this user, rule S14); frequency: 'daily' | 'weekly' | 'off'
      body: { waist: false, bodyFat: false, photo: false }, // other check-ins the person chose (rules J19, J20); all optional, all off until asked for
      cloudBackup: false,
      balance: { spread: false }, // weekly balance (engine/balance.js): spreading extra calories is opt-in (rule I1)
    },
    foods: { custom: [], favorites: [], recipes: [], savedMeals: [] },
    days: {},
    weights: [],
    body: [],                       // body check-ins, one row a day: { date, waistCm?, bodyFatPct?, photoWhtr? } (rules J19, J20). No photo is ever kept.
    journal: [],
    habits: { active: [] },
    social: { enabled: false, handle: '', emoji: '', code: null, buddies: [], circles: [] },
    money: { currency: 'USD', trackCost: false, stakes: [], wallet: { perDay: 0, rewards: [], ledger: [] } },
    coachLog: [],
    safetyFlags: [],                // { date, code } raised by the coach or the log (rule D6); kept 30 days
    lessons: { done: {} },          // kept for old diaries; the Learn section was removed Dec 13 2026 at Daniel's ask
    meta: { createdAt: stamp, updatedAt: stamp, deviceId: null, appVersion: APP_VERSION, migratedFrom: null, onboardedAt: null, betaImportedAt: null, betaImport: null },
  };
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
const pos = (v) => (num(v) !== null && num(v) > 0 ? num(v) : null);

/**
 * Lay `raw` over `base`: objects merge key by key, arrays and scalars from
 * `raw` win when their type matches the default's. Unknown keys are kept, so
 * a document written by a newer app survives a round trip through an older one.
 */
function overlay(base, raw) {
  if (!isObj(raw)) return base;
  const out = { ...base };
  for (const key of Object.keys(raw)) {
    const b = base[key];
    const r = raw[key];
    if (r === undefined) continue;
    if (!(key in base)) { out[key] = r; continue; }
    if (isObj(b)) out[key] = overlay(b, r);
    else if (Array.isArray(b)) out[key] = Array.isArray(r) ? r : b;
    else if (b === null || r === null) out[key] = r;
    else if (typeof b === typeof r) out[key] = r;
    // a wrong-typed scalar keeps the default
  }
  return out;
}

function cleanPer100(p) {
  const src = isObj(p) ? p : {};
  const out = { kcal: num(src.kcal) ?? 0, protein: num(src.protein) ?? 0, fat: num(src.fat) ?? 0, carbs: num(src.carbs) ?? 0 };
  for (const k of ['fiber', 'sugar', 'satFat', 'sodiumMg', 'alcohol']) {
    const v = num(src[k]);
    if (v !== null) out[k] = v;
  }
  return out;
}

function cleanFood(f, fallbackSource = 'custom') {
  if (!isObj(f) || !f.name) return null;
  // "fdc:" is a USDA label product (data/brands.js). Until v2.5.0 it was not
  // known here, so a starred label food came back as "custom:fdc:…" after a
  // reload and dropped out of Favorites: put those ids back.
  const rawId = String(f.id || '').replace(/^custom:(fdc:\d+)$/, '$1');
  const id = /^(usda|off|fdc|custom|recipe|rest):/.test(rawId) ? rawId : `custom:${rawId || uid()}`;
  return {
    id,
    name: String(f.name).slice(0, 120),
    brand: String(f.brand || '').slice(0, 60),
    source: honestSource(String(f.source || fallbackSource), id, f),
    per100: cleanPer100(f.per100),
    portions: Array.isArray(f.portions)
      ? f.portions.filter((x) => isObj(x) && x.label && pos(x.grams)).map((x) => ({ label: String(x.label).slice(0, 40), grams: Number(x.grams) }))
      : [],
    liquid: !!f.liquid,
    ingredients: String(f.ingredients || '').slice(0, 1500),
    categories: String(f.categories || '').slice(0, 600),
    yieldFactor: pos(f.yieldFactor),
    costPer100: pos(f.costPer100),
    // A food that passed the review keeps what it was checked against (rule Q6); a food offered to everyone keeps where that stands.
    ...(f.source === 'checked' && isObj(f.check) ? { check: { method: String(f.check.method || '').slice(0, 30), on: String(f.check.on || '').slice(0, 10) } } : {}),
    ...(isObj(f.shared) && ['pending', 'approved', 'rejected'].includes(f.shared.state) ? { shared: { state: f.shared.state, reason: String(f.shared.reason || '').slice(0, 400), on: String(f.shared.on || '').slice(0, 10) } } : {}),
  };
}

/**
 * A food's source decides its verified mark (engine/verify.js, rule Q1), so
 * a saved food keeps a verified source only when its id bears it out: USDA
 * data has a "usda:" id, a USDA label an "fdc:" id, and a reviewed product a
 * barcode id ("off:") or a bundled restaurant-dish id ("rest:") with what it
 * was checked against. Anything else is the person's own.
 */
function honestSource(source, id, f) {
  if (source === 'usda' && !id.startsWith('usda:')) return 'custom';
  if (source === 'fdc' && !id.startsWith('fdc:')) return 'custom';
  if (source === 'checked' && !((id.startsWith('off:') || id.startsWith('rest:')) && isObj(f.check))) return 'custom';
  return source;
}

function cleanEntry(e, mealNames) {
  if (!isObj(e) || !e.name) return null;
  const grams = pos(e.grams);
  if (grams === null) return null;
  const out = {
    id: String(e.id || uid()),
    foodId: e.foodId ? String(e.foodId) : null,
    name: String(e.name).slice(0, 120),
    brand: String(e.brand || '').slice(0, 60),
    meal: String(e.meal || mealNames[0] || 'Meal'),
    grams,
    per100: cleanPer100(e.per100),
    source: String(e.source || 'custom'),
    at: typeof e.at === 'string' ? e.at : null,
  };
  if (e.portionLabel) out.portionLabel = String(e.portionLabel).slice(0, 40);
  if (pos(e.qty) !== null) out.qty = Number(e.qty);
  if (e.quick) out.quick = true;
  if (['small', 'regular', 'large'].includes(e.size)) out.size = e.size;
  if (pos(e.baseGrams) !== null) out.baseGrams = Number(e.baseGrams);
  if (pos(e.cost) !== null) out.cost = Number(e.cost);
  return out;
}

function cleanDay(d, mealNames) {
  const base = defaultDay();
  if (!isObj(d)) return base;
  const out = overlay(base, d);
  out.entries = (Array.isArray(d.entries) ? d.entries : []).map((e) => cleanEntry(e, mealNames)).filter(Boolean);
  out.waterMl = Math.max(0, num(d.waterMl) ?? 0);
  { const a = pos(d.activeKcal); out.activeKcal = a !== null && a < 10000 ? Math.round(a) : null; }
  for (const k of ['protein', 'veg', 'carbs', 'fats']) out.portions[k] = Math.max(0, num(out.portions[k]) ?? 0);
  if (!isObj(out.habits)) out.habits = {};
  out.note = typeof d.note === 'string' ? d.note.slice(0, 600) : '';
  return out;
}

function cleanWeights(list) {
  const byDay = new Map();
  for (const w of Array.isArray(list) ? list : []) {
    if (!isObj(w) || !isDayKey(w.date)) continue;
    const kg = pos(w.kg);
    if (kg === null || kg < 20 || kg > 400) continue;
    const row = { date: w.date, kg };
    if (pos(w.waistCm) !== null) row.waistCm = Number(w.waistCm);
    if (pos(w.bodyFatPct) !== null) row.bodyFatPct = Number(w.bodyFatPct);
    if (w.note) row.note = String(w.note).slice(0, 200);
    byDay.set(w.date, row); // the last reading of a day wins
  }
  return [...byDay.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Body check-ins: one row a day, only values a person could have (rules J19, J20). */
function cleanBody(list) {
  const byDay = new Map();
  for (const b of Array.isArray(list) ? list : []) {
    if (!isObj(b) || !isDayKey(b.date)) continue;
    const row = { date: b.date };
    const waist = pos(b.waistCm);
    if (waist !== null && waist >= 40 && waist <= 250) row.waistCm = Math.round(waist * 10) / 10;
    const fat = pos(b.bodyFatPct);
    if (fat !== null && fat >= 3 && fat <= 70) row.bodyFatPct = Math.round(fat * 10) / 10;
    const ratio = pos(b.photoWhtr);
    if (ratio !== null && ratio >= 0.3 && ratio <= 1) row.photoWhtr = Math.round(ratio * 1000) / 1000;
    if (Object.keys(row).length > 1) byDay.set(b.date, { ...(byDay.get(b.date) || {}), ...row });
  }
  return [...byDay.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** Version 1 (Dec 2026 MVP: pounds, settings.targets, days[d].meals) -> version 2 input for `normalize`. */
export function fromV1(raw) {
  const s = isObj(raw.settings) ? raw.settings : {};
  const t = isObj(s.targets) ? s.targets : {};
  const g = isObj(s.goal) ? s.goal : {};
  const m = isObj(s.meals) ? s.meals : {};
  const count = Math.min(8, Math.max(1, num(m.count) ?? 4));
  const names = (Array.isArray(m.names) ? m.names : []).slice(0, count).map(String);
  const times = (Array.isArray(m.times) ? m.times : []).slice(0, count).map(String);

  const weights = (Array.isArray(raw.weights) ? raw.weights : [])
    .filter((w) => isObj(w) && pos(w.lb) !== null)
    .map((w) => ({ date: w.date, kg: Number(w.lb) / LB_PER_KG, ...(pos(w.waistIn) !== null ? { waistCm: Number(w.waistIn) * CM_PER_IN } : {}) }));
  const sorted = [...weights].filter((w) => isDayKey(w.date)).sort((a, b) => (a.date < b.date ? -1 : 1));
  const latestKg = sorted.length ? sorted[sorted.length - 1].kg : null;

  const custom = new Map();
  const favorites = [];
  for (const f of Array.isArray(raw.customFoods) ? raw.customFoods : []) {
    const food = cleanFood(f);
    if (food) custom.set(food.id, food);
  }
  for (const f of Array.isArray(s.staples) ? s.staples : []) {
    const food = cleanFood(f);
    if (!food) continue;
    if (!custom.has(food.id)) custom.set(food.id, food);
    if (!favorites.includes(food.id)) favorites.push(food.id);
  }

  const days = {};
  for (const [date, day] of Object.entries(isObj(raw.days) ? raw.days : {})) {
    const meals = isObj(day) && Array.isArray(day.meals) ? day.meals : [];
    days[date] = {
      entries: meals.map((it) => ({
        id: it.id, foodId: it.code ? `off:${it.code}` : null, name: it.name, brand: '',
        meal: it.meal, grams: it.grams, per100: it.per100, source: it.source || 'custom', at: null,
      })),
    };
  }

  const targetKg = pos(g.targetWeightLb) !== null ? Number(g.targetWeightLb) / LB_PER_KG : null;
  const rateLb = pos(g.rateLbPerWeek);
  const kcal = pos(t.calories);
  return {
    version: 2,
    profile: { units: { weight: 'lb', height: 'in', energy: 'kcal', volume: 'floz' } },
    goal: {
      type: targetKg !== null && latestKg !== null && targetKg > latestKg ? 'gain' : targetKg !== null ? 'lose' : 'maintain',
      startWeightKg: sorted.length ? sorted[0].kg : null,
      startDate: sorted.length ? sorted[0].date : null,
      targetWeightKg: targetKg,
      ratePctPerWeek: rateLb !== null && latestKg ? Math.round(((rateLb / LB_PER_KG) / latestKg) * 1000) / 10 : null,
    },
    plan: {
      mode: kcal !== null ? 'manual' : 'auto',
      manualTargets: kcal !== null
        ? { kcal, proteinG: num(t.protein) ?? 0, fatG: num(t.fat) ?? 0, carbsG: num(t.carbs) ?? 0, fiberG: null, waterMl: null, proteinIsFloor: t.proteinIsFloor !== false }
        : null,
    },
    prefs: {
      skillLevel: 3,
      trackingMode: 'macros',
      meals: names.length ? { names, times: names.map((_, i) => times[i] || '12:00') } : undefined,
      rules: { presets: [], ...(isObj(s.rules) ? s.rules : {}) },
      mealRules: Array.isArray(s.mealRules) ? s.mealRules : [],
    },
    foods: { custom: [...custom.values()], favorites, recipes: [], savedMeals: [] },
    days,
    weights,
    meta: {
      createdAt: isObj(raw.meta) && raw.meta.created ? raw.meta.created : undefined,
      updatedAt: isObj(raw.meta) && raw.meta.updated ? raw.meta.updated : undefined,
      // The UI shows a short "welcome back, finish setup" flow when migratedFrom
      // is 1 and onboardedAt is null; the old targets keep working meanwhile.
      migratedFrom: 1,
      onboardedAt: null,
    },
  };
}

/** Make any current-version (possibly partial or damaged) document valid. */
export function normalize(raw, now = new Date()) {
  const base = defaultState(now);
  const s = overlay(base, isObj(raw) ? raw : {});
  s.version = SCHEMA_VERSION;

  const names = (Array.isArray(s.prefs.meals.names) ? s.prefs.meals.names : []).map((n) => String(n || '').trim().slice(0, 24)).filter(Boolean).slice(0, 8);
  s.prefs.meals.names = names.length ? names : base.prefs.meals.names;
  s.prefs.meals.times = s.prefs.meals.names.map((_, i) => (/^\d{2}:\d{2}$/.test(String((s.prefs.meals.times || [])[i])) ? s.prefs.meals.times[i] : '12:00'));
  s.prefs.reminders.mealAlarms = cleanAlarms(s.prefs.reminders.mealAlarms, s.prefs.meals.names);

  for (const key of ['presets', 'allergies', 'histamine', 'notKosher', 'bannedOther']) {
    s.prefs.rules[key] = (Array.isArray(s.prefs.rules[key]) ? s.prefs.rules[key] : []).map((x) => String(x).toLowerCase().trim()).filter(Boolean);
  }
  const ex = isObj(s.prefs.rules.except) ? s.prefs.rules.except : {};
  s.prefs.rules.except = {};
  for (const [k, v] of Object.entries(ex)) if (Array.isArray(v) && v.length) s.prefs.rules.except[String(k).toLowerCase()] = v.map((x) => String(x).toLowerCase().trim()).filter(Boolean).slice(0, 5);
  // A meal rule: { meal (null = every meal), term, days (null = every day, else 0-6 with Sunday 0), except: [] }.
  s.prefs.mealRules = (Array.isArray(s.prefs.mealRules) ? s.prefs.mealRules : []).filter((r) => isObj(r) && r.term).map((r) => {
    const days = Array.isArray(r.days) ? [...new Set(r.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : null;
    return { meal: r.meal ? String(r.meal) : null, term: String(r.term).toLowerCase().trim(), days: days && days.length && days.length < 7 ? days : null, except: Array.isArray(r.except) ? r.except.map((x) => String(x).toLowerCase().trim()).filter(Boolean).slice(0, 5) : [] };
  }).filter((r) => r.term && (r.meal || r.days || r.except.length));
  s.prefs.skillLevel = Math.min(4, Math.max(0, Math.round(num(s.prefs.skillLevel) ?? 1)));
  if (s.prefs.trackingMode === 'advanced') s.prefs.trackingMode = 'micros';   // the old "Everything" level is now Micronutrients
  if (!['habits', 'portions', 'calories', 'macros', 'micros'].includes(s.prefs.trackingMode)) s.prefs.trackingMode = 'calories';
  s.prefs.hideNumbers = s.prefs.hideNumbers === true;
  s.prefs.activityInput = s.prefs.activityInput === 'kcal' ? 'kcal' : 'steps';
  s.prefs.foodLanguage = cleanFoodLanguage(s.prefs.foodLanguage);
  if (!isObj(s.prefs.ladder)) s.prefs.ladder = { changedAt: null, snoozedUntil: null };
  for (const k of ['changedAt', 'snoozedUntil']) if (!isDayKey(s.prefs.ladder[k])) s.prefs.ladder[k] = null;
  // Cloud voice is on by default. Until the person flips the switch themselves
  // (cloudAIChosen), older diaries that stored the old default (off) move to on.
  // The safety gate (engine/safety.js allow.cloudAI) still keeps it off where needed.
  if (s.prefs.coach.cloudAIChosen !== true) { s.prefs.coach.cloudAIChosen = false; s.prefs.coach.cloudAI = true; }
  else s.prefs.coach.cloudAI = s.prefs.coach.cloudAI === true;
  s.prefs.ui.dayStartHour = Math.min(6, Math.max(0, Math.round(num(s.prefs.ui.dayStartHour) ?? 3)));

  s.foods.custom = (Array.isArray(s.foods.custom) ? s.foods.custom : []).map((f) => cleanFood(f)).filter(Boolean);
  s.foods.favorites = (Array.isArray(s.foods.favorites) ? s.foods.favorites : []).map(String);
  if (!Array.isArray(s.foods.recipes)) s.foods.recipes = [];
  if (!Array.isArray(s.foods.savedMeals)) s.foods.savedMeals = [];

  const days = {};
  for (const [date, day] of Object.entries(isObj(s.days) ? s.days : {})) {
    if (isDayKey(date)) days[date] = cleanDay(day, s.prefs.meals.names);
  }
  s.days = days;
  s.weights = cleanWeights(s.weights);
  s.body = cleanBody(s.body);
  if (!isObj(s.prefs.body)) s.prefs.body = {};
  s.prefs.body = { waist: s.prefs.body.waist === true, bodyFat: s.prefs.body.bodyFat === true, photo: s.prefs.body.photo === true };
  if (!Array.isArray(s.journal)) s.journal = [];
  if (!Array.isArray(s.coachLog)) s.coachLog = [];
  s.coachLog = s.coachLog.slice(-200);
  if (!Array.isArray(s.safetyFlags)) s.safetyFlags = [];
  if (!Array.isArray(s.plan.reviews)) s.plan.reviews = [];
  s.plan.reviews = s.plan.reviews.filter((r) => r && typeof r === 'object' && r.decision && typeof r.decision === 'object');
  // A birth year that arrived as text (an edited backup) would make the age unknown to some rules and known to others.
  const by = Number(s.profile.birthYear);
  s.profile.birthYear = Number.isInteger(by) && by > 1900 && by < 2200 ? by : null;
  if (typeof s.profile.birthDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s.profile.birthDate)) s.profile.birthDate = null;
  if (!Array.isArray(s.plan.phaseHistory)) s.plan.phaseHistory = [];

  if (!s.meta.deviceId) s.meta.deviceId = uid();
  s.meta.appVersion = APP_VERSION;
  return s;
}

/** Any stored document (version 1, version 2, partial, or nothing) -> a valid current state. */
export function migrate(raw, now = new Date()) {
  if (!isObj(raw)) return normalize({}, now);
  const version = num(raw.version) ?? (isObj(raw.settings) ? 1 : SCHEMA_VERSION);
  if (version <= 1) {
    const v2 = fromV1(raw);
    // undefined members would otherwise shadow defaults in overlay()
    return normalize(JSON.parse(JSON.stringify(v2)), now);
  }
  return normalize(raw, now);
}

/** True when `raw` looks like a Portion Daily document of any version (for imports). */
export function looksLikeState(raw) {
  if (!isObj(raw)) return false;
  if (isObj(raw.settings) && isObj(raw.days)) return true; // version 1
  return num(raw.version) !== null && isObj(raw.prefs) && isObj(raw.days);
}
