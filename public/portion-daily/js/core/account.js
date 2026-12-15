// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the shared BatesAI account (the same Google or email sign-in
// as every batesai.org app). Signed out, nothing changes: the diary lives on the device.
// Signed in, the whole state document is kept in the member's account
// (functions/api/portiondaily/[[path]].js) so it follows them to any device.
//
// How the two copies are kept in step (decide() below is the whole rule):
//   - a small record per device (localStorage LS_SYNC) remembers which account
//     it last synced with, the account copy's time at that moment (remoteAt),
//     and whether the user has changed anything since (dirty);
//   - account copy unchanged since then → push this device's changes, if any;
//   - account copy changed elsewhere and nothing changed here → take it;
//   - both changed → the newer one wins and the other is kept on the device
//     (store.savePrevious) with a way to put it back;
//   - first time this device meets this account → take the account copy if this
//     device has no diary yet, otherwise ask which to keep;
//   - a document that has not finished setup is never pushed, so a fresh or
//     erased device cannot overwrite a real diary.
// Device-bound parts (device id, device-code backup, community membership) stay
// with the device and are never taken from another one.

import { importJSON, savePrevious } from './store.js';

export const LS_SYNC = 'portiondaily.account';
const API = '/api/portiondaily';
const PUSH_DELAY_MS = 3000;
const RETURN_PATH = '/portion-daily/#/more/data';

/** Where the shared Google sign-in starts; it comes back to Backup and data. */
export function signInUrl(returnPath = RETURN_PATH) {
  return `/api/auth/oauth/google?return_to=${encodeURIComponent(returnPath)}`;
}

/** Only the batesai.org origin has the session cookie; anywhere else (local test server) shows no account. */
export function accountAvailable(loc = (typeof location !== 'undefined' ? location : null)) {
  return !!loc && /(^|\.)batesai\.org$/.test(loc.hostname);
}

const AUTH_ERRORS = {
  cancelled: 'Google sign-in was canceled. You are not signed in.',
  state_mismatch: 'Google sign-in timed out or was started in another tab. Please try again.',
  bad_response: 'Google sign-in did not finish. Please try again.',
  sign_in_failed: 'Google sign-in did not go through. Please try again, or use a BatesAI email account.',
  server_error: 'The sign-in server had a problem. Please try again in a minute.',
};

/**
 * After the shared Google sign-in the server sends the browser back with
 * ?signed_in=1 (success) or ?error=<reason> (functions/membership.js).
 * Returns { kind: 'signed-in' | 'failed' | null, message } and never throws.
 */
export function readAuthReturn(search) {
  let q;
  try { q = new URLSearchParams(search || ''); } catch (e) { return { kind: null }; }
  if (q.get('signed_in') === '1') return { kind: 'signed-in' };
  const err = q.get('error');
  if (err) return { kind: 'failed', reason: err, message: AUTH_ERRORS[err] || 'Sign-in did not go through. Please try again.' };
  return { kind: null };
}

/** The message to show once the account check after a sign-in return has run. */
export function authReturnMessage(ret, status) {
  if (!ret || !ret.kind) return null;
  if (ret.kind === 'failed') return ret.message;
  if (status && status.signedIn && status.user) {
    const how = status.user.method === 'google' ? 'Google' : status.user.method === 'apple' ? 'Apple' : 'your BatesAI account';
    return `Signed in with ${how}${status.user.email ? ` as ${status.user.email}` : ''}. Your diary now syncs to this account.`;
  }
  if (status && status.error === 'offline') return 'Signed in, but you are offline. Your account will show once you are back online.';
  return 'Google sign-in finished, but this browser did not keep it. Check that cookies are allowed for batesai.org, then try again.';
}

export function hasDiary(state) {
  if (!state || !state.meta || !state.meta.onboardedAt) return false;
  const days = state.days && typeof state.days === 'object' ? Object.values(state.days) : [];
  return days.some((d) => d && Array.isArray(d.entries) && d.entries.length) || (Array.isArray(state.weights) && state.weights.length > 0);
}

const stampOf = (s) => {
  const t = s && s.meta ? Date.parse(s.meta.updatedAt) : NaN;
  return Number.isFinite(t) ? t : 0;
};

/**
 * What to do now. remote is { doc, updatedAt } (doc null when the account has
 * none); sync is this device's record or null. Returns
 *   { action: 'none' | 'push' | 'pull' | 'ask', keep?: 'local' | 'remote' }
 * where keep names the copy that must be saved on the device before it is replaced.
 */
