import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { IOSConfig } from 'expo/config-plugins';
import { tabs, supportMenu, profileMenu, contactTopics, previewAllowed, capability, canCancel, parseRequests, parseCategories, previewRequests, isFlowScreen, catalog } from '../apps/customer/src/model.ts';
const source = name => readFileSync(new URL('../apps/customer/' + name, import.meta.url), 'utf8');
test('Four locked main tabs; no profile/notification tab', () => {
  assert.deepEqual(tabs.map(tab => tab.label), ['Ana Sayfa', 'Kategori', 'Taleplerim', 'Destek']);
  assert.equal(tabs.length, 4);
});
test('Support, profile and contact topic order are locked', () => {
  assert.deepEqual(supportMenu, ['Profilim', 'Şikâyetlerim', 'Garanti İşlemleri', 'İletişim']);
  assert.deepEqual(profileMenu, ['Kişisel Bilgilerim', 'Adreslerim', 'Ödeme Yöntemlerim', 'Bildirim Ayarları', 'Güvenlik', 'Uygulama Hakkında', 'Çıkış Yap']);
  assert.deepEqual(contactTopics, ['Öneri', 'Şikâyet', 'İK']);
});
test('Preview requires explicit development flag and cannot enable on a release', () => {
  for (const flag of [undefined, '', 'true', 'false', '1']) assert.equal(previewAllowed(false, flag), false);
  assert.equal(previewAllowed(true, 'true'), true); assert.equal(previewAllowed(true, '1'), false);
});
test('All unsupported capabilities fail closed', () => { assert.ok(Object.values(capability).every(value => value === false)); });
test('Cancellation cannot derive from job state or local clock', () => {
  const request = previewRequests()[0];
  assert.equal(canCancel(request), true);
  for (const state of ['searching', 'assigned', 'in_progress', 'unknown']) {
    assert.equal(canCancel({ ...request, state, cancellation: { allowed: true, verified: false } }), false);
    assert.equal(canCancel({ ...request, state, cancellation: { allowed: false, verified: true } }), false);
  }
  for (const state of ['completed', 'cancelled']) assert.equal(canCancel({ ...request, state }), false);
});
test('T113 list status is never promoted to an authoritative terminal/cancellation state', () => {
  for (const status of ['created', 'completed', 'in_progress', 'cancelled', 'forged']) {
    const rows = parseRequests([{ id: '10000000-0000-4000-8000-000000000001', status, label: 'Server label', cancellation: { allowed: true, verified: true }, secret: 'discard' }]);
    assert.equal(rows[0].state, 'unknown'); assert.equal(canCancel(rows[0]), false); assert.equal(rows[0].secret, undefined);
    assert.equal(rows[0].date, null); assert.equal(rows[0].location, null);
  }
});
test('Malformed and oversized read payloads are rejected', () => {
  assert.throws(() => parseRequests({}), /invalid_requests/); assert.throws(() => parseRequests([{ id: 'bad' }]), /invalid_request/);
  assert.throws(() => parseRequests(Array(51).fill({})), /invalid_requests/);
  assert.throws(() => parseCategories({}), /invalid_categories/); assert.throws(() => parseCategories([{ id: 'painting' }]), /invalid_category/);
});
test('Only server-returned known categories enable; moving remains inactive', () => {
  const rows = parseCategories([{ id: 'painting', name: 'Boya' }, { id: 'moving', name: 'Nakliye' }, { id: 'unknown', name: 'Ignore' }]);
  assert.deepEqual(rows.filter(row => row.available).map(row => row.id), ['painting']);
  assert.equal(rows.length, catalog.length); assert.ok(parseCategories([]).every(row => !row.available));
});
test('Preview identifiers cannot pass as real API request identifiers', () => {
  const a = previewRequests(), b = previewRequests(); a[0].title = 'changed'; assert.notEqual(a[0].title, b[0].title);
  for (const row of b) assert.throws(() => parseRequests([row]), /invalid_request/);
});
test('Dynamic route allowlist rejects unknown screen names', () => { assert.equal(isFlowScreen('profile'), true); for (const bad of ['admin', '../admin', 'finance', '']) assert.equal(isFlowScreen(bad), false); });
test('The approved source logo is byte-identical and native config keeps branding assets separated', () => {
  const bytes = readFileSync(new URL('../apps/customer/assets/brand-original.png', import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '0fcb6062b5ddfbe00daffa539b0cebee63618baa1a6bd239601a61c22493819c');
  assert.ok(source('app.config.ts').includes("icon: './assets/app-icon.png'"));
  assert.ok(source('app.config.ts').includes("image: './assets/brand-transparent.png'"));
  assert.ok(source('src/assets.ts').includes("require('../assets/brand-original.png')"));
});
test('Native technical name is ASCII-stable while platform display names stay branded', async () => {
  const previousPlatform = process.env.EAS_BUILD_PLATFORM;
  try {
    delete process.env.EAS_BUILD_PLATFORM;
    const withoutPlatform = (await import(new URL('../apps/customer/app.config.ts?platform=unset', import.meta.url))).default.expo;
    process.env.EAS_BUILD_PLATFORM = 'ios';
    const withIosPlatform = (await import(new URL('../apps/customer/app.config.ts?platform=ios', import.meta.url))).default.expo;

    for (const config of [withoutPlatform, withIosPlatform]) {
      assert.equal(config.name, 'HizmetPey Musteri');
      assert.equal(IOSConfig.XcodeUtils.sanitizedName(config.name), 'HizmetPeyMusteri');
      assert.equal(config.ios.infoPlist.CFBundleDisplayName, 'HizmetPey — Müşteri');
      assert.equal(config.ios.bundleIdentifier, 'com.hizmetpey.musteri');
      assert.equal(config.android.package, 'com.hizmetpey.customer.development');
      assert.equal(config.extra.eas.projectId, '50bc1ccd-c593-4ec4-a5a8-0efb2c38460b');
    }
  } finally {
    if (previousPlatform === undefined) delete process.env.EAS_BUILD_PLATFORM;
    else process.env.EAS_BUILD_PLATFORM = previousPlatform;
  }
});
test('Offline preview has no Auth mount; late reads are abortable and principal-bound', () => {
  const context = source('src/context.tsx');
  assert.ok(context.indexOf('if (preview)') < context.indexOf('<MobileSessionProvider'));
  assert.match(context, /state: 'anonymous', enabled: false/);
  assert.match(context, /data.owner === owner && session.state === 'ready'/);
  assert.match(context, /controller.signal.aborted/);
});
test('Customer presentation has no mutation or provider transport', () => {
  for (const name of ['context', 'auth-screens', 'main-screens', 'flow-screens']) {
    const text = source(`src/${name}.tsx`);
    assert.doesNotMatch(text, /\bfetch\s*\(|\.from\s*\(|\.rpc\s*\(|signUp\s*\(|updateUser\s*\(/);
    assert.doesNotMatch(text, /service_role|sb_secret_|iyzipay\.com/);
  }
});
test('Real gallery is disabled; success screens require preview or verified result', () => {
  const text = source('src/flow-screens.tsx');
  assert.match(text, /screen === 'gallery'.*data.preview/);
  assert.match(text, /data.preview \? title : 'İşlem doğrulanmadı'/);
  assert.match(text, /label="İptali Onayla" disabled/);
  assert.match(text, /label="Talep Oluştur" disabled/);
});
test('An empty error string cannot become a text child of a native View', () => {
  for (const name of ['main-screens', 'auth-screens']) assert.doesNotMatch(source(`src/${name}.tsx`), /\{data\.error &&/);
});
