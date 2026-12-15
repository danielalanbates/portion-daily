// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the screen registry. Each screen module exports
// register(defineScreen, ctx) and declares its own routes; this file lists
// them. A route with no module yet shows a plain "not built yet" card, so the
// shell always runs.

import { defineScreen } from '../router.js';
import { h, card, emptyState } from '../dom.js';

import * as welcome from './welcome.js';
import * as today from './today.js';
import * as add from './add.js';
import * as progress from './progress.js';
import * as coach from './coach.js';
import * as more from './more.js';
import * as account from './account.js';

// Screen modules, in the order their routes should match.
const modules = [welcome, account, today, add, progress, coach, more];

const PLACEHOLDERS = [
  ['/welcome', { title: 'Welcome', tab: null, chrome: false }],
  ['/today/:date?', { title: 'Today', tab: 'today' }],
  ['/progress/:tab?', { title: 'Progress', tab: 'progress' }],
  ['/add', { title: 'Add food', tab: 'add' }],
  ['/coach', { title: 'Coach', tab: 'coach' }],
  ['/more/:section?', { title: 'More', tab: 'more' }],
];

export function registerScreens(ctx) {
  const taken = new Set();
  const define = (pattern, screen) => { taken.add(pattern); defineScreen(pattern, screen); };
  for (const mod of modules) mod.register(define, ctx);
  for (const [pattern, meta] of PLACEHOLDERS) {
    if (taken.has(pattern)) continue;
    defineScreen(pattern, {
      ...meta,
      render: (c) => card({},
        emptyState({ iconName: 'sparkle', title: `${meta.title} is being built`, text: 'This part of Portion Daily is not ready yet.' }),
        pattern === '/welcome'
          ? h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: () => { c.update((s) => { s.meta.onboardedAt = new Date().toISOString(); }); c.navigate('/today', { replace: true }); } }, 'Skip setup')
          : null),
    });
  }
}
