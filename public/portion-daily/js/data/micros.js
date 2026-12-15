// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
// Portion Daily — the vitamin and mineral table (foods-micros.json), loaded
// only when the Micronutrients level needs it and kept by the service worker.
// Shape: { source, fields: [micro keys], foods: { fdcId: [values per 100 g] } }.

import { MICROS_COUNT } from './micros-meta.js';

const URL_ = './js/data/foods-micros.json';
let table = null;
let loading = null;

/** True when the app ships vitamin data (the level can be offered). */
export function microsAvailable() { return MICROS_COUNT > 0; }

/** The loaded table, or null before it has loaded. */
export function microsTable() { return table; }

/** Load the table once. Resolves true when it is ready. */
export function loadMicros() {
  if (table) return Promise.resolve(true);
  if (!microsAvailable()) return Promise.resolve(false);
  if (!loading) {
    loading = fetch(URL_)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.fields) && data.foods && typeof data.foods === 'object') table = { fields: data.fields, foods: data.foods };
        return !!table;
      })
      .catch(() => false)
      .finally(() => { loading = null; });
  }
  return loading;
}
