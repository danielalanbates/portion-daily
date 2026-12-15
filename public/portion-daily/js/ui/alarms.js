// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — meal alarms in the browser. engine/alarms.js picks the next
// alarm; this file keeps one timer for it and shows the notification.
//
// What the web allows without a push server: the alarm rings while Portion
// Daily is open on the device, in the foreground or in a background tab or
// installed-app window. When it is fully closed nothing can ring, so the Meals
// screen also offers a calendar file whose daily events ring on the phone
// itself (engine/alarms.js alarmsIcs). On iPhone and iPad, web notifications
// work only after the app is added to the Home Screen (iOS 16.4 and later).

import { nextMealAlarm } from '../engine/alarms.js';
import { toast } from './dom.js';

let timer = null;
let lastKey = '';
const MAX_WAIT = 30 * 60 * 1000; // wake at least every 30 minutes, so a sleeping laptop catches up

function isIos() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function isStandalone() {
  return navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
}

/** 'on' | 'ask' | 'denied' | 'ios-install' | 'unsupported' */
export function alarmSupport() {
  if (typeof window === 'undefined') return 'unsupported';
  if (!('Notification' in window)) return isIos() && !isStandalone() ? 'ios-install' : 'unsupported';
  if (Notification.permission === 'granted') return 'on';
  if (Notification.permission === 'denied') return 'denied';
  return 'ask';
}

/** Ask once for notification permission (call from a tap). Returns alarmSupport() afterwards. */
export async function askAlarmPermission() {
  if (alarmSupport() !== 'ask') return alarmSupport();
  try { await Notification.requestPermission(); } catch (e) { /* older Safari: callback form only */ }
  return alarmSupport();
}

function loggedMeals(state, today) {
  const day = state.days[today];
  return new Set(day && Array.isArray(day.entries) ? day.entries.map((e) => e.meal) : []);
}

async function ring(ctx, meal) {
  const title = `Time for ${meal.toLowerCase()}`;
  const url = `./#/add?meal=${encodeURIComponent(meal)}`;
  if (alarmSupport() === 'on') {
    try {
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
      const opts = { body: 'Tap to log it in Portion Daily.', tag: 'portion-daily-meal', icon: './icons/icon-192.png', badge: './icons/icon-192.png', data: { url } };
      if (reg) await reg.showNotification(title, opts);
      else new Notification(title, opts).onclick = () => { window.focus(); ctx.navigate(`/add?meal=${encodeURIComponent(meal)}`); };
      return;
    } catch (e) { /* fall through to the in-app note */ }
  }
  if (document.visibilityState === 'visible') toast(`${title}.`, { ms: 8000, action: { label: 'Log it', run: () => ctx.navigate(`/add?meal=${encodeURIComponent(meal)}`) } });
}

/** (Re)start the one timer from the current settings. Cheap; call after any change. */
export function scheduleAlarms(ctx) {
  const state = ctx.state;
  const alarms = state.prefs.reminders && state.prefs.reminders.mealAlarms;
  const today = ctx.today();
  const now = ctx.now();
  const next = nextMealAlarm({ meals: state.prefs.meals, alarms, now, loggedToday: loggedMeals(state, today) });
  const key = next ? `${next.meal}@${next.at.getTime()}` : '';
  if (key === lastKey && timer) return;
  lastKey = key;
  clearTimeout(timer);
  timer = null;
  if (!next) return;
  const wait = next.at.getTime() - now.getTime();
  timer = setTimeout(() => {
    timer = null;
    lastKey = '';
    const due = Date.now() >= next.at.getTime() - 1000;
    const late = Date.now() - next.at.getTime() > 20 * 60 * 1000; // asleep through it: stay quiet
    const stillOn = ctx.state.prefs.reminders.mealAlarms && ctx.state.prefs.reminders.mealAlarms[next.meal] === true;
    if (due && !late && stillOn && !loggedMeals(ctx.state, ctx.today()).has(next.meal)) ring(ctx, next.meal);
    setTimeout(() => scheduleAlarms(ctx), due ? 61 * 1000 : 0); // past the minute, so the same alarm is not picked again
  }, Math.max(1000, Math.min(wait, MAX_WAIT)));
}
