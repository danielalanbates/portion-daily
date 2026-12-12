// Portion Daily — tiny SVG chart helpers (strings, no DOM, no deps). © All rights reserved, Daniel Alan Bates.
const f1 = n => Math.round(n * 10) / 10;

/** Progress ring. value/goal → arc; over goal draws a second, warning-coloured lap. */
export function ring({ value, goal, size = 200, stroke = 16, color = "var(--c-protein)", label = "" }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, cx = size / 2;
  const pct = goal > 0 ? value / goal : 0;
  const main = Math.min(pct, 1), over = Math.max(0, Math.min(pct - 1, 1));
  const arc = (p, col, op = 1) => `<circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${col}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${f1(c * p)} ${f1(c)}" transform="rotate(-90 ${cx} ${cx})" opacity="${op}" class="ring-arc"/>`;
  return `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="${label}" class="ring"><circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="var(--track)" stroke-width="${stroke}"/>${main > 0.004 ? arc(main, color) : ""}${over > 0.004 ? arc(over, "var(--warn)") : ""}</svg>`;
}

/** Weight chart: raw points + smoothed trend. series: [{i (day index), y}], dates for end labels. */
export function lineChart({ raw, trend, width = 640, height = 240, startLabel = "", endLabel = "", unit = "kg", goalY = null }) {
  if (!trend.length) return "";
  const pad = { l: 40, r: 12, t: 12, b: 26 };
  const xs = [...raw, ...trend].map(p => p.i), ys = [...raw, ...trend].map(p => p.y).concat(goalY != null ? [goalY] : []);
  const x0 = Math.min(...xs), x1 = Math.max(...xs, x0 + 1);
  let y0 = Math.min(...ys), y1 = Math.max(...ys);
  const padY = Math.max(0.5, (y1 - y0) * 0.15); y0 -= padY; y1 += padY;
  const X = i => pad.l + ((i - x0) / (x1 - x0)) * (width - pad.l - pad.r);
  const Y = y => pad.t + (1 - (y - y0) / (y1 - y0)) * (height - pad.t - pad.b);
  const path = trend.map((p, n) => `${n ? "L" : "M"}${f1(X(p.i))} ${f1(Y(p.y))}`).join(" ");
  const grid = [0, 0.5, 1].map(t => { const y = y0 + (y1 - y0) * t; return `<line x1="${pad.l}" x2="${width - pad.r}" y1="${f1(Y(y))}" y2="${f1(Y(y))}" class="grid"/><text x="${pad.l - 6}" y="${f1(Y(y)) + 4}" text-anchor="end" class="axis">${f1(y)}</text>`; }).join("");
  const dots = raw.map(p => `<circle cx="${f1(X(p.i))}" cy="${f1(Y(p.y))}" r="3" class="dot"/>`).join("");
  const goal = goalY != null ? `<line x1="${pad.l}" x2="${width - pad.r}" y1="${f1(Y(goalY))}" y2="${f1(Y(goalY))}" class="goal"/>` : "";
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Weight trend in ${unit}" class="chart">${grid}${goal}${dots}<path d="${path}" class="trend"/><text x="${pad.l}" y="${height - 6}" class="axis">${startLabel}</text><text x="${width - pad.r}" y="${height - 6}" text-anchor="end" class="axis">${endLabel}</text></svg>`;
}

/** Bars (e.g. kcal per day) with a dashed target line. bars: [{label, value, state: "ok"|"over"|"under"|"none"}] */
export function barChart({ bars, target, width = 640, height = 200 }) {
  const pad = { l: 40, r: 8, t: 12, b: 26 };
  const max = Math.max(target * 1.25, ...bars.map(b => b.value)) || 1;
  const bw = (width - pad.l - pad.r) / bars.length;
  const Y = v => pad.t + (1 - v / max) * (height - pad.t - pad.b);
  const rects = bars.map((b, i) => {
    const x = pad.l + i * bw + bw * 0.18, w = bw * 0.64, y = Y(b.value), h = Math.max(0, height - pad.b - y);
    return `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}" rx="5" class="bar ${b.state}"><title>${b.label}: ${Math.round(b.value)} kcal</title></rect><text x="${f1(x + w / 2)}" y="${height - 8}" text-anchor="middle" class="axis">${b.label}</text>`;
  }).join("");
  const ticks = [0, 0.5, 1].map(t => `<text x="${pad.l - 6}" y="${f1(Y(max * t)) + 4}" text-anchor="end" class="axis">${Math.round(max * t)}</text>`).join("");
  return `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Daily calories against target" class="chart">${ticks}${rects}<line x1="${pad.l}" x2="${width - pad.r}" y1="${f1(Y(target))}" y2="${f1(Y(target))}" class="goal"/><text x="${width - pad.r}" y="${f1(Y(target)) - 5}" text-anchor="end" class="axis">target ${target}</text></svg>`;
}

/** Thin horizontal macro bar */
export function bar(value, goal, color) {
  const p = goal > 0 ? Math.min(100, (value / goal) * 100) : 0;
  return `<div class="mbar" role="progressbar" aria-valuenow="${Math.round(value)}" aria-valuemin="0" aria-valuemax="${Math.round(goal)}"><span style="width:${f1(p)}%;background:${color}"></span></div>`;
}
