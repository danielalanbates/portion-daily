// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — More: every setting, grouped by what it changes. The list
// here is the map; each section is its own small screen (#/more/<section>).
// Sections live in more-*.js and register themselves in SECTIONS below.

import { h, listRow, card, banner, segmented, switchRow, toast, confirmSheet, promptSheet, field } from '../dom.js';
import { exportJSON, exportCSV, exportWeightsCSV, exportBodyCSV, importJSON, download, eraseAll, loadPrevious, savePrevious } from '../../core/store.js';
import { adoptRemote } from '../../core/account.js';
import { accountSummary } from '../account-summary.js';
import { defaultState } from '../../core/schema.js';
import { restartSetup } from './welcome.js';
import { planSections } from './more-plan.js';
import { foodSections } from './more-food.js';
import { coachSections } from './more-coach.js';
import { motivationSections } from './more-motivation.js';
import { communitySections } from './more-community.js';
import * as fmt from '../fmt.js';
import { ACCENTS } from '../options.js';


function appearance(ctx) {
  const ui = ctx.state.prefs.ui;
  const set = (fn) => ctx.update((s) => fn(s.prefs.ui));
  return h('div', { class: 'stack' },
    card({ title: 'Theme' },
      segmented({ label: 'Theme', options: [{ label: 'Auto', value: 'auto' }, { label: 'Light', value: 'light' }, { label: 'Dark', value: 'dark' }], value: ui.theme, onChange: (v) => set((u) => { u.theme = v; }) })),
    card({ title: 'Accent color' },
      h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Accent color' }, ACCENTS.map(([id, label]) => h('button', {
        class: 'chip-btn', type: 'button', role: 'radio', 'aria-checked': String(ui.accent === id), 'aria-pressed': String(ui.accent === id), onClick: () => set((u) => { u.accent = id; }),
      }, label)))),
    card({ title: 'Reading' },
      switchRow({ label: 'Larger text', hint: 'Makes everything about one size bigger', checked: !!ui.largeText, onChange: (v) => set((u) => { u.largeText = v; }) })));
}

