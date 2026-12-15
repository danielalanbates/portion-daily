// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — DOM kit. Every screen builds its nodes with h() and the
// small components here. Text always goes in as text nodes (never innerHTML),
// styles are classes from styles.css, and dynamic sizes are CSS custom
// properties, so the page works under a strict Content-Security-Policy.

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * h('button', { class: 'btn', onClick: fn, 'aria-label': 'Add' }, 'Add')
 * Props: class, id, text, dataset {}, style {} (keys starting "--" are custom
 * properties), on<Event> handlers, boolean DOM properties (hidden, disabled,
 * checked, selected, readOnly, required, open), value, and any other key as an
 * attribute. null/false children are skipped; arrays are flattened.
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  applyProps(el, props);
  append(el, children);
  return el;
}

const BOOL_PROPS = new Set(['hidden', 'disabled', 'checked', 'selected', 'readOnly', 'required', 'open', 'multiple', 'autofocus']);

function applyProps(el, props) {
  if (!props) return;
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined) continue;
    if (key === 'class') el.setAttribute('class', Array.isArray(value) ? value.filter(Boolean).join(' ') : value);
    else if (key === 'text') el.textContent = String(value);
    else if (key === 'dataset') for (const [k, v] of Object.entries(value)) el.dataset[k] = v;
    else if (key === 'style') {
      for (const [k, v] of Object.entries(value)) {
        if (k.startsWith('--')) el.style.setProperty(k, String(v));
        else el.style[k] = v;
      }
    } else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (BOOL_PROPS.has(key)) el[key] = !!value;
    else if (key === 'value') el.value = value;
    else if (value === true) el.setAttribute(key, '');
    else if (value !== false) el.setAttribute(key, String(value));
  }
}

