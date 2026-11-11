import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homeTiles, homeDestination, homeGridMetrics } from '../apps/customer/src/home-presentation.ts';
const source = file => readFileSync(new URL('../apps/customer/' + file, import.meta.url), 'utf8');

test('Home retains the approved eight positions and two by four grid', () => {
  assert.deepEqual(homeTiles.map(tile => tile.key), ['boiler', 'painting', 'cleaning', 'sofa', 'carpet', 'moving', 'towing', 'tire']);
  assert.deepEqual(homeTiles.map(tile => tile.label.replace('\n', ' ')), ['Kombi', 'Boya-Badana', 'Temizlik', 'Koltuk Yıkama', 'Halı Yıkama', 'Nakliye', 'Oto Kurtarıcı', 'Oto Lastik']);
  for (const width of [320, 390, 430]) {
    const grid = homeGridMetrics(width);
    assert.equal(grid.columns, 4); assert.equal(grid.tileWidth * 4 + 24 + 32, width);
    assert.ok(grid.tileWidth >= 44); assert.ok(grid.tileHeight > 90);
  }
});
test('Larger type receives vertical space instead of clipping fixed-height labels', () => {
  for (const width of [320, 390, 430]) assert.ok(homeGridMetrics(width, 1.5).tileHeight > homeGridMetrics(width, 1).tileHeight);
  for (const width of [NaN, Infinity, -1, 0]) assert.throws(() => homeGridMetrics(width), /invalid_home_dimensions/);
});
test('Unsupported services never become active even if a malicious payload names them', () => {
  const categories = ['moving', 'towing', 'tire'].map(id => ({ id, name: id, available: true }));
  for (const key of ['moving', 'towing', 'tire']) assert.equal(homeDestination(homeTiles.find(tile => tile.key === key), categories), 'soon');
});
test('Active service navigation still requires existing server availability', () => {
  for (const tile of homeTiles.filter(tile => tile.category && tile.category !== 'moving')) {
    assert.equal(homeDestination(tile, []), 'soon');
    assert.equal(homeDestination(tile, [{ id: tile.category, name: 'Service', available: false }]), 'soon');
    assert.equal(homeDestination(tile, [{ id: tile.category, name: 'Service', available: true }]), 'service');
  }
});
function webpDimensions(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF'); assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  const chunk = bytes.toString('ascii', 12, 16);
  if (chunk === 'VP8X') return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1, alpha: !!(bytes[20] & 16) };
  assert.equal(chunk, 'VP8 '); return { width: bytes.readUInt16LE(26) & 16383, height: bytes.readUInt16LE(28) & 16383, alpha: false };
}
test('R2 hero and all eight founder-supplied R2.2 photos retain their original bytes', () => {
  const hero = readFileSync(new URL('../apps/customer/assets/home-r2/hero.webp', import.meta.url));
  assert.ok(webpDimensions(hero).alpha);
  assert.equal(createHash('sha256').update(hero).digest('hex'), '1c726d113136c4501154c24eedd2a8daa09eaffdda09f446ab09503b1c6c9c97');
  const originals = [
    ['kombi', 'dc7b5eb93a4d010902d48f1dee9eb26fe2fc3e80e6c6f28b709e4c2dcc1b1d5c'],
    ['boya-badana', 'd7c5883d7b45fc854334244ac478790004d0aad97f1f1161018944dc73ea2483'],
    ['temizlik', '897cb5fb27c93048f8a1b0101b0f6c48e61a2bc47911465d49aff84c9ac5f626'],
    ['koltuk-yikama', '2679303e8a754bdc06a416e89d0d36f71e1aa0c73ce0b5116a35fab1885c892f'],
    ['hali-yikama', '60d90d516a35cb3decaca30d038e6697537c94533469f79f8ef8dcb64e129c3d'],
    ['nakliye', '1fa74dced97ddab773187e024c3236b3e348b44c5b835fb964b81ce4a1b715d3'],
    ['oto-kurtarici', '32600d591e77a6af28a3427b4493a82eca842c8033e9e93915b7f4462eb09fcc'],
    ['oto-lastik', '593d715aa07c0d5930aaa0d9dbac9a3f13cb54cb0b4877c6bff5eb53b86f3fd8'],
  ];
  let total = 0;
  for (const [name, expected] of originals) {
    const bytes = readFileSync(new URL(`../apps/customer/assets/home-r2-2/${name}.jpg`, import.meta.url));
    total += bytes.length;
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected);
  }
  assert.equal(total, 4026597);
  assert.doesNotMatch(source('src/assets.ts').split('export const photos')[0], /require\('\.\.\/assets\/home-reference\//);
});
test('Both approved logo files and the native icon remain unchanged', () => {
  for (const [name, expected] of [
    ['brand-original.png', '0fcb6062b5ddfbe00daffa539b0cebee63618baa1a6bd239601a61c22493819c'],
    ['brand-transparent.png', 'f1b3959449144f144d564886cda857df182935149ed6692bd3d95aec264c7230'],
    ['icon-r1.png', 'b0084861cc132d5ad2cb2d6ca4fc32f8e5b81cdae6b7061cc01cc20c8c6d3abf'],
  ]) assert.equal(createHash('sha256').update(readFileSync(new URL('../apps/customer/assets/' + name, import.meta.url))).digest('hex'), expected);
  const home = source('src/home-screen.tsx'); assert.match(home, /source=\{homeBrandSymbol\}/); assert.match(home, /source=\{homeBrandWordmark\}/); assert.doesNotMatch(home, /backgroundColor: '#000000'/);
  for (const [name, expected] of [
    ['symbol.png', '01248bc563c9bd1747387630fdd670fe249b08c342f8c22c48d5a8b27cf7107d'],
    ['wordmark.png', '38fd1bf738277dc35ddee962e78bc94e6f455de0b23d302ddf13ccd214a57985'],
  ]) assert.equal(createHash('sha256').update(readFileSync(new URL('../apps/customer/assets/home-brand-final/' + name, import.meta.url))).digest('hex'), expected);
});
test('Home has no Auth, mutation, pricing, upload or provider transport', () => {
  const home = source('src/home-screen.tsx');
  assert.doesNotMatch(home, /\bfetch\s*\(|\.rpc\s*\(|\.from\s*\(|signInWith|authorize\s*\(|capture\s*\(/);
  assert.doesNotMatch(home, /sb_secret_|service_role|iyzipay\.com|<WebView/);
  assert.match(home, /UI ÖNİZLEME · SENTETİK VERİ · İŞLEM YOK/);
  assert.match(home, /data\.preview \? 'Sentetik kayıt · gerçek işlem değil'/);
});
test('Search, request navigation and banner remain native and no image contains whole-screen UI', () => {
  const home = source('src/home-screen.tsx');
  assert.match(home, /<TextInput accessibilityLabel="Hizmet ara"/);
  assert.match(home, /router\.navigate\('\/taleplerim'\)/);
  assert.match(home, /go\('request', \{ id: recent\.id \}\)/);
  assert.match(home, /testID="home-trust-banner"/);
  assert.match(home, /Güvenilir ustalar/);
  assert.doesNotMatch(home, /home-first-r1|reference-home-ui|Mobil Uygulama Vitrini/);
});