/** The shared BatesAI account card (core/account.js). Hidden off batesai.org. */
function accountCard(ctx) {
  const acc = ctx.account;
  if (!acc || !acc.status.available) return null;
  const st = acc.status;
  if (!st.checked) return card({ title: 'Your BatesAI account' }, h('p', { class: 'muted', text: 'Checking whether you are signed in…' }));
  if (!st.signedIn) {
    return card({ title: 'Your BatesAI account (optional)' },
      h('p', { class: 'muted', text: 'Sign in with the same BatesAI account you use for every BatesAI app, by Google or by email, to keep your diary in your account and use it on any device. Without signing in, everything stays on this device.' }),
      st.error === 'offline' ? h('p', { class: 'small muted', text: 'You seem to be offline, so sign-in cannot be checked right now.' }) : null,
      h('a', { class: 'btn btn-primary btn-block', href: acc.signInUrl() }, 'Sign in with Google'),
      h('button', { class: 'btn btn-secondary btn-block', type: 'button', onClick: () => ctx.navigate('/account?from=more') }, 'Use a BatesAI email account'));
  }
  const who = st.user.email || st.user.name || 'you signed in with';
  const previous = h('div', { class: 'list' });
  loadPrevious().then((prev) => {
    if (!prev) return;
    previous.append(listRow({ title: 'Put back the copy that was replaced', sub: `Kept ${new Date(prev.savedAt).toLocaleString()}, ${prev.why}`, iconName: 'repeat', onClick: async () => {
      if (!(await confirmSheet({ title: 'Put back the earlier copy?', message: 'The diary you see now is kept in its place, so you can swap back again.', confirmLabel: 'Put it back' }))) return;
      const current = JSON.parse(JSON.stringify(ctx.state));
      let next;
      try { next = adoptRemote(ctx.state, prev.doc); } catch (e) { toast('That copy could not be read.'); return; }
      await savePrevious(current, 'swapped out when you put back the earlier copy');
      ctx.store.replace(next, 'restore');
      toast('The earlier copy is back.');
      ctx.refresh({ force: true });
    } }));
  });
  const problem = st.error === 'too-large' ? 'Your diary is too large to keep in your account. Use a backup file instead.'
    : st.error === 'offline' ? 'Offline. Your changes are saved on this device and go to your account when you are back online.'
      : st.error ? 'Could not reach your account just now. Your data is safe on this device.' : '';
  return h('div', { class: 'stack' }, accountSummary(ctx, { manage: false }), card({ title: 'Sync with your account' },
    h('p', { class: 'muted', text: `Your diary is kept in the account ${who} and follows you to any device where you sign in.` }),
    problem ? banner({ tone: 'warn', text: problem }) : null,
    switchRow({ label: 'Keep this device in sync', hint: 'Turn off to keep this device separate. The copy in your account is not touched.', checked: !st.off, onChange: (v) => acc.setOff(!v) }),
    h('div', { class: 'list' },
      st.off ? null : listRow({ title: st.syncing ? 'Syncing…' : 'Sync now', sub: st.lastSyncAt ? `Last synced ${new Date(st.lastSyncAt).toLocaleString()}` : 'Not synced yet', iconName: 'cloud', onClick: async () => { await acc.syncNow(); if (!acc.status.error) toast('Synced.'); } }),
      listRow({ title: 'Remove my diary from my account', sub: 'This device keeps its copy', iconName: 'trash', onClick: async () => {
        if (!(await confirmSheet({ title: 'Remove your diary from your account?', message: 'The copy in your BatesAI account is deleted and this device stops syncing. The diary on this device is not touched. Other signed-in devices keep their own copies and will save them again unless you turn off sync there too.', confirmLabel: 'Remove', danger: true }))) return;
        try { await acc.removeFromAccount(); toast('Removed from your account.'); } catch (e) { toast('Could not reach your account. Nothing was removed.'); }
      } }),
      null),
    previous));
}