export function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === '') continue;
    el.appendChild(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export function mount(parent, ...children) {
  clear(parent);
  return append(parent, children);
}

// ---- icons (24 × 24, stroke) ----

const ICONS = {
  today: 'M4 11l8-7 8 7M6 10v9h12v-9M10 19v-5h4v5',
  progress: 'M4 19h16M7 16v-5M12 16V6M17 16v-8',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  coach: 'M5 5h14v10H10l-5 4z',
  more: 'M5 7h14M5 12h14M5 17h14',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  down: 'M5 9l7 7 7-7',
  up: 'M5 15l7-7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12l5 5 9-10',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l4 4',
  barcode: 'M4 6v12M7 6v12M10 6v12M13 6v12M16 6v12M19 6v12M20 6v12',
  water: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.500 6-11 6-11z',
  scale: 'M5 4h14v16H5zM9 8a3 3 0 0 1 6 0M12 8v-1',
  flame: 'M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z',
  trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10 11v6M14 11v6',
  edit: 'M4 20l4-1 11-11-3-3L5 16zM14 7l3 3',
  star: 'M12 4l2.500 5 5.500.800-4 3.900.900 5.500-4.900-2.600-4.900 2.600.900-5.500-4-3.900 5.500-.800z',
  copy: 'M8 8h11v12H8zM5 16V4h11',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5',
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 8v4l3 2',
  users: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M3 19c0-3 3-5 6-5s6 2 6 5M16 11a3 3 0 1 0-1-5.800M17 14c2 .500 4 2 4 5',
  wallet: 'M4 7h15v12H4zM4 7l10-3v3M15 13h4',
  book: 'M5 4h13v16H5zM9 4v16M12 8h3M12 12h3',
  target: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 11.500a.500.500 0 1 0 0 1 .500.500 0 0 0 0-1',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M5.600 18.400l2.100-2.100M16.300 7.700l2.100-2.100',
  info: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M12 11v5M12 8v.500',
  alert: 'M12 4l9 16H3zM12 10v4M12 17v.500',
  heart: 'M12 20s-7-4.500-7-10a4 4 0 0 1 7-2.500A4 4 0 0 1 19 10c0 5.500-7 10-7 10z',
  send: 'M4 12l16-8-6 16-3-6z',
  camera: 'M4 8h4l1.500-2h5L16 8h4v11H4zM12 11a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  leaf: 'M5 19c0-9 5-14 15-14 0 10-5 15-14 14zM5 19l8-8',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H4c0 3 2 4 4 4M16 6h4c0 3-2 4-4 4M12 13v4M8 20h8',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  cloud: 'M7 18a4 4 0 0 1 0-8 5 5 0 0 1 9.600-1A4.500 4.500 0 0 1 17 18z',
  download: 'M12 4v11M7 11l5 5 5-5M5 20h14',
  upload: 'M12 16V5M7 9l5-5 5 5M5 20h14',
  share: 'M12 15V4M8 8l4-4 4 4M6 12v8h12v-8',
  sparkle: 'M12 4l1.800 5.200L19 11l-5.200 1.800L12 18l-1.800-5.200L5 11l5.200-1.800zM18 4v3M16.500 5.500h3',
  hand: 'M8 13V6a1.500 1.500 0 0 1 3 0v5V5a1.500 1.500 0 0 1 3 0v6V7a1.500 1.500 0 0 1 3 0v8c0 3-2 5-5 5s-5-2-6-4l-2-4a1.500 1.500 0 0 1 2.500-1.500z',
  bolt: 'M13 3L5 13h6l-1 8 8-10h-6z',
  moon: 'M19 14A8 8 0 0 1 10 5a7 7 0 1 0 9 9z',
  smile: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16M9 14c1 1.500 5 1.500 6 0M9 10v.500M15 10v.500',
  utensils: 'M7 4v7a2 2 0 0 0 4 0V4M9 4v16M17 4c-2 1-3 4-3 7h3zM17 11v9',
  repeat: 'M5 9a7 7 0 0 1 12-3l2 2M19 4v4h-4M19 15a7 7 0 0 1-12 3l-2-2M5 20v-4h4',
  history: 'M4 12a8 8 0 1 0 2.500-5.800L4 8.500M4 4v4.500h4.500M12 8v4l3 2',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M4.900 4.900l1.400 1.400M17.700 17.700l1.400 1.400M2 12h2M20 12h2M4.900 19.100l1.400-1.400M17.700 6.300l1.400-1.400',
  sunrise: 'M4 18h16M7 18a5 5 0 0 1 10 0M12 6v3M5.600 10.600l1.400 1.400M18.400 10.600L17 12M2 15h2M20 15h2M9 21h6',
  apple: 'M12 7c-1-2-3-3-5-2-3 1-3 5-2 8 1 4 3 7 5 7 1 0 1.500-.500 2-.500s1 .500 2 .500c2 0 4-3 5-7 1-3 1-7-2-8-2-1-4 0-5 2zM12 7c0-2 1-4 3-4',
  steps: 'M8 4c-2 0-3 2-3 4.500S6 13 8 13s3-1.500 3-4.500S10 4 8 4zM6 16h4M16 9c-2 0-3 2-3 4.500s1 4.500 3 4.500 3-1.500 3-4.500S18 9 16 9zM14 21h4',
  palette: 'M12 3a9 9 0 1 0 0 18c1 0 1.500-.800 1.500-1.500 0-1-1-1.500-1-2.500s.800-1.500 2-1.500H17a4 4 0 0 0 4-4c0-4.500-4-8.500-9-8.500zM7.500 11h.010M10 7.500h.010M14 7.500h.010M16.500 11h.010',
  shield: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z',
  user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 20c0-4 4-6 8-6s8 2 8 6',
  ruler: 'M3 17L17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2',
  dumbbell: 'M6 7v10M3 9v6M18 7v10M21 9v6M6 12h12',
  pill: 'M10.5 20.5a5 5 0 0 1-7-7l6-6a5 5 0 0 1 7 7zM7.5 10.5l6 6',
  dot: 'M12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2',
};

export function icon(name, size = 22) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONS[name] || ICONS.dot);
  svg.appendChild(path);
  return svg;
}

