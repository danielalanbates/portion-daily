// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// https://batesai.org · help@batesai.org
//
// Portion Daily — the photo check-in (rule J20). Two photos, front and side.
// The person marks four points on each: the top of the head, the floor, and
// the two edges of the body at waist level. engine/body.js turns the marks
// into a waist-to-height ratio; that one number is all that is saved.
//
// Privacy, by construction: the photos are drawn on a canvas in this page and
// nowhere else. No network request carries them, nothing writes them to
// storage, and the canvases are emptied when the sheet closes. No model looks
// at the picture; the person's own marks are the measurement (rule N13).

import { h, toast, openSheet, banner } from './dom.js';
import { waistFromMarks, bodyFatRange, putCheckin } from '../engine/body.js';
import { BODY } from '../engine/constants.js';

const MAX_PX = 1280;
const STEP = 0.004;       // one arrow-key press, as a share of the photo
const STEP_BIG = 0.02;    // with Shift

const VIEWS = {
  front: { title: 'Front photo', pick: 'Choose the front photo', left: 'Left edge of your waist', right: 'Right edge of your waist', tags: ['Waist', 'Waist'], start: { top: 0.08, bottom: 0.94, level: 0.42, left: 0.38, right: 0.62 } },
  side: { title: 'Side photo', pick: 'Choose the side photo', left: 'Front of your belly', right: 'Your back', tags: ['Belly', 'Back'], start: { top: 0.08, bottom: 0.94, level: 0.42, left: 0.41, right: 0.59 } },
};

/** Draw a chosen image file on a canvas no larger than MAX_PX. The file is read here and not kept. */
export async function photoToCanvas(file, maxPx = MAX_PX) {
  let src;
  let cleanup = () => {};
  try {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' });
    cleanup = () => src.close && src.close();
  } catch (e) {
    const url = URL.createObjectURL(file);
    cleanup = () => URL.revokeObjectURL(url);
    src = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('unreadable'));
      img.src = url;
    });
  }
  try {
    const w0 = src.width || src.naturalWidth;
    const h0 = src.height || src.naturalHeight;
    if (!w0 || !h0) throw new Error('unreadable');
    const scale = Math.min(1, maxPx / Math.max(w0, h0));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w0 * scale));
    canvas.height = Math.max(1, Math.round(h0 * scale));
    canvas.getContext('2d').drawImage(src, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    cleanup();
  }
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/**
 * The photo with its four marks. `marks` holds shares of the photo: top,
 * bottom and level (down the photo), left and right (across it). `touched`
 * collects the marks the person has moved. Returns the stage element.
 */
function markStage(canvas, view, marks, touched, onChange) {
  canvas.setAttribute('class', 'mark-photo');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `${view.title}, shown on this device only`);
  const stage = h('div', { class: 'mark-stage' }, canvas);
  const pct = (v) => `${(v * 100).toFixed(2)}%`;
  const els = {};

  const place = () => {
    els.top.style.top = pct(marks.top);
    els.bottom.style.top = pct(marks.bottom);
    for (const k of ['left', 'right']) { els[k].style.left = pct(marks[k]); els[k].style.top = pct(marks.level); }
    els.span.style.top = pct(marks.level);
    els.span.style.left = pct(Math.min(marks.left, marks.right));
    els.span.style.width = pct(Math.abs(marks.right - marks.left));
    els.top.setAttribute('aria-valuenow', String(Math.round(marks.top * 100)));
    els.bottom.setAttribute('aria-valuenow', String(Math.round(marks.bottom * 100)));
    els.left.setAttribute('aria-valuenow', String(Math.round(marks.left * 100)));
    els.right.setAttribute('aria-valuenow', String(Math.round(marks.right * 100)));
  };
  const move = (key, dx, dy) => {
    if (key === 'top' || key === 'bottom') marks[key] = clamp01(marks[key] + dy);
    else { marks[key] = clamp01(marks[key] + dx); marks.level = clamp01(marks.level + dy); }
    touched.add(key);
    place();
    onChange();
  };
  const setAt = (key, x, y) => {
    if (key === 'top' || key === 'bottom') marks[key] = clamp01(y);
    else { marks[key] = clamp01(x); marks.level = clamp01(y); }
    touched.add(key);
    place();
    onChange();
  };

  const handle = (key, label, across, tag) => {
    const el = h('div', {
      class: ['mark', across ? 'mark-edge' : 'mark-line'], role: 'slider', tabindex: '0', dataset: { mark: key },
      'aria-label': label, 'aria-orientation': across ? 'horizontal' : 'vertical', 'aria-valuemin': '0', 'aria-valuemax': '100',
    }, h('span', { class: 'mark-tag', 'aria-hidden': 'true', text: tag }));
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.focus();
      const drag = (ev) => {
        const box = stage.getBoundingClientRect();
        if (!box.width || !box.height) return;
        setAt(key, (ev.clientX - box.left) / box.width, (ev.clientY - box.top) / box.height);
      };
      const stop = () => { el.removeEventListener('pointermove', drag); el.removeEventListener('pointerup', stop); el.removeEventListener('pointercancel', stop); };
      el.addEventListener('pointermove', drag);
      el.addEventListener('pointerup', stop);
      el.addEventListener('pointercancel', stop);
    });
    el.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? STEP_BIG : STEP;
      const d = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] }[e.key];
      if (!d) return;
      e.preventDefault();
      move(key, d[0], d[1]);
    });
    els[key] = el;
    return el;
  };

  els.span = h('div', { class: 'mark-span', 'aria-hidden': 'true' });
  stage.append(
    handle('top', 'Top of your head', false, 'Head'),
    handle('bottom', 'Floor under your heels', false, 'Floor'),
    els.span,
    handle('left', view.left, true, view.tags[0]),
    handle('right', view.right, true, view.tags[1]));
  place();
  return stage;
}

