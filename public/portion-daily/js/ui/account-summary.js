// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the linked-account card: which BatesAI account this app is
// signed in to, how (Google, Apple or email), and a way to sign in or out.
// Shown at the top of More and of More → Profile, so the account is never
// hidden away under Backup and data. Hidden off batesai.org (no account there).

import { h, card, toast, confirmSheet } from './dom.js';

const METHOD_LABEL = { google: 'Google', apple: 'Apple', email: 'email and password' };

/** "Signed in with Google", "Signed in with email and password", or a plain fallback. */
export function methodLine(user) {
  const m = user && METHOD_LABEL[user.method];
  return m ? `Signed in with ${m}` : 'Signed in';
}

/** The letter shown in the round badge: first letter of the name, else of the email. */
export function initialOf(user) {
  const s = (user && (user.name || user.email)) || '?';
  const c = String(s).trim().charAt(0);
  return c ? c.toUpperCase() : '?';
}

/**
 * The card. opts.manage: show the "Sync and account settings" link (off on the
 * Backup and data screen itself, which already shows those settings).
 */
export function accountSummary(ctx, { manage = true } = {}) {
  const acc = ctx.account;
  if (!acc || !acc.status || !acc.status.available) return null;
  const st = acc.status;
  if (!st.checked) {
    return card({ title: 'Your BatesAI account', class: 'account-summary' },
      h('p', { class: 'muted', text: 'Checking whether you are signed in…' }));
  }
  if (!st.signedIn) {
    return card({ title: 'Your BatesAI account', class: 'account-summary' },
      h('div', { class: 'account-row' },
        h('span', { class: 'account-badge account-badge-empty', 'aria-hidden': 'true', text: '?' }),
        h('div', { class: 'account-who' },
          h('strong', { text: 'Not signed in' }),
          h('span', { class: 'small muted', text: st.error === 'offline' ? 'Offline, so sign-in cannot be checked right now.' : 'Your diary is only on this device.' }))),
      h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: () => ctx.navigate('/account?from=more') }, 'Sign in or create an account'));
  }
  const u = st.user || {};
  return card({ title: 'Your BatesAI account', class: 'account-summary' },
    h('div', { class: 'account-row', dataset: { linked: u.method || 'unknown' } },
      h('span', { class: 'account-badge', 'aria-hidden': 'true', text: initialOf(u) }),
      h('div', { class: 'account-who' },
        u.name ? h('strong', { text: u.name }) : null,
        u.email ? h('span', { class: u.name ? 'small' : '', text: u.email }) : null,
        h('span', { class: 'small muted account-method', text: `${methodLine(u)}${st.off ? ' · sync is off on this device' : ' · diary synced to this account'}` }))),
    st.error ? h('p', { class: 'small muted', text: st.error === 'offline' ? 'Offline. Changes go to your account when you are back online.' : 'Could not reach your account just now. Your data is safe on this device.' }) : null,
    h('div', { class: 'btn-pair' },
      manage ? h('a', { class: 'btn btn-secondary', href: '#/more/data' }, 'Sync settings') : null,
      h('button', { class: 'btn btn-ghost', type: 'button', onClick: async () => {
        if (!(await confirmSheet({ title: 'Sign out?', message: 'This signs you out of every batesai.org app in this browser. Your diary stays on this device, and the copy in your account stays there.', confirmLabel: 'Sign out' }))) return;
        await acc.signOut();
        toast('Signed out.');
        ctx.refresh({ force: true });
      } }, 'Sign out')));
}
