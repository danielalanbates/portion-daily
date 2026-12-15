// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — small SVG charts. No library: a line chart for the weight
// trend and a bar chart for daily values. Each chart has a text alternative
// (aria-label) that states what it shows, and colors come from styles.css.

import { svg, h } from './dom.js';
import { diffDays, parseDay } from '../core/dates.js';

const W = 560;
const H = 220;
const PAD = { top: 12, right: 12, bottom: 26, left: 44 };

function niceRange(min, max, minSpan) {
  let lo = min;
  let hi = max;
  if (hi - lo < minSpan) { const mid = (hi + lo) / 2; lo = mid - minSpan / 2; hi = mid + minSpan / 2; }
  const pad = (hi - lo) * 0.08;
  return [lo - pad, hi + pad];
}

function ticks(lo, hi, count = 4) {
  const span = hi - lo;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

function shortDate(key) {
  return parseDay(key).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * Weight chart: readings as dots, the trend as a line, an optional goal line.
 *   points: [{ date, value, trend }] (values already in the user's unit)
 *   from, to: day keys for the x axis
 *   goal: number | null, unit: 'lb' | 'kg', label: accessible description
 *   showDots: false hides single readings ("trend only" view)
 */
export function trendChart({ points, from, to, goal = null, unit = '', label = '', showDots = true }) {
  if (points.length < 2) return null;
  const days = Math.max(1, diffDays(from, to));
  const values = points.flatMap((p) => (showDots ? [p.value, p.trend] : [p.trend]));
  if (Number.isFinite(goal)) values.push(goal);
  const [lo, hi] = niceRange(Math.min(...values), Math.max(...values), unit === 'kg' ? 2 : 4);
  const x = (date) => PAD.left + (diffDays(from, date) / days) * (W - PAD.left - PAD.right);
  const y = (v) => PAD.top + (1 - (v - lo) / (hi - lo)) * (H - PAD.top - PAD.bottom);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.trend).toFixed(1)}`).join(' ');
  const yTicks = ticks(lo, hi, 4);
  const xLabels = [from, to];
  if (days >= 21) xLabels.splice(1, 0, points[Math.floor(points.length / 2)].date);
  return svg('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label },
    yTicks.map((t) => svg('line', { class: 'chart-grid', x1: PAD.left, x2: W - PAD.right, y1: y(t), y2: y(t) })),
    yTicks.map((t) => svg('text', { class: 'chart-label', x: PAD.left - 6, y: y(t) + 4, 'text-anchor': 'end' }, String(t))),
    xLabels.map((d, i) => svg('text', { class: 'chart-label', x: x(d), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === xLabels.length - 1 ? 'end' : 'middle' }, shortDate(d))),
    Number.isFinite(goal) ? svg('line', { class: 'chart-target', x1: PAD.left, x2: W - PAD.right, y1: y(goal), y2: y(goal) }) : null,
    showDots ? points.map((p) => svg('circle', { class: 'chart-dot', cx: x(p.date), cy: y(p.value), r: 2.6 })) : null,
    svg('path', { class: 'chart-line', d: line }));
}

/**
 * Bar chart of one value per day.
 *   bars: [{ date, value, muted }] — muted bars are days that do not count (not fully logged)
 *   target: number | null draws the target line; band: share (0.1 = ±10 %) shades the on-target range
 */
export function dayBars({ bars, target = null, band = 0, label = '' }) {
  if (!bars.length) return null;
  const max = Math.max(...bars.map((b) => b.value), Number.isFinite(target) ? target * (1 + band) : 0) * 1.08 || 1;
  const innerW = W - PAD.left - PAD.right;
  const slot = innerW / bars.length;
  const bw = Math.max(3, Math.min(28, slot * 0.7));
  const y = (v) => PAD.top + (1 - v / max) * (H - PAD.top - PAD.bottom);
  const base = H - PAD.bottom;
  const yTicks = ticks(0, max, 3).filter((t) => t > 0);
  const every = Math.ceil(bars.length / 7);
  return svg('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label },
    yTicks.map((t) => svg('line', { class: 'chart-grid', x1: PAD.left, x2: W - PAD.right, y1: y(t), y2: y(t) })),
    yTicks.map((t) => svg('text', { class: 'chart-label', x: PAD.left - 6, y: y(t) + 4, 'text-anchor': 'end' }, t.toLocaleString('en-US'))),
    Number.isFinite(target) && band > 0 ? svg('rect', { class: 'chart-area', x: PAD.left, width: innerW, y: y(target * (1 + band)), height: Math.max(0, y(target * (1 - band)) - y(target * (1 + band))) }) : null,
    bars.map((b, i) => svg('rect', { class: b.muted ? 'chart-bar-muted' : 'chart-bar', x: PAD.left + i * slot + (slot - bw) / 2, width: bw, y: y(b.value), height: Math.max(0, base - y(b.value)), rx: 2 })),
    Number.isFinite(target) ? svg('line', { class: 'chart-target', x1: PAD.left, x2: W - PAD.right, y1: y(target), y2: y(target) }) : null,
    bars.map((b, i) => (i % every === 0 ? svg('text', { class: 'chart-label', x: PAD.left + i * slot + slot / 2, y: H - 6, 'text-anchor': 'middle' }, parseDay(b.date).toLocaleDateString(undefined, { weekday: 'narrow' })) : null)));
}

/** Seven dots for a week: filled when the day is done. */
export function weekDots(done, label) {
  return h('div', { class: 'week-dots', role: 'img', 'aria-label': label }, done.map((d, i) => h('span', { class: ['week-dot', d === true ? 'is-done' : d === null ? 'is-future' : ''], 'aria-hidden': 'true', text: 'MTWTFSS'[i] })));
}
