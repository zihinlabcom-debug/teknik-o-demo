import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const app = (role, file) => new URL(`../apps/${role}/${file}`, import.meta.url);
const source = role => readFileSync(app(role, 'app.config.ts'), 'utf8');

function png(role, file, expectedHash, width, height, colorType) {
  const bytes = readFileSync(app(role, `assets/${file}`));
  assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a');
  assert.equal(bytes.toString('ascii', 12, 16), 'IHDR');
  assert.equal(bytes.readUInt32BE(16), width);
  assert.equal(bytes.readUInt32BE(20), height);
  assert.equal(bytes[25], colorType);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), expectedHash);
}

test('customer uses the approved opaque app icon and transparent adaptive foreground', () => {
  png('customer', 'app-icon.png', 'dc5e0b13c3168c8a6d5949e31234e675c45527f602b3a2c52d6c3a9e3e69ae09', 1024, 1024, 2);
  png('customer', 'adaptive-icon-foreground.png', '6dde63c08c517b82efeff59118c75a47ae51d3b325ead78b95bf7c0608d89486', 432, 432, 6);
  png('customer', 'adaptive-icon-background.png', '9adc8caf127aa1f4daea65a066016d60ac361cbbb2ed8589bc6145eaa8ba09ec', 432, 432, 2);
  const config = source('customer');
  assert.match(config, /icon: '\.\/assets\/app-icon\.png'/);
  assert.match(config, /foregroundImage: '\.\/assets\/adaptive-icon-foreground\.png'/);
  assert.match(config, /backgroundImage: '\.\/assets\/adaptive-icon-background\.png'/);
  assert.match(config, /backgroundColor: '#FFFFFF'/);
  assert.match(config, /bundleIdentifier: 'com\.hizmetpey\.musteri', buildNumber: '2'/);
});
test('technician uses the distinct approved wrench-badge icon and matching adaptive layers', () => {
  png('technician', 'app-icon.png', 'c2c37ece0814c1e047c2353117dbb2cda5ae29da0a246382054865f25d8a5036', 1024, 1024, 2);
  png('technician', 'adaptive-icon-foreground.png', 'f370ca9f6266401b87a909374a5173ed108610e953b73248cc7ac9260152d6e8', 432, 432, 6);
  png('technician', 'adaptive-icon-background.png', '9adc8caf127aa1f4daea65a066016d60ac361cbbb2ed8589bc6145eaa8ba09ec', 432, 432, 2);
  const config = source('technician');
  assert.match(config, /icon: '\.\/assets\/app-icon\.png'/);
  assert.match(config, /foregroundImage: '\.\/assets\/adaptive-icon-foreground\.png'/);
  assert.match(config, /backgroundImage: '\.\/assets\/adaptive-icon-background\.png'/);
  assert.match(config, /backgroundColor: '#FFFFFF'/);
  assert.match(config, /bundleIdentifier: 'com\.hizmetpey\.usta', buildNumber: '2'/);
});

