import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { studioScreens, studioGroups, studioByKey, visualStates, servicePreviewChain } from '../src/studio-catalog.ts';
import { palette, brandCopper } from '../src/theme.ts';

test('Every requested design scenario has a unique address and all navigation edges resolve', () => {
  assert.equal(studioScreens.length, 181);
  assert.equal(studioByKey.size, 181);
  assert.equal(studioGroups.length, 13);
  for (const screen of studioScreens) {
    assert.ok(screen.title && screen.summary && screen.icon);
    assert.ok(studioGroups.some(group => group.key === screen.group));
    if (screen.next) assert.ok(studioByKey.has(screen.next), screen.key + ' next');
    for (const related of screen.related) assert.ok(studioByKey.has(related));
    if (screen.contract === 'verified-source') assert.ok(screen.source && screen.backendStatus);
    else assert.equal(screen.backendStatus, null, screen.key);
  }
});
test('Offer-to-completion graph stays connected; service approval and extra-cost approval are distinct', () => {
  for (let i = 0; i < servicePreviewChain.length - 1; i++) assert.equal(studioByKey.get(servicePreviewChain[i]).next, servicePreviewChain[i + 1]);
  assert.equal(studioByKey.get('extra--musteri-onayi-bekleniyor').next, 'extra--ek-maliyet-onaylandi');
  assert.equal(studioByKey.get('service--musteri-onayi-bekleniyor').next, 'service--is-tamamlandi');
  assert.equal(studioByKey.get('jobs--teklif-ret-ekrani').next, 'jobs--yeni-is-teklifleri-listesi');
  assert.equal(studioByKey.get('appointments--randevu-onayi').next, 'appointments--yaklasan-randevular');
  assert.ok(studioByKey.get('service--hizmet-sirasinda-is-detayi').related.some(key => key.startsWith('cancellation--')));
  assert.ok(studioByKey.get('service--hizmet-sirasinda-is-detayi').related.some(key => key.startsWith('extra--')));
});
test('Finance/refund views expose no mutation form or approval decision; 17 common visual states exist', () => {
  for (const screen of studioScreens.filter(screen => ['refund', 'earnings'].includes(screen.group))) assert.ok(!['form', 'decision'].includes(screen.kind), screen.key);
  assert.equal(studioByKey.get('profile--belge-onayi-reddi').kind, 'status');
  assert.ok(studioScreens.filter(screen => screen.group === 'notifications').every(screen => screen.kind !== 'decision'));
  assert.equal(visualStates.length, 17);
  for (const title of ['Yükleniyor', 'İnternet bağlantısı yok', 'İşlem başarılı', 'Yetkiniz yok', 'Oturum sona erdi', 'Bilgi güncel değil']) assert.ok(visualStates.some(state => state.title === title));
});
test('Studio has no data transport/persistence and production layout cannot display the design catalog', () => {
  const source = readFileSync(new URL('../src/studio.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\b(fetch|createClient|signInWithPassword|signUp|setItem|rpc)\s*\(/);
  assert.doesNotMatch(source, /from ['"](?:@hizmetpey\/(?:auth|api-client)|.*server.*)['"]/);
  const require = createRequire(new URL('../package.json', import.meta.url));
  const React = require('react'), ts = require('typescript');
  const js = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const mod = { exports: {} };
  const mocks = {
    react: { ...React, useState: value => [value, () => {}] },
    'react-native': { StyleSheet: { create: x => x } },
    'expo-router': { Redirect: 'redirect' },
    'react-native-safe-area-context': {},
    './design': { colors: palette },
    './studio-catalog': { studioScreens, studioGroups, studioByKey, visualStates, servicePreviewChain },
  };
  new Function('require', 'module', 'exports', '__DEV__', js)(key => {
    if (key.endsWith('.png')) return 'fixture-image';
    assert.ok(Object.hasOwn(mocks, key), key); return mocks[key];
  }, mod, mod.exports, false);
  const node = mod.exports.StudioLayout();
  assert.equal(node.type, 'redirect'); assert.equal(node.props.href, '/login');
});
test('Hero uses the sampled brand copper family; brand asset files remain canonical references', () => {
  const design = readFileSync(new URL('../src/design.tsx', import.meta.url), 'utf8');
  const assets = readFileSync(new URL('../src/brand-assets.ts', import.meta.url), 'utf8');
  assert.equal(palette.copper, brandCopper.base);
  assert.equal(palette.lightCopper, brandCopper.light);
  assert.ok(design.includes('stopColor={colors.copper}'));
  assert.doesNotMatch(design, /#BC6B3F|#593F3D|#FDB05F/);
  assert.ok(assets.includes('../../customer/assets/home-brand-t116/symbol.png'));
  assert.ok(assets.includes('../../customer/assets/home-brand-final/wordmark.png'));
});
