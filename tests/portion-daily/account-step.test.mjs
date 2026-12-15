// Copyright (c) 2026 Daniel Bates / Bates LLC. All rights reserved.
// Portion Daily — the BatesAI account step comes right after the setup questionnaire.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../public/portion-daily/js/${p}`, import.meta.url), 'utf8');

test('finishing setup goes to the account step when signed out on batesai.org', () => {
  const src = read('ui/screens/welcome.js');
  const finish = src.slice(src.indexOf('function finish(ctx)'), src.indexOf('function render(ctx)'));
  assert.match(finish, /accountAvailable\(\) && st && !st\.signedIn/);
  assert.match(finish, /navigate\('\/account\?from=setup'/);
});

test('the account step offers Google and a BatesAI email account, and can be skipped', () => {
  const src = read('ui/screens/account.js');
  assert.match(src, /Continue with Google/);
  assert.match(src, /Create my BatesAI account/);
  assert.match(src, /emailAuth\(f\.mode/);
  assert.match(src, /Not now, keep it on this device/);
  assert.match(src, /autocomplete: creating \? 'new-password' : 'current-password'/);
  assert.match(read('ui/screens/index.js'), /import \* as account from '\.\/account\.js'/);
});

test('a fresh device may open the account step before setup (to bring an existing diary)', () => {
  assert.match(read('main.js'), /!path\.startsWith\('\/welcome'\) && !path\.startsWith\('\/account'\)/);
  assert.match(read('ui/screens/welcome.js'), /I already have a BatesAI account/);
});
