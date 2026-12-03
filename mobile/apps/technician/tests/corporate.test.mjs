import {offerWindow} from '../src/offer-window.ts';
import {appointmentISO} from '../src/appointment-input.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { palette, visual } from '../src/theme.ts';
import * as readIntegration from '../src/read-integration.ts';
import * as authEntry from '../src/auth-entry.ts';
import * as userVisibleCopy from '../../../packages/ui/src/user-visible-copy.ts';

const require = createRequire(new URL('../package.json', import.meta.url));
const React = require('react'), ts = require('typescript');
function load(file, mocks, tail = '') {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', code + tail)(key => {
    assert.ok(Object.hasOwn(mocks, key), 'Unexpected dependency: ' + key);
    return mocks[key];
  }, mod, mod.exports);
  return mod.exports;
}
const icons = load('../src/icons.tsx', {
  react: React, 'react-native-svg': { __esModule: true, default: 'svg', Path: 'path' }, './theme': { palette, visual },
});
test('Every actual rendered symbol has the same optical grid/stroke and safe decorative DOM props', () => {
  for (const name of Object.keys(icons.iconPaths)) {
    const node = icons.Icon({ name, size: 24 });
    assert.equal(node.props.viewBox, '0 0 24 24');
    assert.equal(node.props.strokeWidth, 1.8);
    assert.equal(node.props.strokeLinecap, 'round');
    assert.equal(node.props.strokeLinejoin, 'round');
    assert.equal(node.props.fill, 'none');
    assert.equal(node.props['aria-hidden'], true);
    assert.equal(node.props.importantForAccessibility, undefined);
    assert.ok(node.props.children.props.d.length > 10);
  }
  assert.equal(new Set(['offer', 'work-check', 'wallet', 'star', 'faucet', 'bolt', 'water'].map(name => icons.iconPaths[name])).size, 7);
});
function screens(session, effects = []) {
  return load('../src/screens.tsx', {
    react: { ...React, useState: initial => [initial, () => {}], useEffect: effect => effects.push(effect) },
    'react-native': { View: 'view', Text: 'text', ScrollView: 'scroll', Pressable: 'button', Image: 'image', TextInput: 'input', ActivityIndicator: 'loading', StyleSheet: { create: x => x }, useWindowDimensions: () => ({ width: 428 }) },
    'expo-router': { router: {}, Redirect: 'redirect', useLocalSearchParams: () => ({ screen: 'profilim' }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '@hizmetpey/ui': { useSession: () => session },
    '../../../packages/ui/src/notification-read-control':{NotificationReadControl:()=>null},'../../../packages/ui/src/user-visible-copy':userVisibleCopy,'./professional-status':{ProfessionalStatus:()=>null},'./appointment-calendar':{AppointmentCalendar:()=>null},'./financial-screen':{OwnFinancialRecords:()=>null},'../../../packages/ui/src/use-owned-resource':{useOwnedResource:()=>({value:null,error:'',reload(){}})}, '@hizmetpey/contracts': { parseSummaries: x => x },
    './offer-window':{offerWindow},'./appointment-input':{appointmentISO}, './auth-entry':authEntry, './read-integration': readIntegration,
    './design': { colors: palette, s: {}, Icon: 'icon', HeroBackdrop: 'hero', Brand: 'brand', Avatar: 'avatar', Card: 'card', Action: 'action', TabBar: 'tabs', tabs: [], SectionTitle: 'title' },
    './theme': { visual },
    ...Object.fromEntries(['calendar', 'profile', 'security', 'support', 'earnings', 'notifications'].map(name => [`../assets/${name}.png`, name])),
  }, '\nexports.probe = {useJobs, Availability};');
}
test('Public design preview executes no job reader even with a ready account', () => {
  let reads = 0; const effects = [];
  const mod = screens({ role: 'technician', state: 'ready', account: { id: '10000000-0000-4000-8000-000000000001', role: 'technician', active: true }, read: () => { reads++; throw Error('must not read'); } }, effects);
  mod.TechnicianScreen({ page: 'home', preview: true });
  for (const effect of effects) effect();
  assert.equal(reads, 0);
});
test('Authenticated job reader retains GET resource selection and aborts both reads on cleanup', async () => {
  const effects = [], reads = [];
  const mod = screens({ role: 'technician', state: 'ready', account: { id: '10000000-0000-4000-8000-000000000001', role: 'technician', active: true }, read: async (name, signal) => { reads.push({ name, signal }); return []; } }, effects);
  mod.probe.useJobs(false);
  const cleanup = effects[0]();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(reads.map(x => x.name), ['offers', 'jobs']);
  assert.equal(reads[0].signal, reads[1].signal);
  cleanup();
  assert.ok(reads.every(x => x.signal.aborted));
});
test('Details remain protected and the real availability switch remains disabled', () => {
  const mod = screens({ state: 'anonymous', account: null });
  const node = mod.DetailScreen();
  assert.equal(node.type, 'redirect');
  assert.equal(node.props.href, '/login');
  const availability = mod.probe.Availability({ preview: false });
  const control = availability.props.children[1];
  assert.equal(control.props.disabled, true);
  assert.equal(control.props['aria-checked'], false);
});