export function decide({ local, remote, sync, email }) {
  const ready = !!(local && local.meta && local.meta.onboardedAt);
  if (!remote || !remote.doc) return { action: ready ? 'push' : 'none' };
  const known = sync && sync.email === email && Number.isFinite(sync.remoteAt);
  if (!known) {
    if (!hasDiary(local)) return { action: 'pull' };
    return { action: 'ask' };
  }
  const changedThere = remote.updatedAt > sync.remoteAt;
  const changedHere = !!sync.dirty && ready;
  if (!changedThere) return { action: changedHere ? 'push' : 'none' };
  if (!changedHere) return { action: 'pull' };
  return stampOf(local) > remote.updatedAt ? { action: 'push', keep: 'remote' } : { action: 'pull', keep: 'local' };
}

/** The account copy, made ready for this device: migrated, with this device's own parts kept. */
export function adoptRemote(local, doc) {
  const next = importJSON(JSON.stringify(doc));
  if (local && local.meta && local.meta.deviceId) next.meta.deviceId = local.meta.deviceId;
  if (local && local.prefs) next.prefs.cloudBackup = !!local.prefs.cloudBackup;
  if (local && local.meta) next.meta.lastBackupAt = local.meta.lastBackupAt || null;
  if (local && local.social) next.social = JSON.parse(JSON.stringify(local.social));
  if (!next.meta.onboardedAt) next.meta.onboardedAt = new Date().toISOString();
  return next;
}

export function readSync(storage) {
  try {
    const v = JSON.parse(storage.getItem(LS_SYNC) || 'null');
    return v && typeof v === 'object' ? v : null;
  } catch (e) { return null; }
}

export function writeSync(storage, value) {
  try {
    if (value) storage.setItem(LS_SYNC, JSON.stringify(value));
    else storage.removeItem(LS_SYNC);
  } catch (e) { /* private mode: sync still works for this visit */ }
}

async function call(fetchImpl, path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetchImpl(`${API}${path}`, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    const err = new Error('offline'); err.status = 0; throw err;
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* not JSON */ }
  if (!res.ok) { const err = new Error((data && data.error) || `HTTP ${res.status}`); err.status = res.status; throw err; }
  return data;
}

/**
 * The account for one running app. store is core/store.js's store; askWhich()
 * resolves 'remote', 'local' or null (decide later) when both copies have a diary;
 * onStatus(status) runs after every change of status (to repaint).
 */