function data(ctx) {
  const state = ctx.state;
  const today = ctx.today();
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onChange: async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let next;
    try { next = importJSON(await file.text()); } catch (err) { toast('That file is not a Portion Daily backup.'); return; }
    if (!(await confirmSheet({ title: 'Replace everything on this device?', message: 'The backup will replace all the Portion Daily data on this device. Export first if you want to keep a copy of what is here now.', confirmLabel: 'Replace', danger: true }))) return;
    if (!next.meta.onboardedAt) next.meta.onboardedAt = new Date().toISOString();
    ctx.store.replace(next, 'import');
    toast('Backup restored.');
    ctx.navigate('/today', { replace: true });
  } });

  const backupOn = !!state.prefs.cloudBackup;
  const backupNow = async () => {
    try { await ctx.api.backup.put(state.meta.deviceId, ctx.state); ctx.update((s) => { s.meta.lastBackupAt = new Date().toISOString(); }); toast('Backed up.'); }
    catch (e) { toast(e.message === 'too large' ? 'Your data is too large for the online backup. Use a backup file instead.' : 'Could not reach the backup server. Your data is safe on this device.'); }
  };

  return h('div', { class: 'stack' },
    accountCard(ctx),
    card({ title: 'Your data' },
      h('p', { class: 'muted', text: 'Everything you log is stored on this device, and nowhere else unless you sign in or turn on an option below. Clearing your browser data for this site erases it, so keep a backup.' }),
      h('div', { class: 'list' },
        listRow({ title: 'Save a backup file', sub: 'Everything, as one file you keep', iconName: 'download', onClick: () => { download(`portion-daily-${today}.json`, exportJSON(ctx.state), 'application/json'); toast('Backup file saved.'); } }),
        listRow({ title: 'Restore from a backup file', iconName: 'upload', onClick: () => fileInput.click() }),
        listRow({ title: 'Export the food log (CSV)', sub: 'Opens in any spreadsheet', iconName: 'share', onClick: () => download(`portion-daily-food-${today}.csv`, exportCSV(ctx.state), 'text/csv') }),
        listRow({ title: 'Export weigh-ins (CSV)', iconName: 'share', onClick: () => download(`portion-daily-weight-${today}.csv`, exportWeightsCSV(ctx.state), 'text/csv') }),
        (ctx.state.body || []).length ? listRow({ title: 'Export body check-ins (CSV)', iconName: 'share', onClick: () => download(`portion-daily-body-${today}.csv`, exportBodyCSV(ctx.state), 'text/csv') }) : null),
      fileInput),
    card({ title: 'Online backup (optional)' },
      h('p', { class: 'muted', text: 'Keeps one private copy of your data on the Portion Daily server so you can restore it or move to another device. It is stored under a long random key that only this device holds, with no sign-in, and nobody can look it up. Off by default. If you sign in above you do not need this.' }),
      switchRow({ label: 'Online backup', checked: backupOn, onChange: async (v) => {
        if (v) { ctx.update((s) => { s.prefs.cloudBackup = true; }); await backupNow(); return; }
        const remove = await confirmSheet({ title: 'Turn off online backup?', message: 'The copy on the server will be deleted. Your data stays on this device.', confirmLabel: 'Turn off and delete' });
        if (!remove) { ctx.refresh({ force: true }); return; }
        try { await ctx.api.backup.remove(state.meta.deviceId); } catch (e) { toast('Could not reach the server; the online copy will be removed next time.'); }
        ctx.update((s) => { s.prefs.cloudBackup = false; s.meta.lastBackupAt = null; });
      } }),
      backupOn ? h('div', { class: 'list' },
        listRow({ title: 'Back up now', sub: state.meta.lastBackupAt ? `Last backup ${new Date(state.meta.lastBackupAt).toLocaleString()}` : 'Not backed up yet', iconName: 'cloud', onClick: backupNow }),
        listRow({ title: 'Move to another device', sub: 'Get a one-time code, valid ten minutes', iconName: 'share', onClick: async () => {
          try {
            await ctx.api.backup.put(state.meta.deviceId, ctx.state);
            const r = await ctx.api.backup.link(state.meta.deviceId);
            await confirmSheet({ title: 'Your one-time code', message: `${r.code}\n\nOn the other device open Portion Daily → More → Backup and data → Enter a code. The code works once and expires in ten minutes.`, confirmLabel: 'Done', cancelLabel: 'Close' });
          } catch (e) { toast('Could not reach the backup server.'); }
        } })) : null,
      h('div', { class: 'list' }, listRow({ title: 'Enter a code from another device', iconName: 'lock', onClick: async () => {
        const code = await promptSheet({ title: 'Enter your code', label: 'One-time code', placeholder: 'ABCD2345', maxlength: 12, confirmLabel: 'Restore', validate: (v) => (v.replace(/[^a-z0-9]/gi, '').length === 8 ? null : 'The code has 8 letters and numbers.') });
        if (!code) return;
        try {
          const r = await ctx.api.backup.claim(code);
          const next = importJSON(JSON.stringify(r.state));
          next.meta.deviceId = r.device;
          next.prefs.cloudBackup = true;
          if (!next.meta.onboardedAt) next.meta.onboardedAt = new Date().toISOString();
          ctx.store.replace(next, 'import');
          toast('Your data is here.');
          ctx.navigate('/today', { replace: true });
        } catch (e) { toast(e.status === 404 ? 'That code was not found or has expired.' : 'Could not reach the backup server.'); }
      } }))),
    card({ title: 'Start over' },
      h('div', { class: 'list' },
        listRow({ title: 'Redo setup', sub: 'Keeps your log; asks the setup questions again', iconName: 'repeat', onClick: () => { restartSetup(ctx, 1); ctx.update((s) => { s.meta.onboardedAt = null; }); ctx.navigate('/welcome'); } }),
        listRow({ title: 'Erase everything', sub: 'Removes all Portion Daily data from this device', iconName: 'trash', danger: true, chevron: false, onClick: async () => {
          if (!(await confirmSheet({ title: 'Erase everything?', message: `This removes your whole diary, weigh-ins, foods and settings from this device. It cannot be undone. Save a backup file first if you might want it back.${ctx.account && ctx.account.status.signedIn ? ' The copy in your BatesAI account is not touched; remove it with Remove my diary from my account.' : ''}`, confirmLabel: 'Erase everything', danger: true }))) return;
          if (state.prefs.cloudBackup) { try { await ctx.api.backup.remove(state.meta.deviceId); } catch (e) { /* offline */ } }
          if (state.social.enabled) { try { await ctx.api.social.leave(state.meta.deviceId); } catch (e) { /* offline */ } }
          await eraseAll();
          if (ctx.account) ctx.account.forgetDevice();
          try { localStorage.removeItem('portiondaily.ui'); } catch (e) { /* ignore */ }
          if ('caches' in window) { try { for (const k of await caches.keys()) if (k.startsWith('portion-daily-')) await caches.delete(k); } catch (e) { /* ignore */ } }
          const fresh = defaultState(new Date());
          fresh.meta.deviceId = null;
          location.hash = '#/welcome';
          location.reload();
        } }))));
}