export function svg(tag, attrs, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v !== null && v !== undefined && v !== false) el.setAttribute(k, String(v));
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// ---- toast ----

let toastTimer = null;

/** toast('Saved', { action: { label: 'Undo', run } }) */
export function toast(message, { action = null, ms = 3200 } = {}) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  clearTimeout(toastTimer);
  const el = h('div', { class: 'toast' }, h('span', { class: 'toast-text', text: message }));
  if (action) {
    el.appendChild(h('button', { class: 'toast-action', type: 'button', onClick: () => { clear(root); action.run(); } }, action.label));
  }
  mount(root, el);
  toastTimer = setTimeout(() => clear(root), action ? Math.max(ms, 5000) : ms);
}

// ---- sheets (modal bottom sheets) ----

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const openSheets = [];

/**
 * openSheet({ title, content, actions, dismissible, wide })
 *   content: Node, or (close) => Node
 *   actions: [{ label, kind: 'primary' | 'secondary' | 'danger' | 'ghost', run(close), disabled }]
 * Returns { close(value), el, closed: Promise<value> }.
 */
export function openSheet({ title = '', content = null, actions = [], dismissible = true, wide = false, onClose = null } = {}) {
  const root = document.getElementById('sheet-root');
  const opener = document.activeElement;
  let done;
  const closed = new Promise((resolve) => { done = resolve; });
  let isClosed = false;

  function close(value) {
    if (isClosed) return;
    isClosed = true;
    document.removeEventListener('keydown', onKey, true);
    backdrop.remove();
    const i = openSheets.indexOf(api);
    if (i >= 0) openSheets.splice(i, 1);
    if (!openSheets.length) document.body.classList.remove('sheet-open');
    if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
    if (onClose) onClose(value);
    done(value);
  }

  function onKey(e) {
    if (openSheets[openSheets.length - 1] !== api) return;
    if (e.key === 'Escape' && dismissible) { e.preventDefault(); close(undefined); return; }
    if (e.key !== 'Tab') return;
    const items = [...panel.querySelectorAll(FOCUSABLE)].filter((n) => n.offsetParent !== null);
    if (!items.length) { e.preventDefault(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  const titleId = `sheet-title-${Date.now().toString(36)}-${openSheets.length}`;
  const body = h('div', { class: 'sheet-body' });
  const node = typeof content === 'function' ? content(close) : content;
  if (node) append(body, [node]);

  const footer = actions.length
    ? h('div', { class: 'sheet-actions' }, actions.map((a) => h('button', {
        class: ['btn', `btn-${a.kind || 'secondary'}`], type: 'button', disabled: !!a.disabled,
        onClick: () => a.run(close),
      }, a.label)))
    : null;

  const panel = h('div', { class: ['sheet', wide ? 'sheet-wide' : ''], role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId },
    h('div', { class: 'sheet-head' },
      h('h2', { class: 'sheet-title', id: titleId, tabindex: '-1' }, title),
      dismissible ? h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onClick: () => close(undefined) }, icon('close')) : null),
    body, footer);

  const backdrop = h('div', { class: 'sheet-backdrop', onMousedown: (e) => { if (e.target === backdrop && dismissible) close(undefined); } }, panel);
  const api = { close, el: panel, body, closed };
  openSheets.push(api);
  root.appendChild(backdrop);
  document.body.classList.add('sheet-open');
  document.addEventListener('keydown', onKey, true);
  const firstField = panel.querySelector('input:not([type="hidden"]), select, textarea');
  (firstField || panel.querySelector('.sheet-title')).focus();
  return api;
}

export function closeAllSheets() {
  for (const s of [...openSheets]) s.close(undefined);
}

/** Resolves true when confirmed, false otherwise. */
export function confirmSheet({ title, message, confirmLabel = 'OK', cancelLabel = 'Cancel', danger = false }) {
  const sheet = openSheet({
    title,
    content: h('p', { class: 'sheet-message', text: message }),
    actions: [
      { label: cancelLabel, kind: 'secondary', run: (close) => close(false) },
      { label: confirmLabel, kind: danger ? 'danger' : 'primary', run: (close) => close(true) },
    ],
  });
  return sheet.closed.then((v) => v === true);
}

/** Resolves the typed string, or null when canceled. validate(value) may return an error message. */
export function promptSheet({ title, label, value = '', type = 'text', inputmode = null, placeholder = '', hint = '', confirmLabel = 'Save', validate = null, maxlength = null }) {
  const error = h('p', { class: 'field-error', hidden: true, role: 'alert' });
  const input = h('input', { class: 'input', type, value, placeholder, inputmode, maxlength, autocomplete: 'off' });
  const submit = (close) => {
    const v = input.value.trim();
    const problem = validate ? validate(v) : null;
    if (problem) { error.textContent = problem; error.hidden = false; input.focus(); return; }
    close(v);
  };
  const sheet = openSheet({
    title,
    content: (close) => {
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(close); } });
      return field({ label, hint }, input, error);
    },
    actions: [
      { label: 'Cancel', kind: 'secondary', run: (close) => close(null) },
      { label: confirmLabel, kind: 'primary', run: submit },
    ],
  });
  return sheet.closed.then((v) => (typeof v === 'string' ? v : null));
}

