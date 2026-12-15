// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily: the linked-account card and the Google sign-in return message.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readAuthReturn, authReturnMessage } from '../../public/portion-daily/js/core/account.js';

const src = (p) => readFileSync(new URL(`../../public/portion-daily/js/${p}`, import.meta.url), 'utf8');

test('reads the sign-in return the server adds to the address', () => {
  assert.deepEqual(readAuthReturn('?signed_in=1'), { kind: 'signed-in' });
  assert.equal(readAuthReturn('?error=cancelled').kind, 'failed');
  assert.match(readAuthReturn('?error=cancelled').message, /canceled/);
  assert.match(readAuthReturn('?error=something_new').message, /did not go through/);
  assert.deepEqual(readAuthReturn(''), { kind: null });
  assert.deepEqual(readAuthReturn('?x=1'), { kind: null });
});

test('says which account was linked, or why it was not', () => {
  const ok = authReturnMessage({ kind: 'signed-in' }, { signedIn: true, user: { email: 'a@example.com', method: 'google' } });
  assert.match(ok, /Signed in with Google as a@example\.com/);
  const kept = authReturnMessage({ kind: 'signed-in' }, { signedIn: false, user: null, error: null });
  assert.match(kept, /did not keep it/);
  assert.match(authReturnMessage({ kind: 'signed-in' }, { signedIn: false, error: 'offline' }), /offline/);
  assert.match(authReturnMessage({ kind: 'failed', message: 'nope' }, {}), /nope/);
  assert.equal(authReturnMessage({ kind: null }, {}), null);
});

test('the account card is on More, on Profile and on Backup and data', async () => {
  const { methodLine, initialOf } = await import('../../public/portion-daily/js/ui/account-summary.js');
  assert.equal(methodLine({ method: 'google' }), 'Signed in with Google');
  assert.equal(methodLine({ method: 'email' }), 'Signed in with email and password');
  assert.equal(methodLine({}), 'Signed in');
  assert.equal(initialOf({ name: 'daniel' }), 'D');
  assert.equal(initialOf({ email: 'x@y.z' }), 'X');
  assert.match(src('ui/screens/more.js'), /accountSummary\(ctx\), groups\.map/);
  assert.match(src('ui/screens/more.js'), /accountSummary\(ctx, \{ manage: false \}\)/);
  assert.match(src('ui/screens/more-plan.js'), /accountSummary\(ctx\),\n\s+card\(\{ title: 'Units' \}/);
  assert.match(src('main.js'), /readAuthReturn\(location\.search\)/);
  assert.match(src('main.js'), /p\.startsWith\('\/more'\)/);
});