/** "Build 3f1512 · Check for updates": the build is the fingerprint in the
 *  service worker's cache name, so it changes with every release. */
function buildLine() {
  const label = h('span', { class: 'muted small', text: 'Build: checking…' });
  if ('caches' in window) {
    caches.keys().then((keys) => {
      const k = keys.filter((x) => x.startsWith('portion-daily-')).sort().pop();
      label.textContent = k ? `Build ${k.split('-').pop().slice(0, 6)}` : 'Build: not saved for offline yet';
    }).catch(() => { label.textContent = ''; });
  } else label.textContent = '';
  const btn = h('button', { class: 'btn btn-ghost btn-small', type: 'button', onClick: async () => {
    btn.disabled = true;
    btn.textContent = 'Checking…';
    try {
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
      if (reg) await reg.update();
    } catch (e) { /* offline */ }
    location.reload();
  } }, 'Check for updates');
  return h('div', { class: 'row' }, label, btn);
}

function about(ctx) {
  return h('div', { class: 'stack' },
    card({ title: 'Portion Daily' },
      h('p', { text: 'A free food diary and nutrition coach. No ads, no subscription, and signing in is optional.' }),
      h('p', { class: 'muted', text: `Version ${ctx.version}. Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.` }),
      buildLine(),
      h('div', { class: 'list' },
        listRow({ title: 'Help and feedback', sub: 'help@batesai.org', iconName: 'heart', href: 'mailto:help@batesai.org' }),
        listRow({ title: 'batesai.org', iconName: 'share', href: 'https://batesai.org' }))),
    card({ title: 'How the coaching works' },
      h('p', { class: 'muted', text: 'Every number comes from fixed rules built on published research: energy needs, the weight trend, safe rates of change, protein, and how diet phases are planned. Each rule has an id (such as E2 or G7) that you will see beside the app\'s decisions. The conversational coach only phrases what those rules worked out.' }),
      h('p', { class: 'muted', text: 'Portion Daily gives general wellness guidance. It is not medical care, and it does not replace advice from your doctor or dietitian.' })),
    card({ title: 'Food data and credits' },
      h('ul', { class: 'stack small muted' },
        h('li', { text: 'Common foods, restaurant dishes and vitamins: USDA FoodData Central (SR Legacy, Foundation Foods and the survey foods; public domain). Plain names and a few everyday portions are added by Portion Daily; nutrient values are unchanged.' }),
        h('li', { text: 'Brand-name foods and their barcodes (United States): USDA FoodData Central, Branded Foods (public domain). The label as the manufacturer filed it; recipes change, so the package is the final word.' }),
        h('li', { text: 'Other packaged foods and barcodes: Open Food Facts (Open Database License). Entries are crowd-sourced and can be wrong: check the label.' }),
        h('li', { text: 'Barcode scanning on some browsers: html5-qrcode (Apache License 2.0).' }))),
    card({ title: 'Privacy' },
      h('ul', { class: 'stack small muted' },
        h('li', { text: 'Your diary, weight and settings stay on this device unless you sign in with your BatesAI account. Signed in, one copy is kept in your account so it follows you; you can remove it any time.' }),
        h('li', { text: 'Searching packaged foods or a barcode sends only the search words or the barcode to the Portion Daily server and Open Food Facts.' }),
        h('li', { text: 'Online backup, community and the cloud coach are optional and off until you turn them on. Each says exactly what it sends.' }),
        h('li', { text: 'No analytics, no advertising, no tracking.' }))));
}

