import test from 'node:test';
import assert from 'node:assert/strict';
import { onboardingLayout } from '../apps/customer/src/onboarding-layout.ts';

test('Approved symbol and wordmark growth retain their ratios at every supported width', () => {
  for (const width of [320, 390, 428, 430]) for (const step of [1, 2]) {
    const value = onboardingLayout(width, 926, 47, 34, 1, step);
    assert.ok(Math.abs(value.symbol / (46 * value.scale) - 1.7) < 1e-12);
    assert.ok(Math.abs(value.wordmarkWidth / (166 * value.scale) - 1.2) < 1e-12);
    assert.ok(Math.abs(value.wordmarkWidth / value.wordmarkHeight - 3) < 1e-12);
  }
});
test('Illustrations give space back to safe areas and larger text before controls can be clipped', () => {
  for (const step of [1, 2]) {
    const normal = onboardingLayout(428, 926, 47, 34, 1, step);
    const short = onboardingLayout(428, 700, 47, 34, 1, step);
    const text = onboardingLayout(428, 926, 47, 34, 2, step);
    assert.ok(short.illustrationHeight < normal.illustrationHeight);
    assert.ok(text.illustrationHeight < normal.illustrationHeight);
    assert.ok(text.illustrationHeight >= 100 * text.scale);
    assert.equal(normal.available, 845);
  }
});
