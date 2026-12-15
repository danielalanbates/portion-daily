// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved. https://batesai.org
// Portion Daily — food rules picked from a fixed list (autocomplete), rule groups,
// exceptions, meals and days (Daniel, Dec 13 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestRuleWords, isRuleWord, checkFood, activeMealRules, describeRule, CATEGORIES } from '../../public/portion-daily/js/engine/rules.js';
import { RULE_WORDS } from '../../public/portion-daily/js/data/rule-words.js';
import { normalize } from '../../public/portion-daily/js/core/schema.js';

const NONE = { presets: [], allergies: [], histamine: [], notKosher: [], bannedOther: [], except: {} };
const vals = (q) => suggestRuleWords(q, RULE_WORDS).map((x) => x.value);

test('typing "eg" suggests eggs; "eggo" has no match and cannot be picked', () => {
  assert.ok(vals('eg').some((v) => v === 'eggs' || v === 'egg'));
  assert.deepEqual(vals('eggo'), []);
  assert.equal(isRuleWord('eggo', RULE_WORDS), false);
  assert.equal(isRuleWord('no dairy except greek yogurt at breakfast', RULE_WORDS), false);
});

test('groups come first and every group term list is non-empty', () => {
  assert.equal(suggestRuleWords('dai', RULE_WORDS)[0].value, 'dairy');
  assert.equal(suggestRuleWords('dai', RULE_WORDS)[0].group, true);
  for (const [name, c] of Object.entries(CATEGORIES)) assert.ok(c.terms.length > 0, name);
  assert.ok(RULE_WORDS.length > 800 && RULE_WORDS.includes('greek yogurt') && RULE_WORDS.includes('shrimp'));
});

test('a group blocks its foods, and an exception lets one through', () => {
  const dairy = { ...NONE, bannedOther: ['dairy'] };
  assert.equal(checkFood({ name: 'Cheddar cheese' }, dairy).banned, true);
  assert.equal(checkFood({ name: 'Whole milk' }, dairy).banned, true);
  assert.equal(checkFood({ name: 'Peanut butter' }, dairy).banned, false);
  const withExc = { ...dairy, except: { dairy: ['greek yogurt'] } };
  assert.equal(checkFood({ name: 'Greek yogurt, plain' }, withExc).banned, false);
  assert.equal(checkFood({ name: 'Yogurt, plain, whole milk' }, withExc).banned, true);
  const fried = { ...NONE, bannedOther: ['fried foods'] };
  assert.equal(checkFood({ name: 'French fries' }, fried).banned, true);
  assert.equal(checkFood({ name: 'Chicken, stir fried' }, fried).banned, false);
});

test('meal and day rules: weekdays-only, any-meal rules and one-meal rules', () => {
  const rules = [{ meal: null, term: 'fried foods', days: [1, 2, 3, 4, 5], except: [] }, { meal: 'Dinner', term: 'salmon', days: null, except: [] }];
  const mon = activeMealRules(rules, '2026-12-14'); // a Monday
  const sat = activeMealRules(rules, '2026-12-12'); // a Saturday
  assert.equal(checkFood({ name: 'French fries' }, NONE, 'Lunch', mon).banned, true);
  assert.equal(checkFood({ name: 'French fries' }, NONE, 'Lunch', sat).banned, false);
  assert.equal(checkFood({ name: 'Salmon fillet' }, NONE, 'Dinner', sat).banned, true);
  assert.equal(checkFood({ name: 'Salmon fillet' }, NONE, 'Lunch', sat).banned, false);
  assert.equal(describeRule(rules[0]), 'No fried foods · weekdays');
  assert.equal(describeRule({ term: 'dairy', except: ['greek yogurt'], meal: 'Breakfast' }), 'No dairy except greek yogurt · Breakfast');
});

test('schema keeps old one-meal rules and cleans the new fields', () => {
  const s = normalize({ prefs: { mealRules: [{ meal: 'Dinner', term: 'Fish' }, { meal: null, term: 'pork', days: [6, 0, 9] }, { term: 'x' }], rules: { except: { Dairy: ['Greek yogurt'] } } } });
  assert.deepEqual(s.prefs.mealRules, [{ meal: 'Dinner', term: 'fish', days: null, except: [] }, { meal: null, term: 'pork', days: [0, 6], except: [] }]);
  assert.deepEqual(s.prefs.rules.except, { dairy: ['greek yogurt'] });
});
