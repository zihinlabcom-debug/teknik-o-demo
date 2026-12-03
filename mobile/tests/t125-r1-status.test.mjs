import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { statusContent, isStatusRoute, statusDestination, statusRetryAvailable } from '../apps/customer/src/status-presentation.ts';
const require = createRequire(new URL('../package.json', import.meta.url)), React = require('react'), ts = require('typescript');
const { renderToStaticMarkup } = require('react-dom/server');
function renderStatus(screen, preview = true) {
  const buttons = [], images = [], navigation = [];
  const Box = ({ children }) => React.createElement('div', null, children);
  const mocks = {
    react: React,
    'react-native': { Platform: { OS: 'web' }, Pressable: props => { buttons.push(props); return React.createElement('button', { disabled: props.disabled }, props.children); }, ScrollView: Box, StatusBar: {}, StyleSheet: { create: x => x }, Text: Box, View: Box, useWindowDimensions: () => ({ width: 428 }) },
    'expo-image': { Image: props => { images.push(props); return React.createElement('img', { src: 'local.png', alt: '' }); } },
    'expo-linear-gradient': { LinearGradient: Box },
    'react-native-svg': { __esModule: true, default: Box, Path: Box },
    'expo-router': { router: { navigate: path => navigation.push(path), canGoBack: () => false, replace: path => navigation.push(path) }, useFocusEffect: () => {} },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 47, bottom: 34 }) },
    './design': { Icon: () => null, PreviewRibbon: () => 'SENTETİK VERİ' }, './context': { useCustomer: () => ({ preview }) },
    './t124-hero': { T124HeroBackground: () => null }, './t124-hero-presentation': { heroPalette: Object.fromEntries(['blue', 'deep', 'copper', 'copperLight'].map(k => [k, { value: '#12375D' }])) },
    './status-presentation': { statusContent, statusDestination, statusRetryAvailable },
    './use-request-status':{useRequestStatus:()=>({override:null,canRefresh:false,refresh(){}})},
  };
  const module = { exports: {} }, source = readFileSync(new URL('../apps/customer/src/status-screen.tsx', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', js)(key => {
    if (key.startsWith('../assets/status-t125-r1/')) return key;
    assert(Object.hasOwn(mocks, key), 'Unexpected dependency: ' + key); return mocks[key];
  }, module, module.exports);
  const html = renderToStaticMarkup(React.createElement(module.exports.StatusScreen, { screen }));
  return { buttons, images, navigation, html };
}
test('Eight real states render a body illustration and the correct safe navigation', () => {
  assert.equal(Object.keys(statusContent).length, 8);
  for (const screen of Object.keys(statusContent)) {
    assert(isStatusRoute(screen));
    const result = renderStatus(screen);
    assert.equal(result.images.length, 1);
    assert.equal(result.images[0].testID, 'status-body-illustration');
    assert(result.images[0].source.endsWith('/' + screen + '.png'));
    assert(result.html.includes(statusContent[screen].title));
    const destination = result.buttons.find(b => b.testID === 'status-destination');
    destination.onPress(); assert.deepEqual(result.navigation, [screen === 'expired' ? '/login' : '/kategori']);
  }
  for (const screen of ['request', 'profile', 'gallery', 'service', '__proto__']) assert(!isStatusRoute(screen));
});
test('Retry is explicitly unavailable: no callback can replay an operation', () => {
  for (const screen of ['offline', 'unavailable', 'failed']) {
    const { buttons, html } = renderStatus(screen), retry = buttons.find(b => b.testID === 'status-retry');
    assert.equal(retry.disabled, true); assert.equal(retry.onPress, undefined);
    assert(html.includes('Bekleyen işlemler yeniden gönderilmez.'));
  }
  for (const screen of ['expired', 'empty', 'no-provider', 'no-results', 'review']) assert(!renderStatus(screen).buttons.some(b => b.testID === 'status-retry'));
});
test('Preview ribbon is presentation-only and does not fabricate a session', () => {
  assert(renderStatus('empty', true).html.includes('SENTETİK VERİ'));
  assert(!renderStatus('empty', false).html.includes('SENTETİK VERİ'));
});
test('Actual flow router keeps the pre-existing anonymous guard before the eight new presentations', () => {
  let current;
  const Null = () => null, mocks = new Proxy({
    react: React, 'react-native': { StyleSheet: { create: x => x } },
    'expo-router': { useLocalSearchParams: () => ({ screen: current.screen }), Redirect: ({ href }) => React.createElement('span', null, 'redirect:' + href) },
    './context': { useCustomer: () => current.data }, './model': { isFlowScreen: isStatusRoute },
    './status-presentation': { isStatusRoute }, './status-screen': { StatusScreen: ({ screen }) => React.createElement('span', null, 'status:' + screen) },
  }, { get: (target, key) => target[key] ?? new Proxy({}, { get: () => Null }) });
  const module = { exports: {} }, source = readFileSync(new URL('../apps/customer/src/flow-screens.tsx', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', js)(key => mocks[key], module, module.exports);
  for (const screen of Object.keys(statusContent)) for (const preview of [false, true]) for (const state of ['anonymous', 'ready']) {
    current = { screen, data: { preview, state } };
    const html = renderToStaticMarkup(React.createElement(module.exports.FlowScreenRouter));
    assert(html.includes(!preview && state === 'anonymous' && screen !== 'expired' ? 'redirect:/login' : 'status:' + screen));
  }
});
