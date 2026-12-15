// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — train the coach's on-device intent model.
//
//   node tools/portion-daily/train_nlu.mjs            train, report, write js/coach/model.json
//   node tools/portion-daily/train_nlu.mjs --check    train and report only (writes nothing)
//   node tools/portion-daily/train_nlu.mjs --dim 2048 try another size
//
// Multinomial logistic regression (softmax) over the hashed features in
// public/portion-daily/js/coach/features.js, trained by stochastic gradient
// descent with a fixed seed, so the same corpus always gives the same model.
// Weights are stored as 8-bit integers; accuracy is reported for the stored
// (quantised) model on lines the trainer never saw.

import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CORPUS } from './nlu-corpus.mjs';
import { featurize, words, FEATURE_VERSION } from '../../public/portion-daily/js/coach/features.js';

const args = process.argv.slice(2);
const flag = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const DIM = Number(flag('--dim', 4096));
const EPOCHS = Number(flag('--epochs', 60));
const CHECK = args.includes('--check');
const MAX_PER_LINE = 14;
const OUT = fileURLToPath(new URL('../../public/portion-daily/js/coach/model.json', import.meta.url));

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** "{a|b} c {d|}" → every combination, sampled evenly down to `cap` lines. */
export function expand(line, cap = MAX_PER_LINE) {
  const parts = line.split(/(\{[^}]*\})/).filter((p) => p !== '');
  let out = [''];
  for (const part of parts) {
    const choices = part.startsWith('{') ? part.slice(1, -1).split('|') : [part];
    const next = [];
    for (const prefix of out) for (const c of choices) next.push(prefix + c);
    out = next;
    if (out.length > 4000) out = out.filter((_, i) => i % Math.ceil(out.length / 4000) === 0);
  }
  out = [...new Set(out.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean))];
  if (out.length <= cap) return out;
  const step = out.length / cap;
  return Array.from({ length: cap }, (_, i) => out[Math.floor(i * step)]);
}

const intents = Object.keys(CORPUS);
const train = [];
const test = [];
for (const [c, name] of intents.entries()) {
  for (const line of CORPUS[name].train) for (const text of expand(line)) train.push({ text, c });
  for (const text of CORPUS[name].test) test.push({ text, c });
}
const counts = intents.map((_, c) => train.filter((e) => e.c === c).length);
for (const e of train) { e.x = featurize(e.text, DIM); e.weight = 1 / Math.sqrt(counts[e.c]); }
for (const e of test) e.x = featurize(e.text, DIM);
const meanWeight = train.reduce((s, e) => s + e.weight, 0) / train.length;
for (const e of train) e.weight /= meanWeight;

const K = intents.length;
const W = new Float64Array(K * DIM);
const B = new Float64Array(K);

function scores(x, w = W, b = B, scale = 1) {
  const s = new Float64Array(K);
  for (let c = 0; c < K; c++) {
    let v = b[c];
    const row = c * DIM;
    for (const [i, xi] of x) v += w[row + i] * scale * xi;
    s[c] = v;
  }
  return s;
}
function softmax(s) {
  let max = -Infinity;
  for (const v of s) if (v > max) max = v;
  let sum = 0;
  const p = Array.from(s, (v) => { const e = Math.exp(v - max); sum += e; return e; });
  return p.map((e) => e / sum);
}

const rand = mulberry32(20261204);
const order = train.map((_, i) => i);
const L2 = 2e-6;
for (let epoch = 0; epoch < EPOCHS; epoch++) {
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const lr = 1.2 / (1 + epoch * 0.08);
  for (const idx of order) {
    const e = train[idx];
    const p = softmax(scores(e.x));
    for (let c = 0; c < K; c++) {
      const g = (p[c] - (c === e.c ? 1 : 0)) * e.weight;
      if (Math.abs(g) < 1e-6) continue;
      const row = c * DIM;
      for (const [i, xi] of e.x) W[row + i] -= lr * (g * xi + L2 * W[row + i]);
      B[c] -= lr * g * 0.1;
    }
  }
}

// Quantise to 8 bits.
let maxAbs = 0;
for (const v of W) if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
const scale = maxAbs / 127;
const Q = new Int8Array(W.length);
for (let i = 0; i < W.length; i++) Q[i] = Math.max(-127, Math.min(127, Math.round(W[i] / scale)));
const bias = Array.from(B, (v) => Math.round(v * 1e4) / 1e4);

function predict(x) {
  const p = softmax(scores(x, Q, bias, scale));
  const ranked = p.map((v, c) => ({ c, p: v })).sort((a, b) => b.p - a.p);
  return ranked;
}
function evaluate(set) {
  let right = 0;
  const wrong = [];
  for (const e of set) {
    const r = predict(e.x);
    e.r = r;
    if (r[0].c === e.c) right += 1; else wrong.push(`  "${e.text}" → ${intents[r[0].c]} (${r[0].p.toFixed(2)}), wanted ${intents[e.c]}`);
  }
  return { accuracy: right / set.length, wrong };
}
const onTrain = evaluate(train);
const onTest = evaluate(test);

// Pick the confidence threshold: the lowest at which a confident answer is wrong at most 3 % of the time.
const MARGIN = 0.12;
let threshold = 0.9;
for (let t = 0.45; t <= 0.9; t += 0.02) {
  const sure = test.filter((e) => e.r[0].p >= t && e.r[0].p - e.r[1].p >= MARGIN);
  const bad = sure.filter((e) => e.r[0].c !== e.c).length;
  if (sure.length && bad / sure.length <= 0.03) { threshold = Math.round(t * 100) / 100; break; }
}
const sure = test.filter((e) => e.r[0].p >= threshold && e.r[0].p - e.r[1].p >= MARGIN);
const sureWrong = sure.filter((e) => e.r[0].c !== e.c).length;

// The words the model has seen. A message made only of words it has never seen is not answered with confidence.
const vocab = [...new Set(train.flatMap((e) => words(e.text)))].filter((w) => w !== '<n>').sort();

const corpusHash = createHash('sha256').update(JSON.stringify(CORPUS)).digest('hex').slice(0, 16);
const model = {
  version: `1.${corpusHash.slice(0, 6)}`,
  featureVersion: FEATURE_VERSION,
  corpus: corpusHash,
  dim: DIM,
  intents,
  examples: train.length,
  heldOut: test.length,
  accuracy: Math.round(onTest.accuracy * 1000) / 1000,
  threshold,
  margin: MARGIN,
  scale,
  vocab,
  bias,
  weights: Buffer.from(Q.buffer).toString('base64'),
};

console.log(`intents ${K}   training lines ${train.length}   held-out lines ${test.length}   buckets ${DIM}`);
console.log(`accuracy: training ${(onTrain.accuracy * 100).toFixed(1)} %   held-out ${(onTest.accuracy * 100).toFixed(1)} %`);
console.log(`threshold ${threshold} (margin ${MARGIN}): confident on ${sure.length}/${test.length} held-out lines, ${sureWrong} of those wrong`);
if (onTest.wrong.length) console.log(`held-out misses:\n${onTest.wrong.join('\n')}`);
if (!CHECK) {
  writeFileSync(OUT, `${JSON.stringify(model)}\n`);
  console.log(`wrote ${OUT} (${Math.round(JSON.stringify(model).length / 1024)} KB)`);
}
