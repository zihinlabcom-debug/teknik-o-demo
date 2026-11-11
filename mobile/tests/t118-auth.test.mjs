import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { authEmail, authPhone, passwordRules, loginError, newPasswordError, registrationError, authOutcome } from '../apps/customer/src/auth-policy.ts';

const goodPassword = () => 'A' + 'b'.repeat(8) + String(7);
test('Email validation accepts Google-account addresses beyond Gmail without leaking account existence', () => {
  assert.equal(authEmail(' Person@company.example '), 'person@company.example');
  assert.equal(authEmail('person@gmail.com'), 'person@gmail.com');
  for (const invalid of ['', 'a@', 'a b@example.invalid', 'a'.repeat(255) + '@x.example']) assert.equal(authEmail(invalid), null);
});
test('Native phone canonicalization matches the existing customer server contract', () => {
  for (const input of ['5551112233', '0555 111 22 33', '+90 555 111 22 33']) assert.equal(authPhone(input), '+905551112233');
  for (const invalid of ['1234', '+1 5551112233', '02121112233']) assert.equal(authPhone(invalid), null);
});
test('Password creation uses the actual existing server policy, while login does not reject legacy short passwords', () => {
  assert.ok(passwordRules(goodPassword()).every(rule => rule.ok));
  for (const invalid of ['Abc12345', 'a'.repeat(10), 'A'.repeat(10), '1'.repeat(10), goodPassword() + 'b'.repeat(119)]) assert.equal(passwordRules(invalid).every(rule => rule.ok), false);
  assert.equal(loginError('person@example.invalid', 'x'), '');
  assert.notEqual(loginError('invalid', goodPassword()), '');
  assert.notEqual(loginError('person@example.invalid', ''), '');
  assert.notEqual(newPasswordError(goodPassword(), goodPassword() + 'x'), '');
});
test('Registration validates all six fields locally without a transport', () => {
  const valid = { firstName: 'Deneme', lastName: 'Kişi', email: 'qa@example.invalid', phone: '5551112233', password: goodPassword(), confirmation: goodPassword() };
  assert.equal(registrationError(valid), '');
  for (const key of Object.keys(valid)) assert.notEqual(registrationError({ ...valid, [key]: '' }), '');
});
test('Direct success routes never manufacture verified provider outcomes', () => {
  for (const kind of ['email-sent', 'password-changed']) {
    assert.equal(authOutcome(kind).confirmed, false);
    assert.match(authOutcome(kind).title, /doğrulanmadı/);
  }
});
test('The new auth presentation reuses the existing session; no raw provider calls, tokens, or new storage', () => {
  const source = readFileSync(new URL('../apps/customer/src/customer-auth-screens.tsx', import.meta.url), 'utf8');
  assert.match(source, /await data\.login\(authEmail\(email\)!/);
  assert.match(source, /data\.state === 'ready'/);
  assert.match(source, /submitting\.current/);
  assert.doesNotMatch(source, /\bfetch\s*\(|signUp\s*\(|updateUser\s*\(|signInWithOAuth\s*\(|SecureStore|localStorage|console\./);
});
