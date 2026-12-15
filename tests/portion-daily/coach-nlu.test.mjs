// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the trained intent model: it is the one built from the
// current corpus, and it understands lines it was never trained on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { CORPUS } from '../../tools/portion-daily/nlu-corpus.mjs';
import { useModel, classify, modelInfo, modelReady } from '../../public/portion-daily/js/coach/nlu.js';
import { words, featurize, hash } from '../../public/portion-daily/js/coach/features.js';

const json = JSON.parse(readFileSync(new URL('../../public/portion-daily/js/coach/model.json', import.meta.url), 'utf8'));

test('features: numbers fold, punctuation goes, vectors are unit length', () => {
  assert.deepEqual(words('I weigh 196.4 lb today!'), ['i', 'weigh', '<n>', 'lb', 'today']);
  assert.deepEqual(words("What's LEFT, coach?"), ["what's", 'left', 'coach']);
  assert.deepEqual(words('two eggs'), ['<n>', 'eggs']);
  assert.deepEqual(words(''), []);
  assert.equal(hash('abc'), hash('abc'));
  const x = featurize('how many calories do i have left', 2048);
  const norm = Math.sqrt(x.reduce((s, [, v]) => s + v * v, 0));
  assert.ok(Math.abs(norm - 1) < 1e-9);
  assert.ok(x.every(([b]) => b >= 0 && b < 2048));
  assert.deepEqual(featurize('', 2048).length, 1);       // only the length feature
});

test('the shipped model was trained from the current corpus', () => {
  const corpusHash = createHash('sha256').update(JSON.stringify(CORPUS)).digest('hex').slice(0, 16);
  assert.equal(json.corpus, corpusHash, 'run: node tools/portion-daily/train_nlu.mjs --dim 2048');
  assert.deepEqual(json.intents, Object.keys(CORPUS));
  assert.ok(JSON.stringify(json).length < 200 * 1024, 'the model stays small enough for a phone');
});

test('before the model loads the coach does not guess', () => {
  assert.equal(modelReady(), false);
  assert.deepEqual(classify('hello'), { intent: null, confidence: 0, sure: false, ranked: [] });
  assert.throws(() => useModel({ ...json, featureVersion: 999 }));
  assert.throws(() => useModel({ ...json, weights: json.weights.slice(0, 100) }));
});

test('held-out lines: at least 93 % right, and confident answers are almost never wrong', () => {
  useModel(json);
  assert.equal(modelReady(), true);
  assert.equal(modelInfo().intents, Object.keys(CORPUS).length);
  let total = 0; let right = 0; let sure = 0; let sureWrong = 0;
  for (const [intent, set] of Object.entries(CORPUS)) {
    for (const line of set.test) {
      const r = classify(line);
      total += 1;
      if (r.intent === intent) right += 1;
      if (r.sure) { sure += 1; if (r.intent !== intent) sureWrong += 1; }
      assert.ok(r.ranked.length === 3 && r.ranked[0].p >= r.ranked[1].p);
    }
  }
  assert.ok(right / total >= 0.93, `held-out accuracy ${(right / total * 100).toFixed(1)} %`);
  assert.ok(sure / total >= 0.85, `confident on ${sure}/${total}`);
  assert.ok(sureWrong / sure <= 0.04, `${sureWrong} confident mistakes of ${sure}`);
  assert.equal(Math.round(right / total * 1000) / 1000, json.accuracy, 'the accuracy written in the model is the accuracy it has');
});

test('everyday messages land on the right intent', () => {
  const cases = {
    'hey': 'greet', 'how many calories are left': 'left', 'what should i eat for lunch': 'eat_next', 'i had 3 eggs for breakfast': 'log_food',
    'i weigh 182 this morning': 'log_weight', 'why is the scale up today': 'scale_up', 'i overate last night': 'lapse', 'plan my meals': 'plan_day',
    'thank you': 'thanks', 'what phase am i in': 'phase', 'i want to give up': 'motivation', 'tracking is exhausting': 'burden',
    'how do i keep it off': 'maintenance', 'who are you': 'identity', 'is my data private': 'privacy', 'undo': 'undo', 'yes': 'yes', 'no': 'no',
  };
  for (const [text, intent] of Object.entries(cases)) assert.equal(classify(text).intent, intent, text);
  // typos still land
  assert.equal(classify('how many calries do i hav left').intent, 'left');
  assert.equal(classify('what shoud i eat for dinnr').intent, 'eat_next');
  // nonsense is not answered with confidence
  // nonsense is never answered as if it were understood: unsure, or recognized as off-topic
  for (const junk of ['zxqv wplk', 'qwerty uiop asdf', 'blorp', '', '   ', 'флорп']) { const r = classify(junk); assert.ok(!r.sure || r.intent === 'other', `${junk} → ${r.intent}`); }
  // vague follow-ups are their own intent, answered from the conversation so far
  for (const text of ['why', 'tell me more', 'how so']) assert.equal(classify(text).intent, 'more', text);
});
