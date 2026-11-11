import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { authBrandLayout } from '../apps/customer/src/auth-brand-layout.ts';

test('T119 enlarges only the auth symbol by exactly 50% while preserving the old layout slot', () => {
  for (const width of [320, 390, 428, 430]) for (const compact of [false, true]) {
    const m = authBrandLayout(width, compact);
    assert.equal(m.slot, (compact ? 48 : 58) * m.scale);
    assert.ok(Math.abs(m.symbol / m.slot - 1.5) < 1e-12);
    assert.equal(m.wordmarkWidth, 180 * m.scale);
    assert.equal(m.wordmarkHeight, 60 * m.scale);
  }
});
test('The enlarged canvas starts at the safe area and retains horizontal centering', () => {
  for (const width of [320, 390, 428, 430]) for (const compact of [false, true]) {
    const m = authBrandLayout(width, compact);
    assert.ok(Math.abs(9 * m.scale + m.top) < 1e-12);
    assert.ok(Math.abs(m.left + m.symbol / 2 - m.slot / 2) < 1e-12);
  }
});
test('Official social brand files retain the approved source-derived PNG bytes', () => {
  for (const [file, hash, width] of [
    ['google-g.png', 'f1b19b86f5cec5e7694971bef606c4cef95420f5b9e21b5f2c76cd85513c75a0', 80],
    ['apple-logo-white.png', 'e9832e747ee3dfb0c56939480a82fe330bdaf5f061e7dd84a6a271bd13830dca', 132],
  ]) {
    const bytes = readFileSync(new URL('../apps/customer/assets/auth-t119/' + file, import.meta.url));
    assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16), width); assert.equal(bytes.readUInt32BE(20), width);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), hash);
  }
});
test('The security hero is one noninteractive SVG surface with no auth transport or result logic', () => {
  const source = readFileSync(new URL('../apps/customer/src/auth-hero.tsx', import.meta.url), 'utf8');
  assert.equal((source.match(/<Svg\b/g) ?? []).length, 1);
  assert.match(source, /pointerEvents="none" aria-hidden=\{true\}/);
  assert.doesNotMatch(source, /<TextInput|<Pressable|\bfetch\s*\(|signIn|authOutcome|useCustomer/);
});