/** Pick one of a list. Resolves the chosen value, or null. */
export function chooseSheet({ title, options, value = null }) {
  const sheet = openSheet({
    title,
    content: (close) => h('div', { class: 'list' }, options.map((o) => h('button', {
      class: ['list-row', o.value === value ? 'is-selected' : ''], type: 'button', onClick: () => close({ value: o.value }),
    },
      h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: o.label }), o.hint ? h('span', { class: 'list-sub', text: o.hint }) : null),
      o.value === value ? icon('check') : null))),
  });
  return sheet.closed.then((v) => (v && 'value' in v ? v.value : null));
}

// ---- small components ----

/** A labeled control. Extra children (hints, errors) follow the control. */
export function field({ label, hint = '', inline = false }, control, ...extra) {
  const id = control.id || `f-${Math.random().toString(36).slice(2, 9)}`;
  control.id = id;
  return h('div', { class: ['field', inline ? 'field-inline' : ''] },
    h('label', { class: 'field-label', for: id }, label),
    control,
    hint ? h('p', { class: 'field-hint', text: hint }) : null,
    extra);
}

/** segmented({ label, options: [{ label, value }], value, onChange }) — a radio group that looks like tabs. */
export function segmented({ label, options, value, onChange, small = false }) {
  const group = h('div', { class: ['seg', small ? 'seg-small' : ''], role: 'radiogroup', 'aria-label': label });
  const anySelected = options.some((o) => o.value === value);
  const buttons = options.map((o, index) => h('button', {
    class: 'seg-item', type: 'button', role: 'radio', 'aria-checked': String(o.value === value),
    tabindex: o.value === value || (!anySelected && index === 0) ? '0' : '-1',
    onClick: () => select(o.value, true),
    onKeydown: (e) => {
      const found = options.findIndex((x) => x.value === current);
      // Nothing chosen yet: the first arrow press picks the first option rather than skipping it.
      if (found < 0 && ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key)) { e.preventDefault(); select(options[0].value, true); return; }
      const i = found;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); select(options[(i + 1) % options.length].value, true); }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); select(options[(i - 1 + options.length) % options.length].value, true); }
    },
  }, o.label));
  let current = value;
  function select(v, focus) {
    if (v === current) return;
    current = v;
    buttons.forEach((b, i) => {
      const on = options[i].value === v;
      b.setAttribute('aria-checked', String(on));
      b.setAttribute('tabindex', on ? '0' : '-1');
      if (on && focus) b.focus();
    });
    onChange(v);
  }
  return append(group, buttons);
}

