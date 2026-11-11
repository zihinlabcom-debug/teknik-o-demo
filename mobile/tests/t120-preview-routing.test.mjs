import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { onboardingEntry, loginEntry } from '../apps/customer/src/onboarding-state.ts';
import { previewAllowed } from '../apps/customer/src/model.ts';

test('Trusted development preview opens home with either onboarding preference and no session', () => {
  const preview = previewAllowed(true, 'true');
  for (const completed of [false, true]) assert.equal(onboardingEntry(false, completed, preview), 'home');
  assert.equal(loginEntry(false, preview, undefined), 'home');
});
test('Explicit auth inspection only holds the public login screen in trusted preview', () => {
  assert.equal(loginEntry(false, true, '1'), null);
  for (const value of ['0', '', 'true', ['1']]) assert.equal(loginEntry(false, true, value), 'home');
  for (const value of [undefined, '1', ['1']]) {
    assert.equal(loginEntry(false, false, value), null);
    assert.equal(loginEntry(true, false, value), 'home');
  }
});
test('Without preview the entire original onboarding/session decision table is unchanged', () => {
  for (const ready of [false, true]) for (const completed of [false, true]) {
    assert.equal(onboardingEntry(ready, completed, false), ready ? 'home' : completed ? 'login' : 'onboarding');
  }
});
test('Release builds and absent or nonliteral flags cannot enable preview routing', () => {
  for (const flag of [undefined, 'true', 'false', '1', 'TRUE']) {
    const preview = previewAllowed(false, flag);
    assert.equal(preview, false);
    assert.equal(onboardingEntry(false, true, preview), 'login');
    assert.equal(loginEntry(false, preview, '1'), null);
  }
  for (const flag of [undefined, 'false', '1', 'TRUE']) assert.equal(previewAllowed(true, flag), false);
});
test('Preview retains the existing offline provider and route guards; inspection adds no transport', () => {
  const source = path => readFileSync(new URL('../apps/customer/src/' + path, import.meta.url), 'utf8');
  const context = source('context.tsx');
  const previewBranch = context.slice(context.indexOf('if (preview)'), context.lastIndexOf('return <MobileSessionProvider'));
  assert.match(context, /previewAllowed\(__DEV__, process\.env\.EXPO_PUBLIC_CUSTOMER_UI_PREVIEW\)/);
  assert.match(previewBranch, /state: 'anonymous', enabled: false/);
  assert.match(previewBranch, /preview_no_auth/);
  assert.doesNotMatch(previewBranch, /session\.read|fetch\(|MobileSessionProvider/);
  const tabs = readFileSync(new URL('../apps/customer/app/(tabs)/_layout.tsx', import.meta.url), 'utf8');
  assert.match(tabs, /!data\.preview && data\.state !== 'ready'/);
  assert.match(source('flow-screens.tsx'), /!data\.preview && !publicScreens\.has\(screen\) && data\.state !== 'ready'/);
  const decisions = source('onboarding-state.ts');
  assert.doesNotMatch(decisions.slice(decisions.indexOf('// preview must')), /fetch\(|\.write\(|signIn|payment|request\(/);
  assert.match(source('customer-auth-screens.tsx'), /if \(data\.preview \|\| !data\.enabled\)/);
});
