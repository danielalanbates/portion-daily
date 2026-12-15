// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — barcode scanning with the device camera. Uses the browser's
// own BarcodeDetector where it exists (no extra download); otherwise loads the
// bundled html5-qrcode library (Apache-2.0) on demand. The camera stream never
// leaves the page, and it is stopped as soon as a code is read or the sheet
// closes.

import { h } from './dom.js';

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

export function cameraAvailable() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && window.isSecureContext;
}

async function nativeDetector() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const supported = await window.BarcodeDetector.getSupportedFormats();
    const formats = FORMATS.filter((f) => supported.includes(f));
    return formats.length ? new window.BarcodeDetector({ formats }) : null;
  } catch (e) {
    return null;
  }
}

let libLoading = null;
function loadLibrary() {
  if (window.Html5Qrcode) return Promise.resolve();
  if (!libLoading) {
    libLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = './vendor/html5-qrcode.min.js';
      s.onload = () => resolve();
      s.onerror = () => { libLoading = null; reject(new Error('scanner library failed to load')); };
      document.head.appendChild(s);
    });
  }
  return libLoading;
}

/**
 * Start scanning into `container`. Calls onCode(digits) once, then stops.
 * Returns { stop() }. Rejects with Error('camera') when the camera cannot be used.
 */
export async function startScanner(container, onCode) {
  if (!cameraAvailable()) throw new Error('camera');
  let stopped = false;
  let finish = () => {};
  const done = (code) => {
    if (stopped) return;
    const digits = String(code || '').replace(/\D/g, '');
    if (digits.length < 6) return;
    finish();
    onCode(digits);
  };

  const detector = await nativeDetector();
  if (detector) {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    } catch (e) {
      throw new Error('camera');
    }
    const video = h('video', { class: 'scanner-video', playsinline: true, muted: true, 'aria-label': 'Camera view' });
    video.srcObject = stream;
    container.replaceChildren(video);
    await video.play().catch(() => {});
    let timer = null;
    const tick = async () => {
      if (stopped) return;
      try {
        const found = await detector.detect(video);
        if (found && found.length) { done(found[0].rawValue); return; }
      } catch (e) { /* frame not ready */ }
      timer = setTimeout(tick, 250);
    };
    finish = () => {
      stopped = true;
      clearTimeout(timer);
      for (const track of stream.getTracks()) track.stop();
      video.srcObject = null;
    };
    tick();
    return { stop: finish };
  }

  try {
    await loadLibrary();
  } catch (e) {
    throw new Error('camera');
  }
  const id = `scanner-${Date.now().toString(36)}`;
  container.replaceChildren(h('div', { id, class: 'scanner-lib' }));
  const reader = new window.Html5Qrcode(id, { verbose: false });
  finish = () => {
    if (stopped) return;
    stopped = true;
    reader.stop().then(() => reader.clear()).catch(() => {});
  };
  try {
    await reader.start({ facingMode: 'environment' }, { fps: 8, qrbox: { width: 260, height: 150 } }, (text) => done(text), () => {});
  } catch (e) {
    stopped = true;
    throw new Error('camera');
  }
  return { stop: finish };
}