const ERRORS = {
  height: 'The head and floor marks are on top of each other. Move them to the top of your head and the floor.',
  front: 'On the front photo, the waist marks are too far apart or too close together for the height you marked. Check all four marks.',
  side: 'On the side photo, the waist marks are too far apart or too close together for the height you marked. Check all four marks.',
  ratio: 'Those marks give a waist that cannot be right. Check the four marks on each photo.',
};

/** Open the photo check-in. Saves { photoWhtr } for today when the person confirms; nothing else. */
export function openPhotoCheckin(ctx) {
  const state = ctx.state;
  const allow = ctx.derived().safety.allow;
  if (allow.bodyPhoto === false) { toast('The photo check-in is not available with your health details.'); return null; }
  const shots = { front: null, side: null };   // { canvas, marks, touched }
  let step = 'intro';
  const holder = h('div', { class: 'stack', dataset: { photoStep: 'intro' } });

  const wipe = () => {
    for (const k of ['front', 'side']) {
      const s = shots[k];
      if (s && s.canvas) { s.canvas.width = 0; s.canvas.height = 0; }
      shots[k] = null;
    }
  };

  const pickButton = (key) => {
    const view = VIEWS[key];
    const input = h('input', { type: 'file', accept: 'image/*', hidden: true, 'aria-hidden': 'true', tabindex: '-1', dataset: { pick: key }, onChange: async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        const canvas = await photoToCanvas(file);
        if (shots[key] && shots[key].canvas) { shots[key].canvas.width = 0; shots[key].canvas.height = 0; }
        shots[key] = { canvas, marks: { ...view.start }, touched: new Set() };
        step = key;
        draw();
      } catch (err) {
        toast('That file could not be read as a photo.');
      }
    } });
    return [input, h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: () => input.click() }, shots[key] ? `Choose a different ${key} photo` : view.pick)];
  };

  const measure = () => {
    const px = (s) => ({ top: s.marks.top * s.canvas.height, bottom: s.marks.bottom * s.canvas.height, left: s.marks.left * s.canvas.width, right: s.marks.right * s.canvas.width });
    return waistFromMarks(px(shots.front), px(shots.side));
  };

  const intro = () => [
    h('p', { text: 'Two photos, front and side. You mark four points on each, and the app works out your waist as a share of your height. It is a rough tape measure, for watching change over months.' }),
    h('ul', { class: 'plain-list small' },
      h('li', { text: 'Stand the phone upright at about hip height, 8 to 10 feet (2.5 to 3 m) away, with your whole body in the picture, head to feet.' }),
      h('li', { text: 'Wear fitted clothing. Stand straight and breathe out normally.' }),
      h('li', { text: 'Front photo: arms a little away from your sides. Side photo: arms forward or folded on your chest.' }),
      h('li', { text: 'Same place, same clothing and same time of day each time.' })),
    banner({ tone: 'info', title: 'The photos stay on this device', text: 'They are shown on this screen so you can mark them, and then dropped. The app never uploads or saves them, and nothing looks at them but you. Only one number is kept. A photo taken with your phone\'s camera stays in your own photo library until you delete it there.' }),
    ...pickButton('front'),
  ];

  const marking = (key) => {
    const view = VIEWS[key];
    const shot = shots[key];
    const need = h('p', { class: 'small muted', role: 'status' });
    const next = h('button', { class: 'btn btn-primary btn-block', type: 'button' }, key === 'front' ? 'Next: the side photo' : 'See the result');
    const refresh = () => {
      const left = ['top', 'bottom', 'left', 'right'].filter((k) => !shot.touched.has(k)).length;
      next.disabled = left > 0;
      need.textContent = left > 0 ? `Move all four marks into place (${left} to go). You can drag them, or select one and use the arrow keys.` : 'All four marks are placed. Adjust any of them if you like.';
    };
    next.addEventListener('click', () => {
      if (key === 'front') { step = shots.side ? 'side' : 'pickSide'; draw(); return; }
      step = 'result';
      draw();
    });
    refresh();
    return [
      h('p', { class: 'small', text: `Mark the top of your head and the floor under your heels. Then put the two waist marks on the edges of your body, level with your navel and just above the hip bones${key === 'side' ? ': the front of your belly and your back' : ''}.` }),
      markStage(shot.canvas, view, shot.marks, shot.touched, refresh),
      need,
      next,
      ...pickButton(key).map((el) => { if (el.tagName === 'BUTTON') el.setAttribute('class', 'btn btn-ghost btn-block'); return el; }),
    ];
  };

  const result = () => {
    const m = measure();
    if (m.error) {
      return [
        banner({ tone: 'warn', title: 'Check the marks', text: ERRORS[m.error] }),
        h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: () => { step = m.error === 'side' ? 'side' : 'front'; draw(); } }, 'Back to the marks'),
      ];
    }
    const range = allow.bodyEstimate !== false ? bodyFatRange(m.whtr, state.profile.sex, 'photo') : null;
    return [
      h('div', { class: 'stat-row', dataset: { photoResult: String(m.whtr) } },
        h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: m.whtr.toFixed(2) }), h('span', { class: 'stat-label', text: 'waist ÷ height' })),
        range ? h('div', { class: 'stat' }, h('span', { class: 'stat-value', text: `${range.low}–${range.high}%` }), h('span', { class: 'stat-label', text: 'body fat, estimated' })) : null),
      h('p', { class: 'small muted', text: `Experimental. The ratio comes from your own marks, and the body-fat range from a published equation; this method has not been checked against a scan, so the range is wide (±${BODY.RFM_RANGE_PHOTO} points). It sets none of your targets.` }),
      h('p', { class: 'small muted', text: `A common public-health guide is a waist under half your height (${BODY.WHTR_LINE.toFixed(2)}).` }),
      h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: () => {
        const today = ctx.today();
        ctx.update((s) => { putCheckin(s, today, { photoWhtr: m.whtr }); });
        sheet.close(true);
        toast('Check-in saved. The photos were not kept.');
      } }, 'Save this check-in'),
      h('button', { class: 'btn btn-ghost btn-block', type: 'button', onClick: () => { step = 'front'; draw(); } }, 'Adjust the marks'),
    ];
  };

  const TITLES = { intro: 'Photo check-in', front: 'Front photo', pickSide: 'Side photo', side: 'Side photo', result: 'Your check-in' };
  function draw() {
    holder.dataset.photoStep = step;
    const nodes = step === 'intro' ? intro()
      : step === 'front' ? marking('front')
      : step === 'pickSide' ? [h('p', { text: 'Now the side photo: turn a quarter turn, arms forward or folded on your chest.' }), ...pickButton('side')]
      : step === 'side' ? marking('side')
      : result();
    holder.replaceChildren(...nodes.filter(Boolean));
    const title = sheet && sheet.el.querySelector('.sheet-title');
    if (title) title.textContent = TITLES[step];
    if (sheet) sheet.body.scrollTop = 0;
  }

  let sheet = null;
  sheet = openSheet({ title: 'Photo check-in', content: holder, wide: true, onClose: wipe });
  draw();
  return sheet;
}
