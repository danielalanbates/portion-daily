// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — turning a sentence into numbers for the on-device intent
// model. The trainer (tools/portion-daily/train_nlu.mjs) and the app import
// this same file, so training and use can never drift apart.
//
// Features: word unigrams, word bigrams, and character 3- to 5-grams inside
// each word (which makes the model tolerant of typos and word endings), each
// hashed into a fixed number of buckets. Numbers become a single token so
// "I weigh 180" and "I weigh 92.4" look alike.

export const FEATURE_VERSION = 1;

const NUMBER_WORDS = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|half|a couple|couple|few|several)\b/g;

/** Lower-case, strip punctuation, fold numbers. Returns an array of word tokens. */
export function words(text) {
  return String(text == null ? '' : text)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/\d+(?:[.,:/]\d+)*/g, ' <n> ')
    .replace(NUMBER_WORDS, ' <n> ')
    .replace(/[^a-z<>' ]+/g, ' ')
    .replace(/(^|\s)'+|'+(\s|$)/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 40);
}

/** FNV-1a, 32-bit. */
export function hash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * The feature vector of a sentence as a sparse list: [[bucket, value], ...],
 * L2-normalized. `dim` is the number of buckets (a power of two).
 */
export function featurize(text, dim) {
  const toks = words(text);
  const seen = new Map();
  const add = (key, weight) => {
    const b = hash(key) & (dim - 1);
    seen.set(b, (seen.get(b) || 0) + weight);
  };
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i];
    add(`w:${w}`, 1);
    if (i + 1 < toks.length) add(`b:${w} ${toks[i + 1]}`, 1);
    if (i === 0) add(`first:${w}`, 0.5);
    if (w !== '<n>' && w.length > 3) {
      const padded = `^${w}$`;
      for (let n = 3; n <= 5; n++) {
        for (let j = 0; j + n <= padded.length; j++) add(`c:${padded.slice(j, j + n)}`, 0.4);
      }
    }
  }
  add(`len:${Math.min(4, Math.floor(toks.length / 3))}`, 0.3);
  let norm = 0;
  for (const v of seen.values()) norm += v * v;
  norm = Math.sqrt(norm) || 1;
  return [...seen.entries()].map(([b, v]) => [b, v / norm]);
}