/** Every section: id → { title, sub, icon, group, render }. */
function sections(ctx) {
  return [
    ...planSections(ctx),
    ...coachSections(ctx),
    ...foodSections(ctx),
    ...motivationSections(ctx),
    ...communitySections(ctx),
    { id: 'appearance', group: 'App', title: 'Look', sub: 'Theme, color, text size', icon: 'palette', render: appearance },
    { id: 'data', group: 'App', title: 'Backup and data', sub: 'Export, restore, online backup, erase', icon: 'cloud', render: data },
    { id: 'about', group: 'App', title: 'About, the science, privacy', sub: `Version ${ctx.version}`, icon: 'info', render: about },
  ];
}

/**
 * The More list mirrors setup: the first group holds every setup answer, in the
 * order setup asks them, so a setting is always "change this answer". The rest
 * are things you build up (habits, foods, pledge, community) and the app itself.
 * A section not named here falls to the end of its own group.
 */
export const MORE_LAYOUT = [
  { group: 'Your setup answers', hint: 'Everything setup asked, in the same order. Change any answer here.', ids: ['goal', 'profile', 'health', 'rules', 'tracking', 'motivation', 'meals', 'coach', 'appearance', 'targets'] },
  { group: 'Your things', ids: ['habits', 'foods', 'pledge', 'community'] },
  { group: 'Account and app', ids: ['data', 'about'] },
];

export function layoutSections(all) {
  const placed = new Set();
  const out = [];
  for (const g of MORE_LAYOUT) {
    for (const id of g.ids) { const s = all.find((x) => x.id === id); if (s) { out.push({ ...s, group: g.group }); placed.add(id); } }
  }
  return [...out, ...all.filter((s) => !placed.has(s.id))];
}

function index(ctx) {
  const all = layoutSections(sections(ctx));
  const groups = [...new Set(all.map((s) => s.group))];
  return h('div', { class: 'stack', dataset: { screen: 'more' } }, accountSummary(ctx), groups.map((g) => {
    const hint = (MORE_LAYOUT.find((x) => x.group === g) || {}).hint;
    return h('section', { class: 'card' },
      h('h2', { class: 'card-title', text: g }),
      hint ? h('p', { class: 'muted small', text: hint }) : null,
      h('div', { class: 'list' }, all.filter((s) => s.group === g && !s.hidden).map((s) => listRow({ title: s.title, sub: typeof s.sub === 'function' ? s.sub(ctx) : s.sub, iconName: s.icon, href: `#/more/${s.id}` }))));
  }));
}

export function register(define, ctx) {
  define('/more', { title: 'More', tab: 'more', render: (c) => index(c) });
  define('/more/:section', {
    title: (params) => { const s = sections(ctx).find((x) => x.id === params.section); return s ? s.title : 'More'; },
    tab: 'more', back: '/more',
    render: (c, params) => {
      const s = sections(c).find((x) => x.id === params.section);
      return s ? h('div', { dataset: { screen: `more-${s.id}` } }, s.render(c)) : index(c);
    },
  });
}

export { fmt, banner };
