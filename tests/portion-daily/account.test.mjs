// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — shared BatesAI account sync on the device (js/core/account.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { decide, adoptRemote, hasDiary, signInUrl, accountAvailable, createAccount, LS_SYNC } from '../../public/portion-daily/js/core/account.js';
import { createStore } from '../../public/portion-daily/js/core/store.js';
import { defaultState } from '../../public/portion-daily/js/core/schema.js';

const T = (h) => `2026-12-12T${String(h).padStart(2, '0')}:00:00.000Z`;
function ready(h = 10, entries = 1) {
  const s = defaultState(new Date(T(8)));
  s.meta.onboardedAt = T(8);
  s.meta.deviceId = 'dev-local';
  s.meta.updatedAt = T(h);
  if (entries) s.days['2026-12-12'] = { entries: [{ id: 'e1', name: 'Apple', grams: 100, per100: { kcal: 52, protein: 0.3 } }] };
  return s;
}
function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}

test('sign-in goes to the shared Google login and comes back to Portion Daily', () => {
  assert.equal(signInUrl(), '/api/auth/oauth/google?return_to=%2Fportion-daily%2F%23%2Fmore%2Fdata');
  assert.equal(accountAvailable({ hostname: 'batesai.org' }), true);
  assert.equal(accountAvailable({ hostname: 'www.batesai.org' }), true);
  assert.equal(accountAvailable({ hostname: 'localhost' }), false);
  assert.equal(accountAvailable({ hostname: 'evilbatesai.org' }), false);
});

test('decide: first meeting takes the account copy onto an empty device and asks when both have a diary', () => {
  const remote = { doc: ready(9), updatedAt: Date.parse(T(9)) };
  const fresh = defaultState(new Date(T(8)));
  assert.equal(hasDiary(fresh), false);
  assert.deepEqual(decide({ local: fresh, remote, sync: null, email: 'a@x' }), { action: 'pull' });
  assert.deepEqual(decide({ local: ready(), remote, sync: null, email: 'a@x' }), { action: 'ask' });
  assert.deepEqual(decide({ local: ready(), remote, sync: { email: 'b@x', remoteAt: 1 }, email: 'a@x' }), { action: 'ask' });
});

test('decide: no account copy pushes a finished setup, never a fresh device', () => {
  assert.deepEqual(decide({ local: ready(), remote: { doc: null, updatedAt: null }, sync: null, email: 'a@x' }), { action: 'push' });
  assert.deepEqual(decide({ local: defaultState(new Date()), remote: { doc: null, updatedAt: null }, sync: null, email: 'a@x' }), { action: 'none' });
});

test('decide: known account follows who changed what, and the newer copy wins when both did', () => {
  const at9 = Date.parse(T(9));
  const remoteSame = { doc: ready(9), updatedAt: at9 };
  const remoteNewer = { doc: ready(11), updatedAt: Date.parse(T(11)) };
  const clean = { email: 'a@x', remoteAt: at9, dirty: false };
  const dirty = { email: 'a@x', remoteAt: at9, dirty: true };
  assert.deepEqual(decide({ local: ready(10), remote: remoteSame, sync: clean, email: 'a@x' }), { action: 'none' });
  assert.deepEqual(decide({ local: ready(10), remote: remoteSame, sync: dirty, email: 'a@x' }), { action: 'push' });
  assert.deepEqual(decide({ local: ready(10), remote: remoteNewer, sync: clean, email: 'a@x' }), { action: 'pull' });
  assert.deepEqual(decide({ local: ready(10), remote: remoteNewer, sync: dirty, email: 'a@x' }), { action: 'pull', keep: 'local' });
  assert.deepEqual(decide({ local: ready(12), remote: remoteNewer, sync: dirty, email: 'a@x' }), { action: 'push', keep: 'remote' });
});

