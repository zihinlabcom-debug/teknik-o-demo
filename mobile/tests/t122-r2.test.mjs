import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

test('Founder megaphone PNG retains the exact verified RGBA source bytes and square ratio', () => {
  const bytes=readFileSync(new URL('../apps/customer/assets/service-flow-t122/megaphone.png',import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),'c6dab41b1876b0f299c21fcd99ac13a111dfc78d395c2c7df0e190b59b15a671');
  assert.deepEqual([...bytes.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  assert.equal(bytes.readUInt32BE(16),1254);assert.equal(bytes.readUInt32BE(20),1254);assert.equal(bytes[25],6);
});
test('Existing soon route uses native contain PNG; subscription stays disabled and return route is unchanged', () => {
  const source=readFileSync(new URL('../apps/customer/src/service-flow-screen.tsx',import.meta.url),'utf8');
  const soon=source.slice(source.indexOf('function SoonScreen()'));
  assert.match(soon,/<NativeImage testID="soon-megaphone"/);
  assert.match(soon,/source=\{require\('\.\.\/assets\/service-flow-t122\/megaphone\.png'\)\}/);
  assert.match(soon,/resizeMode="contain"/);assert.doesNotMatch(soon,/<Icon name="bell"|#FFF0E1/);
  assert.match(soon,/label="Bildirim Al" icon="bell" disabled/);
  assert.match(soon,/router\.replace\('\/kategori'\)/);
});