/** stepper({ label, value, min, max, step, onChange, format }) — minus / value / plus. */
export function stepper({ label, value, min = 0, max = 99, step = 1, onChange, format = (v) => String(v) }) {
  let current = value;
  const out = h('output', { class: 'stepper-value', 'aria-live': 'polite' }, format(current));
  const set = (v) => {
    const next = Math.min(max, Math.max(min, Math.round(v / step) * step));
    if (next === current) return;
    current = next;
    out.textContent = format(current);
    minus.disabled = current <= min;
    plus.disabled = current >= max;
    onChange(current);
  };
  const minus = h('button', { class: 'icon-btn stepper-btn', type: 'button', 'aria-label': `Less ${label}`, disabled: current <= min, onClick: () => set(current - step) }, icon('minus'));
  const plus = h('button', { class: 'icon-btn stepper-btn', type: 'button', 'aria-label': `More ${label}`, disabled: current >= max, onClick: () => set(current + step) }, icon('plus'));
  return h('div', { class: 'stepper', role: 'group', 'aria-label': label }, minus, out, plus);
}

/** A switch with a label and optional hint. */
export function switchRow({ label, hint = '', checked, onChange, disabled = false }) {
  const input = h('input', { class: 'switch-input', type: 'checkbox', role: 'switch', checked, disabled, onChange: (e) => onChange(e.target.checked) });
  return h('label', { class: 'switch-row' },
    h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: label }), hint ? h('span', { class: 'list-sub', text: hint }) : null),
    input, h('span', { class: 'switch', 'aria-hidden': 'true' }));
}

/** A tappable row: icon, title, sub-line, right-hand text, chevron. Pass href for links, onClick for actions. */
export function listRow({ title, sub = '', right = '', iconName = null, onClick = null, href = null, chevron = true, danger = false }) {
  const inner = [
    iconName ? h('span', { class: 'list-icon' }, icon(iconName)) : null,
    h('span', { class: 'list-main' }, h('span', { class: 'list-title', text: title }), sub ? h('span', { class: 'list-sub', text: sub }) : null),
    right ? h('span', { class: 'list-right', text: right }) : null,
    chevron && (onClick || href) ? icon('next', 18) : null,
  ];
  const cls = ['list-row', danger ? 'is-danger' : ''];
  if (href) return h('a', { class: cls, href }, inner);
  if (onClick) return h('button', { class: cls, type: 'button', onClick }, inner);
  return h('div', { class: cls }, inner);
}

export function emptyState({ iconName = 'leaf', title, text = '', action = null }) {
  return h('div', { class: 'empty' },
    h('div', { class: 'empty-icon' }, icon(iconName, 32)),
    h('p', { class: 'empty-title', text: title }),
    text ? h('p', { class: 'empty-text', text }) : null,
    action ? h('button', { class: 'btn btn-primary', type: 'button', onClick: action.run }, action.label) : null);
}

/** banner({ tone: 'info' | 'ok' | 'warn' | 'danger', title, text, action }) */
export function banner({ tone = 'info', title = '', text = '', action = null }) {
  return h('div', { class: ['banner', `banner-${tone}`], role: tone === 'danger' || tone === 'warn' ? 'alert' : 'note' },
    h('span', { class: 'banner-icon' }, icon(tone === 'ok' ? 'check' : tone === 'info' ? 'info' : 'alert')),
    h('div', { class: 'banner-main' },
      title ? h('p', { class: 'banner-title', text: title }) : null,
      text ? h('p', { class: 'banner-text', text }) : null,
      action ? h('button', { class: 'btn btn-ghost btn-small', type: 'button', onClick: action.run }, action.label) : null));
}

/**
 * A progress ring. value/max set the arc; `center` and `sub` are the text
 * inside. tone: 'accent' | 'ok' | 'warn' | 'over'. The accessible name is `label`.
 */
