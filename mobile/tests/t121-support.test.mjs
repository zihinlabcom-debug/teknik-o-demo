import {profileWrite,defaultFirst} from '../apps/customer/src/profile-policy.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { supportSections, isSupportSection, initialNotificationPreferences, supportPreview } from '../apps/customer/src/support-presentation.ts';
import { isFlowScreen } from '../apps/customer/src/model.ts';

test('All six profile destinations exist in the guarded native flow registry', () => {
  assert.equal(supportSections.length, 6);
  assert.equal(new Set(supportSections.map(item => item.screen)).size, 6);
  for (const item of supportSections) {
    assert.equal(isSupportSection(item.screen), true);
    assert.equal(isFlowScreen(item.screen), true);
  }
  for (const screen of ['recover', 'request', 'unknown', '__proto__']) assert.equal(isSupportSection(screen), false);
});
test('Unsaved notification drafts never share state or imply loaded preferences', () => {
  const first = initialNotificationPreferences(), second = initialNotificationPreferences();
  assert.ok(Object.values(first).every(value => value === false));
  first.requests = true;
  assert.equal(second.requests, false);
});
test('Profile interception retains the existing authentication boundary', () => {
  const source = readFileSync(new URL('../apps/customer/src/flow-screens.tsx', import.meta.url), 'utf8');
  assert.ok(source.indexOf("!data.preview && !publicScreens.has(screen)") < source.indexOf('if (isSupportSection(screen))'));
  assert.ok(source.includes("SupportDetailScreen key={(data.accountId??'preview')+':'+screen}"));
  const view = readFileSync(new URL('../apps/customer/src/support-screen.tsx', import.meta.url), 'utf8');
  assert.match(view, /await data.logout\(\)/);
  assert.match(view, /if \(data.preview\) return/);
  assert.match(view, /go\('recover'\)/);
  assert.doesNotMatch(view, /fetch\(|AsyncStorage|SecureStore|https?:\/\//);
});

test('Display examples require both development and the guarded offline preview', () => {
  for (const [development, preview] of [[false, false], [false, true], [true, false]]) {
    assert.equal(supportPreview(development, preview), null);
  }
  const fixture = supportPreview(true, true);
  assert.equal(fixture.name, 'Örnek Müşteri');
  assert.equal(fixture.addresses.length, 3);
  assert.equal(fixture.cards.length, 2);
  assert.ok(fixture.cards.every(card => ['DEMO', 'ÖRNEK'].includes(card.brand) && card.expiry === 'AA/YY'));
  assert.ok(fixture.personal[2].endsWith('.invalid'));
  fixture.cards[0].lastFour = 'changed';
  assert.equal(supportPreview(true, true).cards[0].lastFour, '0000');
});

test('Profile-only presentation keeps shared brand, security and existing support routes intact', () => {
  const view = readFileSync(new URL('../apps/customer/src/support-screen.tsx', import.meta.url), 'utf8');
  assert.match(view, /supportPreview\(__DEV__, data.preview\)/);
  assert.doesNotMatch(view, /PreviewRibbon|process\.env|tintColor|colorFilter/);
  for (const screen of ['complaints', 'warranty', 'contact']) assert.ok(view.includes(`screen: '${screen}'`));
  assert.match(view, /homeBrandSymbol, homeBrandWordmark/);
  assert.match(view, /StatusBar\.popStackEntry/);
  assert.match(view, /import Constants from 'expo-constants'/);
  assert.match(view, /Constants\.expoConfig\?\.version \?\? '0\.0\.1'/);
  assert.doesNotMatch(view, /from ['"]\.\.\/app\.config['"]/);
});

test('The actual screen omits all sample identity/address/cards outside development preview', () => {
  const require = createRequire(new URL('../package.json', import.meta.url));
  const React = require('react'), { renderToStaticMarkup } = require('react-dom/server');
  const ts = require('typescript');
  const source = readFileSync(new URL('../apps/customer/src/support-screen.tsx', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const Block = ({ children }) => React.createElement('div', null, children);
  const native = { View: Block, Text: Block, Pressable: Block, ScrollView: Block,
    Modal: ({ visible, children }) => visible ? React.createElement(Block, null, children) : null,
    Switch: () => null, Platform: { OS: 'web', select: value => value.web },
    StyleSheet: { create: value => value, absoluteFill: {} }, useWindowDimensions: () => ({ width: 428 }) };
  for (const [development, preview] of [[false, false], [false, true], [true, false], [true, true]]) {
    const context = { preview, logout: async () => {} }, module = { exports: {} };
    const imports = {
      '../../../packages/ui/src/device-notification-controls':{DeviceNotificationControls:()=>null},
      '../../../packages/ui/src/legal-document':{LegalDocument:()=>null},'../../../packages/ui/src/use-notification-preferences':{useNotificationPreferences:()=>({ready:false,busy:false,values:initialNotificationPreferences(),error:'',message:'',change(){},save(){},reload(){}})},
      react: React, 'react-native': native, 'expo-image': { Image: () => null },
      'expo-linear-gradient': { LinearGradient: Block }, 'expo-router': { router: {}, useFocusEffect: () => {} },
      'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 47, bottom: 34 }) },
      'expo-constants': { default: { expoConfig: { version: '0.0.1' } }, __esModule: true }, './assets': {},
      './profile-policy':{profileWrite,defaultFirst}, './context': { useCustomer: () => context }, './design': { c: {}, Icon: () => null, Button: ({ label }) => React.createElement('button', null, label) },
      './compact-hero': { CompactHero: ({title}) => React.createElement('header',null,title) }, './support-hero': { SupportHero: () => null }, './t124-hero': { T124HeroBackground: () => null, HeroIllustration: () => null }, './t124-hero-presentation': { supportHeroKind: () => undefined }, './support-icons': { SupportIcon: () => null },
      './support-presentation': { supportSections, notificationOptions: [], initialNotificationPreferences, supportPreview },
    };
    new Function('require', 'module', 'exports', '__DEV__', compiled)(name => {
      assert.ok(name in imports, `Unexpected screen dependency: ${name}`); return imports[name];
    }, module, module.exports, development);
    const screens = module.exports;
    const profile = renderToStaticMarkup(React.createElement(screens.SupportProfileScreen));
    const personal = renderToStaticMarkup(React.createElement(screens.SupportDetailScreen, { screen: 'personal' }));
    const addresses = renderToStaticMarkup(React.createElement(screens.SupportDetailScreen, { screen: 'addresses' }));
    const cards = renderToStaticMarkup(React.createElement(screens.SupportDetailScreen, { screen: 'payment-methods' }));
    const examplesExpected = development && preview;
    assert.equal(profile.includes('Örnek Müşteri'), examplesExpected);
    assert.equal(personal.includes('ornek@example.invalid'), examplesExpected);
    assert.equal(addresses.includes('Örnek Mahalle'), examplesExpected);
    assert.equal(cards.includes('DEMO'), false);
    assert.ok(cards.includes('Henüz kullanıma açık değil'));
    assert.ok(!cards.includes('PCI'));
  }
});
