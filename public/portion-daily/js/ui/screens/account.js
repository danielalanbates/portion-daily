// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — "Keep your diary in your BatesAI account". Shown right after
// the setup questionnaire (and from the first screen and More → Backup and data).
// Two ways in, both the shared BatesAI account every batesai.org app uses:
//   - Google (the shared OAuth start in core/account.js), or
//   - a BatesAI email account: create one or sign in (POST /api/auth/register|login).
// Skipping keeps everything on this device, exactly as before.
//
// Route: #/account?from=setup|welcome|more&mode=create|signin

import { h, field, segmented, toast, banner } from '../dom.js';
import { accountAvailable, signInUrl } from '../../core/account.js';

const RETURN = { setup: '/today', welcome: '/welcome', more: '/more/data' };

// The form survives re-renders (and a refresh that waits for typing to stop).
let form = null;

function freshForm(query) {
  return { mode: query.mode === 'signin' ? 'signin' : 'create', name: '', email: '', password: '', busy: false, error: '' };
}

function leaveTo(ctx, from) {
  form = null;
  ctx.navigate(RETURN[from] || '/today', { replace: true });
}

function input(props, onInput) {
  return h('input', { class: 'input', ...props, onInput: (e) => onInput(e.target.value) });
}

async function submit(ctx, from) {
  const f = form;
  const email = f.email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { f.error = 'Enter your email address.'; ctx.refresh({ force: true }); return; }
  if (f.password.length < 8) { f.error = 'Passwords are at least 8 characters.'; ctx.refresh({ force: true }); return; }
  f.busy = true; f.error = '';
  ctx.refresh({ force: true });
  try {
    const st = await ctx.account.emailAuth(f.mode, { name: f.name.trim(), email, password: f.password });
    toast(f.mode === 'create' ? 'Your BatesAI account is ready. Your diary is kept in it now.' : `Signed in as ${st.user.email || st.user.name}.`);
    leaveTo(ctx, from === 'welcome' && ctx.state.meta.onboardedAt ? 'setup' : from);
  } catch (e) {
    f.busy = false;
    f.error = e.message;
    f.password = '';
    ctx.refresh({ force: true });
  }
}

function render(ctx, params, query) {
  if (!form) form = freshForm(query || {});
  const from = (query && query.from) || 'setup';
  const acc = ctx.account;
  const st = acc ? acc.status : null;
  const notNow = from === 'setup' ? 'Not now, keep it on this device' : 'Back';

  if (!accountAvailable() || !acc) {
    return h('div', { class: 'stack-l' },
      h('h1', { class: 'big-title', text: 'BatesAI account' }),
      h('p', { class: 'lead', text: 'Accounts work on batesai.org. Here your diary stays on this device.' }),
      h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: () => leaveTo(ctx, from) }, 'Continue'));
  }

  if (st && st.signedIn) {
    return h('div', { class: 'stack-l' },
      h('h1', { class: 'big-title', text: 'You are signed in' }),
      h('p', { class: 'lead', text: `Signed in as ${st.user.email || st.user.name}. Your diary is kept in your BatesAI account and follows you to any device where you sign in.` }),
      h('button', { class: 'btn btn-primary btn-block', type: 'button', onClick: () => leaveTo(ctx, from === 'welcome' ? 'setup' : from) }, 'Continue'));
  }

  const f = form;
  const creating = f.mode === 'create';
  const googleReturn = from === 'setup' ? '/portion-daily/#/today' : from === 'more' ? '/portion-daily/#/more/data' : '/portion-daily/#/welcome';

  return h('div', { class: 'stack-l', dataset: { step: 'account' } },
    h('div', { class: 'stack' },
      h('h1', { class: 'big-title', text: from === 'setup' ? 'Keep your diary safe' : 'Your BatesAI account' }),
      h('p', { class: 'lead', text: 'Sign in with the same BatesAI account you use for every BatesAI app. Your diary is kept in your account and follows you to any device. Without an account, it stays on this device only.' })),
    st && st.error === 'offline' ? banner({ tone: 'warn', text: 'You seem to be offline, so you cannot sign in right now. You can do it later in More → Backup and data.' }) : null,
    h('a', { class: 'btn btn-primary btn-block', href: signInUrl(googleReturn) }, 'Continue with Google'),
    h('p', { class: 'small muted center', text: 'or use a BatesAI email account' }),
    h('form', { class: 'card stack', novalidate: true, onSubmit: (e) => { e.preventDefault(); if (!f.busy) submit(ctx, from); } },
      segmented({ label: 'Email account', options: [{ label: 'Create account', value: 'create' }, { label: 'Sign in', value: 'signin' }], value: f.mode,
        onChange: (v) => { f.mode = v; f.error = ''; ctx.refresh({ force: true }); } }),
      creating ? field({ label: 'Your name (optional)' }, input({ type: 'text', value: f.name, autocomplete: 'name', maxlength: '80' }, (v) => { f.name = v; })) : null,
      field({ label: 'Email' }, input({ type: 'email', value: f.email, autocomplete: 'email', inputmode: 'email', autocapitalize: 'off', spellcheck: 'false', required: true }, (v) => { f.email = v; })),
      field({ label: 'Password', hint: creating ? 'At least 8 characters.' : '' },
        input({ type: 'password', value: f.password, autocomplete: creating ? 'new-password' : 'current-password', minlength: '8', required: true }, (v) => { f.password = v; })),
      f.error ? h('p', { class: 'field-error', role: 'alert', text: f.error }) : null,
      h('button', { class: 'btn btn-primary btn-block', type: 'submit', disabled: f.busy }, f.busy ? 'One moment…' : (creating ? 'Create my BatesAI account' : 'Sign in')),
      h('p', { class: 'small muted', text: 'There is no password reset yet, so keep your password somewhere safe. If you would rather not have another password, use Google.' })),
    h('button', { class: 'btn btn-ghost btn-block', type: 'button', onClick: () => leaveTo(ctx, from) }, notNow));
}

export function register(define) {
  define('/account', { title: 'BatesAI account', tab: null, chrome: false, render, leave: () => { form = null; } });
}