test('adoptRemote keeps this device\'s own parts', () => {
  const local = ready();
  local.prefs.cloudBackup = true;
  local.social = { ...local.social, enabled: true, handle: 'me-here' };
  const other = ready(11);
  other.meta.deviceId = 'dev-other';
  other.prefs.cloudBackup = false;
  other.goal.why = 'from the other phone';
  const next = adoptRemote(local, other);
  assert.equal(next.meta.deviceId, 'dev-local');
  assert.equal(next.prefs.cloudBackup, true);
  assert.equal(next.social.handle, 'me-here');
  assert.equal(next.goal.why, 'from the other phone');
});

function fakeServer({ signedIn = true, doc = null, updatedAt = null } = {}) {
  const srv = { signedIn, doc, updatedAt, puts: 0, logout: 0 };
  srv.fetch = async (url, opts = {}) => {
    const method = opts.method || 'GET';
    const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
    if (url === '/api/auth/logout') { srv.logout += 1; srv.signedIn = false; return reply({}); }
    if (url === '/api/portiondaily/me') return reply(srv.signedIn ? { signedIn: true, user: { name: 'A', email: 'a@x' } } : { signedIn: false });
    if (!srv.signedIn) return reply({ error: 'Not signed in' }, 401);
    if (method === 'GET') return reply({ doc: srv.doc, updatedAt: srv.updatedAt });
    if (method === 'DELETE') { srv.doc = null; srv.updatedAt = null; return reply({ doc: null, updatedAt: null }); }
    const body = JSON.parse(opts.body);
    const t = Date.parse(body.doc.meta.updatedAt);
    srv.puts += 1;
    if (srv.doc && !(t > srv.updatedAt)) return reply({ doc: srv.doc, updatedAt: srv.updatedAt, saved: false });
    srv.doc = body.doc; srv.updatedAt = t;
    return reply({ doc: body.doc, updatedAt: t, saved: true });
  };
  return srv;
}

test('a new device signs in and gets the diary from the account', async () => {
  const remoteDoc = ready(9);
  remoteDoc.goal.why = 'account copy';
  const srv = fakeServer({ doc: remoteDoc, updatedAt: Date.parse(T(9)) });
  const store = createStore(defaultState(new Date(T(8))));
  const storage = memStorage();
  const told = [];
  const acc = createAccount({ store, storage, fetchImpl: srv.fetch, available: true, notify: (w) => told.push(w) });
  await acc.start();
  assert.equal(acc.status.signedIn, true);
  assert.equal(store.state.goal.why, 'account copy');
  assert.ok(store.state.meta.onboardedAt);
  assert.deepEqual(told, ['pulled']);
  assert.equal(JSON.parse(storage.getItem(LS_SYNC)).email, 'a@x');
  assert.equal(srv.puts, 0);
});

test('signed out, nothing is sent and nothing changes', async () => {
  const srv = fakeServer({ signedIn: false });
  const store = createStore(ready());
  const acc = createAccount({ store, storage: memStorage(), fetchImpl: srv.fetch, available: true });
  await acc.start();
  assert.equal(acc.status.signedIn, false);
  assert.equal(srv.puts, 0);
  const off = createAccount({ store, storage: memStorage(), fetchImpl: () => { throw new Error('no network expected'); }, available: false });
  await off.start();
  assert.equal(off.status.available, false);
});

test('a device with a diary and an empty account uploads it; later changes upload too', async () => {
  const srv = fakeServer();
  let clock = Date.parse(T(10));
  const store = createStore(ready(), { now: () => new Date(clock) });
  const acc = createAccount({ store, storage: memStorage(), fetchImpl: srv.fetch, available: true });
  await acc.start();
  assert.equal(srv.puts, 1);
  assert.ok(srv.doc);
  clock += 60000;
  store.update((s) => { s.goal.why = 'changed here'; });
  await acc.syncNow();
  assert.equal(srv.puts, 2);
  assert.equal(srv.doc.goal.why, 'changed here');
});

