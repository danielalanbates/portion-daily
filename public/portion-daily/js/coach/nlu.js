// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the trained part of the coach: a small language model that
// runs on the device, offline. It reads what the user typed and decides what
// they mean (one of the intents in model.json); it never writes advice.
//
// The model is a multinomial logistic regression over hashed word and
// character n-gram features, trained by tools/portion-daily/train_nlu.mjs
// from tools/portion-daily/nlu-corpus.mjs. Weights are stored as 8-bit
// integers. Below the confidence threshold the coach asks instead of guessing.

import { featurize, words, FEATURE_VERSION } from './features.js';

let model = null;
let loading = null;

function decode(b64) {
  const bin = atob(b64);
  const out = new Int8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = (bin.charCodeAt(i) << 24) >> 24;
  return out;
}

/** Accept a parsed model.json (used by tests and by loadModel). */
export function useModel(json) {
  if (!json || json.featureVersion !== FEATURE_VERSION) throw new Error('intent model does not match this app version');
  model = { ...json, w: decode(json.weights), known: new Set(json.vocab || []) };
  if (model.w.length !== model.intents.length * model.dim) throw new Error('intent model is damaged');
  return model;
}

/** Fetch and decode the model once. Resolves true when ready, false when it could not be loaded. */
export function loadModel(url = new URL('./model.json', import.meta.url)) {
  if (model) return Promise.resolve(true);
  if (!loading) {
    loading = fetch(url).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then((j) => { useModel(j); return true; })
      .catch(() => { loading = null; return false; });
  }
  return loading;
}

export const modelReady = () => !!model;
export const modelInfo = () => (model ? { version: model.version, intents: model.intents.length, examples: model.examples, accuracy: model.accuracy, threshold: model.threshold } : null);

/**
 * What does the user mean? Returns
 *   { intent, confidence, sure, ranked: [{ intent, p }, ...top 3] }
 * `sure` is false when the best guess is under the model's threshold, or when
 * the top two are too close to call.
 */
export function classify(text) {
  if (!model) return { intent: null, confidence: 0, sure: false, ranked: [] };
  const x = featurize(text, model.dim);
  const k = model.intents.length;
  const scores = new Float64Array(k);
  for (let c = 0; c < k; c++) {
    let s = model.bias[c];
    const row = c * model.dim;
    for (const [b, v] of x) s += model.w[row + b] * model.scale * v;
    scores[c] = s;
  }
  let max = -Infinity;
  for (const s of scores) if (s > max) max = s;
  let sum = 0;
  const p = Array.from(scores, (s) => { const e = Math.exp(s - max); sum += e; return e; });
  const ranked = p.map((e, i) => ({ intent: model.intents[i], p: e / sum })).sort((a, b) => b.p - a.p).slice(0, 3);
  const best = ranked[0];
  // Words the model never saw in training carry no meaning for it: with too few known words it does not guess.
  const toks = words(text).filter((w) => w !== '<n>');
  const knownShare = toks.length ? toks.filter((w) => model.known.has(w)).length / toks.length : (words(text).length ? 1 : 0);
  const sure = knownShare >= 0.5 && best.p >= model.threshold && (ranked.length < 2 || best.p - ranked[1].p >= model.margin);
  return { intent: best.intent, confidence: best.p, sure, ranked, knownShare };
}
