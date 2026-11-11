import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { onboardingCompleted, completeOnboarding, onboardingEntry, onboardingKey } from '../apps/customer/src/onboarding-state.ts';

test('First use, completion and subsequent launch use a customer-only versioned preference', async () => {
  let value = null;
  const storage = { read: async () => value, write: async next => { value = next; } };
  assert.match(onboardingKey, /^hp-customer-onboarding-/);
  assert.equal(await onboardingCompleted(storage), false);
  assert.equal(onboardingEntry(false, false), 'onboarding');
  assert.equal(await completeOnboarding(storage), true);
  assert.equal(value, 'completed');
  assert.equal(await onboardingCompleted(storage), true);
  assert.equal(onboardingEntry(false, true), 'login');
  assert.equal(onboardingEntry(false, true, false), 'login');
  assert.equal(onboardingEntry(false, true, true), 'home');
  assert.equal(value, 'completed');
  value = 'unexpected'; assert.equal(await onboardingCompleted(storage), false);
});
test('Verified sessions retain priority over the local preference', () => {
  assert.equal(onboardingEntry(true, false), 'home');
  assert.equal(onboardingEntry(true, true), 'home');
});
test('Storage failures never report a successful completion', async () => {
  const failing = { read: async () => { throw Error('unavailable'); }, write: async () => { throw Error('full'); } };
  assert.equal(await onboardingCompleted(failing), false);
  assert.equal(await completeOnboarding(failing), false);
});
test('The three founder PNGs are used without altering their bytes', () => {
  for (const [name, hash] of [
    ['01_acilis_modern_ev.png', 'a119f6ae7a4b8c925f1008696d0b6ee737f24b0f4f22c1c089126b70dca8edad'],
    ['02_tanitim_hizmet_ekibi_logosuz.png', '08a582baa9e7384b38b800fd4b52ad0631a4b5aff763faeba42016ccd4618f7c'],
    ['03_tanitim_guvence_ve_odeme.png', 'ca3bf483d78409b9fcba700546bad1132e2b42555af8c2f4826dcffcf401afbc'],
  ]) {
    const bytes = readFileSync(new URL('../apps/customer/assets/onboarding-t116/' + name, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), hash);
  }
});