test('both copies have a diary: the person picks, and nothing happens if they decide later', async () => {
  const srv = fakeServer({ doc: ready(9), updatedAt: Date.parse(T(9)) });
  const store = createStore(ready(10));
  store.state.goal.why = 'local';
  const later = createAccount({ store, storage: memStorage(), fetchImpl: srv.fetch, available: true, askWhich: async () => null });
  await later.start();
  assert.equal(store.state.goal.why, 'local');
  assert.equal(srv.puts, 0);
  const keepLocal = createAccount({ store, storage: memStorage(), fetchImpl: srv.fetch, available: true, askWhich: async () => 'local' });
  await keepLocal.start();
  assert.equal(srv.doc.goal.why, 'local');
});

test('sign out calls the shared logout and forgets the account on this device, keeping the diary', async () => {
  const srv = fakeServer();
  const store = createStore(ready());
  const storage = memStorage();
  const acc = createAccount({ store, storage, fetchImpl: srv.fetch, available: true });
  await acc.start();
  await acc.signOut();
  assert.equal(srv.logout, 1);
  assert.equal(acc.status.signedIn, false);
  assert.equal(storage.getItem(LS_SYNC), null);
  assert.equal(store.state.days['2026-12-12'].entries.length, 1);
});

test('removing the account copy stops this device from uploading it again', async () => {
  const srv = fakeServer();
  const store = createStore(ready());
  const acc = createAccount({ store, storage: memStorage(), fetchImpl: srv.fetch, available: true });
  await acc.start();
  await acc.removeFromAccount();
  assert.equal(srv.doc, null);
  await acc.syncNow();
  assert.equal(srv.doc, null);
  assert.equal(acc.status.off, true);
});

test('email account: create posts to the shared register endpoint with web on, then syncs this device up', async () => {
  let signedIn = false;
  let doc = null;
  const sent = [];
  const fetchImpl = async (url, opts = {}) => {
    sent.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null, credentials: opts.credentials });
    const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
    if (url === '/api/auth/register') { signedIn = true; return reply(201, { message: 'Account created' }); }
    if (url === '/api/portiondaily/me') return reply(200, signedIn ? { signedIn: true, user: { email: 'pat@example.com', name: 'Pat' } } : { signedIn: false });
    if (url === '/api/portiondaily/state' && (opts.method || 'GET') === 'GET') return reply(200, { doc, updatedAt: doc ? 1 : 0 });
    if (url === '/api/portiondaily/state') { doc = JSON.parse(opts.body).doc; return reply(200, { saved: true, updatedAt: 2 }); }
    return reply(404, { error: 'no' });
  };
  const store = createStore(ready());
  const acc = createAccount({ store, storage: memStorage(), fetchImpl, available: true });
  await acc.start();
  assert.equal(acc.status.signedIn, false);
  const st = await acc.emailAuth('create', { name: 'Pat', email: 'pat@example.com', password: 'long enough' });
  assert.equal(st.signedIn, true);
  const reg = sent.find((s) => s.url === '/api/auth/register');
  assert.deepEqual(reg.body, { name: 'Pat', email: 'pat@example.com', password: 'long enough', web: true });
  assert.equal(reg.credentials, 'same-origin');
  assert.ok(doc, 'the finished diary was pushed to the new account');
});

test('email account: a refusal surfaces the server message and leaves the device signed out', async () => {
  const fetchImpl = async (url) => {
    if (url === '/api/auth/login') return { ok: false, status: 401, json: async () => ({ error: 'Invalid email or password' }) };
    return { ok: true, status: 200, json: async () => ({ signedIn: false }) };
  };
  const acc = createAccount({ store: createStore(ready()), storage: memStorage(), fetchImpl, available: true });
  await acc.start();
  await assert.rejects(acc.emailAuth('signin', { email: 'pat@example.com', password: 'wrong one' }), /Invalid email or password/);
  assert.equal(acc.status.signedIn, false);
});