export function ring({ value, max, size = 168, stroke = 14, center = '', sub = '', label = '', tone = 'accent' }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const el = svg('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, class: `ring ring-${tone}`, role: 'img', 'aria-label': label },
    svg('circle', { class: 'ring-track', cx: size / 2, cy: size / 2, r, 'stroke-width': stroke, fill: 'none' }),
    svg('circle', {
      class: 'ring-value', cx: size / 2, cy: size / 2, r, 'stroke-width': stroke, fill: 'none',
      'stroke-dasharray': `${(c * pct).toFixed(2)} ${c.toFixed(2)}`, 'stroke-linecap': pct > 0 ? 'round' : 'butt',
      transform: `rotate(-90 ${size / 2} ${size / 2})`,
    }));
  return h('div', { class: 'ring-wrap', style: { '--ring-size': `${size}px` } }, el,
    h('div', { class: 'ring-text', 'aria-hidden': 'true' }, h('span', { class: 'ring-center', text: center }), sub ? h('span', { class: 'ring-sub', text: sub }) : null));
}

/**
 * A labeled progress bar. `floor: true` marks a minimum to clear (protein);
 * otherwise going past max shows the "over" color.
 */
export function bar({ label, value, max, valueText = '', tone = 'accent', floor = false }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const over = !floor && max > 0 && value > max * 1.02;
  const met = floor && max > 0 && value >= max;
  return h('div', { class: ['bar', `bar-${tone}`, over ? 'is-over' : '', met ? 'is-met' : ''] },
    h('div', { class: 'bar-head' }, h('span', { class: 'bar-label', text: label }), h('span', { class: 'bar-value', text: valueText })),
    h('div', { class: 'bar-track', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': String(Math.round(max || 0)), 'aria-valuenow': String(Math.round(value || 0)), 'aria-valuetext': valueText },
      h('div', { class: 'bar-fill', style: { '--bar-pct': `${pct.toFixed(1)}%` } })));
}

/** A card with an optional heading and right-hand action. */
/** Icons for card headings, by title, so menus are easier to scan (Dec 13 2026). Pass iconName to override, or false for none. */
export const CARD_ICONS = {
  'Vitamins and minerals': 'pill',
  'Your BatesAI account': 'user', 'Your BatesAI account (optional)': 'user', 'About you': 'user',
  'Your plan': 'calendar', 'Consistency': 'calendar', 'Eating pattern': 'clock', 'Meal alarms': 'clock',
  'Your energy use': 'flame', 'Water': 'water', 'Steps': 'steps', 'Activity': 'steps', 'Protein': 'dumbbell',
  'If you need support': 'heart', 'What keeps you going?': 'heart', 'Why it matters to you': 'heart',
  'Your own food rules': 'shield', 'Privacy': 'lock', 'Your meals': 'utensils', 'Saved meals': 'star',
  'Recipes': 'book', 'Reading': 'book', 'Food data and credits': 'book', 'My foods': 'edit',
  'Your habits': 'leaf', 'Habits': 'leaf', "Today's habits": 'leaf', "Today's targets": 'target',
  'Your data': 'download', 'Your coach': 'coach', 'Conversation': 'coach', 'Cloud voice': 'cloud',
  'From your chat with the coach': 'coach', 'How the coaching works': 'info', 'How it works': 'info',
  'Weight': 'scale', 'Weighing': 'scale', 'Weekly balance': 'progress', 'Trend': 'progress',
  'Units': 'ruler', 'Today so far': 'today', 'Today screen order': 'today', 'Theme': 'palette', 'Accent color': 'palette',
  'Teams': 'users', 'Partners': 'users', 'Do it with someone': 'users', 'Wants to connect': 'users',
  'Cheers for you': 'trophy', 'Make a pledge': 'wallet', 'How pledges work here': 'wallet',
  'Sync with your account': 'cloud', 'Online backup (optional)': 'cloud', 'Suggested for you': 'sparkle',
  'Portions': 'hand', 'My numbers': 'target', 'How you track': 'target', 'Goal weight and pace': 'target',
  'Who sets your targets': 'target', 'What you are working on': 'target', 'Extra things to track': 'plus',
  'Start over': 'repeat', 'Portion Daily': 'info',
};

/** An icon for a meal by its name: breakfast, lunch, dinner, snack; anything else gets a plate. */
export function mealIcon(name) {
  const n = String(name || '').toLowerCase();
  if (/breakfast|brunch|morning/.test(n)) return 'sunrise';
  if (/lunch|midday|noon/.test(n)) return 'sun';
  if (/dinner|supper|evening|night/.test(n)) return 'moon';
  if (/snack|dessert|treat/.test(n)) return 'apple';
  return 'utensils';
}

/** A card heading: an accent icon, then the title. */
export function cardTitle(title, iconName = CARD_ICONS[title]) {
  return h('h2', { class: 'card-title' }, iconName ? h('span', { class: 'card-icon' }, icon(iconName, 18)) : null, h('span', { text: title }));
}

export function card({ title = '', action = null, class: cls = '', iconName } = {}, ...children) {
  return h('section', { class: ['card', cls] },
    title || action
      ? h('div', { class: 'card-head' }, title ? cardTitle(title, iconName === undefined ? CARD_ICONS[title] : iconName) : h('span'),
          action ? h('button', { class: 'btn btn-ghost btn-small', type: 'button', onClick: action.run, 'aria-label': action.ariaLabel || null }, action.label) : null)
      : null,
    children);
}

/** A row of removable chips. onRemove(item) is optional. */
export function chips(items, { onRemove = null, labelOf = (x) => String(x) } = {}) {
  return h('ul', { class: 'chips' }, items.map((item) => h('li', { class: 'chip' },
    h('span', { text: labelOf(item) }),
    onRemove ? h('button', { class: 'chip-x', type: 'button', 'aria-label': `Remove ${labelOf(item)}`, onClick: () => onRemove(item) }, icon('close', 14)) : null)));
}

/**
 * pickBox({ label, placeholder, suggest(text) → [{ value, group }], onChange(value|null) })
 * A text box that only accepts an item from its suggestion list. Typing shows
 * matches; a tap or Enter picks one. Text with no match cannot be picked, and
 * the box says so. Returns { el, value(), reset() }.
 */
export function pickBox({ label, placeholder = '', suggest, onChange = () => {} }) {
  let picked = null;
  let active = 0;
  let items = [];
  const listId = `pk-${Math.random().toString(36).slice(2, 9)}`;
  const input = h('input', { class: 'input', type: 'text', placeholder, autocomplete: 'off', role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': listId, 'aria-label': label, maxlength: '40' });
  const list = h('ul', { class: 'pick-list', id: listId, role: 'listbox', hidden: true });
  const note = h('p', { class: 'field-hint pick-note', hidden: true });
  const choose = (v) => {
    picked = v; input.value = v; list.hidden = true; input.setAttribute('aria-expanded', 'false');
    note.hidden = true; input.classList.add('picked'); onChange(v);
  };
  const render = () => {
    clear(list);
    const typed = input.value.trim();
    items = typed.length >= 2 ? suggest(typed) : [];
    list.hidden = !items.length;
    input.setAttribute('aria-expanded', String(items.length > 0));
    note.hidden = !(typed.length >= 2 && !items.length);
    note.textContent = `No match for "${typed}". Try another word, like the main food or a group such as dairy.`;
    items.forEach((it, i) => list.append(h('li', { role: 'option', 'aria-selected': String(i === active) },
      h('button', { class: 'pick-item', type: 'button', tabindex: '-1', onClick: () => choose(it.value) },
        h('span', { text: it.value }), it.group ? h('span', { class: 'pick-tag', text: 'group' }) : null))));
  };
  input.addEventListener('input', () => { if (picked !== null) { picked = null; input.classList.remove('picked'); onChange(null); } active = 0; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && items.length) { e.preventDefault(); active = (active + 1) % items.length; render(); }
    else if (e.key === 'ArrowUp' && items.length) { e.preventDefault(); active = (active - 1 + items.length) % items.length; render(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (items[active]) choose(items[active].value); }
    else if (e.key === 'Escape') { list.hidden = true; }
  });
  const el = h('div', { class: 'pick' }, input, list, note);
  return { el, input, value: () => picked, reset: () => { picked = null; input.value = ''; input.classList.remove('picked'); list.hidden = true; note.hidden = true; } };
}