export function createAccount({ store, storage = globalThis.localStorage, fetchImpl = (...a) => globalThis.fetch(...a), askWhich = async () => null, onStatus = () => {}, notify = () => {}, now = () => new Date(), available = accountAvailable }) {
  const status = { available: false, checked: false, signedIn: false, user: null, syncing: false, lastSyncAt: null, error: null, off: false };
  let pushTimer = null;
  let busy = null;
  let changes = 0;   // user changes since the last successful sync (guards a push that overlaps an edit)

  const setStatus = (patch) => { Object.assign(status, patch); onStatus(status); };
  const sync = () => readSync(storage);
  const saveSync = (patch) => { const v = { ...(sync() || {}), ...patch }; writeSync(storage, v); status.off = !!v.off; return v; };

  // Any change the user makes marks this device's copy as changed. Upkeep writes are silent and do not.
  store.subscribe((s, reason) => {
    if (reason === 'cloud' || reason === 'quiet') return;
    if (!status.signedIn) return;
    const rec = sync();
    if (!rec || rec.email !== status.user.email) return;
    changes += 1;
    saveSync({ dirty: true });
    schedulePush();
  });

  function schedulePush() {
    if (!status.signedIn || status.off) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { pushTimer = null; run(); }, PUSH_DELAY_MS);
  }

  async function check() {
    status.available = typeof available === 'function' ? !!available() : !!available;
    if (!status.available) { setStatus({ checked: true, signedIn: false, user: null }); return status; }
    try {
      const me = await call(fetchImpl, '/me');
      const signedIn = !!(me && me.signedIn && me.user);
      const rec = sync();
      // A different member on this browser: forget the old record (their data is not touched).
      if (signedIn && rec && rec.email && rec.email !== me.user.email) writeSync(storage, null);
      if (!signedIn && rec) writeSync(storage, rec.off ? { off: true } : null);
      setStatus({ checked: true, signedIn, user: signedIn ? me.user : null, error: null, off: !!(sync() || {}).off });
    } catch (e) {
      setStatus({ checked: true, error: e.status === 0 ? 'offline' : 'error' });
    }
    return status;
  }

  async function pull(remote, keep) {
    const local = store.state;
    if (keep === 'local') await savePrevious(JSON.parse(JSON.stringify(local)), 'replaced by your account copy', now());
    const next = adoptRemote(local, remote.doc);
    store.replace(next, 'cloud');
    saveSync({ email: status.user.email, remoteAt: remote.updatedAt, dirty: false });
    changes = 0;
    notify(keep === 'local' ? 'pulled-newer' : 'pulled');
  }

  async function push(remote, keep) {
    const local = store.state;
    if (!local.meta || !local.meta.onboardedAt) return;
    if (keep === 'remote' && remote && remote.doc) await savePrevious(remote.doc, 'replaced by this device', now());
    const before = changes;
    const r = await call(fetchImpl, '/state', { method: 'PUT', body: { doc: local } });
    if (r && r.saved) {
      saveSync({ email: status.user.email, remoteAt: r.updatedAt, dirty: changes !== before });
      if (changes === before) changes = 0;
      return;
    }
    // Another device saved a newer copy while we were busy: it wins, and this copy is kept here.
    if (r && r.doc) await pull({ doc: r.doc, updatedAt: r.updatedAt }, 'local');
  }

  async function syncNow() {
    if (!status.signedIn || status.off) return status;
    setStatus({ syncing: true });
    try {
      const remote = await call(fetchImpl, '/state');
      const plan = decide({ local: store.state, remote, sync: sync(), email: status.user.email });
      if (plan.action === 'ask') {
        const which = await askWhich({ remote, local: store.state });
        if (which === 'remote') await pull(remote, 'local');
        else if (which === 'local') { saveSync({ email: status.user.email, remoteAt: remote.updatedAt, dirty: true }); await push(remote, 'remote'); }
      } else if (plan.action === 'pull') await pull(remote, plan.keep);
      else if (plan.action === 'push') await push(remote, plan.keep);
      else if (!sync() || sync().email !== status.user.email) saveSync({ email: status.user.email, remoteAt: remote.updatedAt || 0, dirty: false });
      setStatus({ syncing: false, lastSyncAt: now().toISOString(), error: null });
    } catch (e) {
      if (e.status === 401) { setStatus({ syncing: false, signedIn: false, user: null }); return status; }
      setStatus({ syncing: false, error: e.message === 'too large' ? 'too-large' : (e.status === 0 ? 'offline' : 'error') });
    }
    return status;
  }

  /** One sync at a time; a second call while one runs waits for it. */
  function run() {
    if (!busy) busy = syncNow().finally(() => { busy = null; });
    return busy;
  }

  return {
    status,
    signInUrl,
    async start() { await check(); if (status.signedIn) await run(); return status; },
    /**
     * Sign in, or make a new BatesAI account, with an email and password (the
     * same accounts as every BatesAI app). The server sets the shared session
     * cookie; then this device syncs as after Google sign-in.
     * mode is 'signin' or 'create'. Resolves status; throws Error(message) on a refusal.
     */
    async emailAuth(mode, { name = '', email, password }) {
      const path = mode === 'create' ? '/api/auth/register' : '/api/auth/login';
      let res;
      try {
        res = await fetchImpl(path, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, password, web: true }),
        });
      } catch (e) { throw new Error('You seem to be offline. Try again when you are connected.'); }
      let data = null;
      try { data = await res.json(); } catch (e) { /* not JSON */ }
      if (!res.ok) throw new Error((data && data.error) || 'That did not work. Try again.');
      await check();
      if (!status.signedIn) throw new Error('Signed in, but this browser did not keep the sign-in. Check that cookies are allowed for batesai.org.');
      await run();
      return status;
    },
    syncNow: run,
    /** Sign out of BatesAI (every batesai.org app). The diary stays on this device. */
    async signOut() {
      clearTimeout(pushTimer);
      if (status.signedIn && sync() && sync().dirty) { try { await run(); } catch (e) { /* keep going */ } }
      try { await fetchImpl('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }); } catch (e) { /* offline: the cookie stays until it expires */ }
      writeSync(storage, null);
      setStatus({ signedIn: false, user: null, lastSyncAt: null, off: false });
    },
    /** Stop or restart syncing this device; the account copy is not touched. */
    async setOff(off) {
      saveSync({ off: !!off });
      setStatus({ off: !!off });
      if (!off) await run();
    },
    /** Delete the copy in the account; this device keeps its diary and stops syncing. */
    async removeFromAccount() {
      await call(fetchImpl, '/state', { method: 'DELETE' });
      writeSync(storage, { off: true });
      setStatus({ off: true, lastSyncAt: null });
    },
    /** After "Erase everything": do not pull the account copy back by itself. */
    forgetDevice() { writeSync(storage, { off: true }); },
  };
}
