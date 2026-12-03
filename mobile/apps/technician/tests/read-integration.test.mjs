import {offerWindow} from '../src/offer-window.ts';
import {appointmentISO} from '../src/appointment-input.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import * as integration from '../src/read-integration.ts';
import * as authEntry from '../src/auth-entry.ts';
import { createApi, ApiError } from '../../../packages/api-client/src/index.ts';
import { parseAccount } from '../../../packages/contracts/src/index.ts';
import { palette, visual } from '../src/theme.ts';
import * as userVisibleCopy from '../../../packages/ui/src/user-visible-copy.ts';

// These are explicitly local adapter fixtures. No remote API/Auth/DB is called.
const A = '10000000-0000-4000-8000-000000000001', B = '20000000-0000-4000-8000-000000000002';
const offer = { id: A, status: 'broadcasting' }, job = { id: B, status: 'assigned' };
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const ready = (id = A) => ({ role: 'technician', state: 'ready', account: { id, role: 'technician', active: true }, logout: async () => {}, read: async () => [] });

test('Current GET shapes are projected without uncontracted labels, people, address or finance', () => {
  assert.deepEqual(integration.parseJobSummaries([{ ...offer, label: 'DO NOT DISPLAY', request: { address_id: B }, quote: { total_amount: 999 } }], 'offers'), [offer]);
  assert.deepEqual(integration.parseJobSummaries([job], 'jobs'), [job]);
  assert.deepEqual(integration.parseCategories([{ id: 'painting', name: '  Boya  ', secret: 'drop' }]), [{ id: 'painting', name: 'Boya' }]);
  assert.match(integration.summaryTitle(offer, 'offers'), /^İş teklifi/);
  assert.equal(integration.summaryStatus(job), 'İş atandı');
});
test('Missing, malformed, duplicate, oversized and cross-resource responses fail closed', () => {
  for (const value of [null, {}, { data: [] }, [{ id: A }], [{ id: 'not-id', status: 'assigned' }], [job, job], Array.from({ length: 51 }, () => job), [offer]]) assert.throws(() => integration.parseJobSummaries(value, 'jobs'), integration.ReadContractError);
  for (const value of [undefined, [{ id: A, name: 'UUID is not category code' }], [{ id: 'painting', name: '' }], [{ id: 'painting', name: 'x' }, { id: 'painting', name: 'y' }]]) assert.throws(() => integration.parseCategories(value), integration.ReadContractError);
  assert.throws(() => integration.parseJobSummaries([job], 'offers'));
});
test('Wrong role, inactive/missing account, loading and anonymous session cannot enable reads', () => {
  assert.equal(integration.verifiedTechnician(ready()), true);
  for (const session of [{ ...ready(), role: 'customer' }, { ...ready(), account: { id: A, role: 'customer', active: true } }, { ...ready(), account: { id: A, role: 'technician', active: false } }, { ...ready(), account: null }, { ...ready(), state: 'anonymous' }, { ...ready(), state: 'loading' }]) assert.equal(integration.verifiedTechnician(session), false);
  assert.throws(() => parseAccount({ id: A, role: 'customer', active: true }, 'technician'), /account_unavailable/);
});
test('Existing API client and actual lifecycle use only existing GET URLs/envelope/abort signal', async () => {
  const requests = [], frames = [];
  const api = createApi('http://localhost:9999', async () => 'local-adapter-token', async (url, init) => {
    requests.push({ url: String(url), ...init });
    return Response.json({ data: String(url).endsWith('/offers') ? [offer] : String(url).endsWith('/jobs') ? [job] : [{ id: 'painting', name: 'Boya' }] });
  });
  const stop = integration.startReads(api.read, ['offers', 'jobs', 'categories'], x => frames.push(x));
  await tick();
  assert.deepEqual(requests.map(x => x.url.split('/').at(-1)), ['offers', 'jobs', 'categories']);
  assert.ok(requests.every(x => x.method === 'GET' && x.redirect === 'error' && x.headers.Authorization === 'Bearer local-adapter-token'));
  const final = frames.at(-1); assert.deepEqual(final.offers.rows, [offer]); assert.deepEqual(final.jobs.rows, [job]); assert.equal(final.categories.rows[0].id, 'painting');
  stop(); assert.ok(requests.every(x => x.signal instanceof AbortSignal));
  // The shared client detaches a finished request from the parent signal.
  // Verify propagation while the actual transport is still in flight.
  const delayed = deferred(); let inFlightSignal;
  const pendingApi = createApi('http://localhost:9999', async () => 'local-adapter-token', async (_, init) => { inFlightSignal = init.signal; return delayed.promise; });
  const cancel = integration.startReads(pendingApi.read, ['offers'], () => {}); await tick(); cancel();
  assert.equal(inFlightSignal.aborted, true); delayed.resolve(Response.json({ data: [] })); await tick();
});
test('Account uses existing client/parser, and missing data envelope is not an empty list', async () => {
  const api = createApi('http://localhost:9999', async () => 'local-adapter-token', async url => Response.json(String(url).endsWith('/account') ? { data: { id: A, role: 'technician', active: true } } : {}));
  assert.deepEqual(parseAccount(await api.read('account'), 'technician'), { id: A, role: 'technician', active: true });
  await assert.rejects(api.read('jobs'), x => x.code === 'invalid_response');
});
test('Offers and jobs resolve independently; one503 never becomes a false empty success', async () => {
  let frame;
  const stop = integration.startReads(async key => { if (key === 'offers') throw new ApiError(503, 'mobile_disabled'); return [job]; }, ['offers', 'jobs'], x => { frame = x; });
  await tick(); assert.equal(frame.offers.state, 'error'); assert.equal(frame.offers.error.kind, 'unavailable'); assert.equal(frame.jobs.state, 'ready'); assert.deepEqual(frame.jobs.rows, [job]); stop();
});
test('Empty lists have ready state and all cancellation paths suppress late transport results', async () => {
  let frame, writes = 0, signal; const wait = deferred();
  const stop = integration.startReads(async (_, s) => { signal = s; return wait.promise; }, ['offers'], x => { frame = x; writes++; });
  await tick(); assert.equal(frame.offers.state, 'loading'); stop(); assert.equal(signal.aborted, true);
  const before = writes; wait.resolve([offer]); await tick(); assert.equal(writes, before);
  const done = integration.startReads(async () => [], ['jobs'], x => { frame = x; }); await tick(); assert.equal(frame.jobs.state, 'ready'); assert.deepEqual(frame.jobs.rows, []); done();
});
test('Cancel before request microtask starts causes no I/O; late rejection is also ignored', async () => {
  let calls = 0, updates = 0; const stop = integration.startReads(async () => { calls++; return []; }, ['jobs'], () => updates++); stop(); await tick(); assert.equal(calls, 0); assert.equal(updates, 1);
  const pending = deferred(); const cleanup = integration.startReads(() => pending.promise, ['offers'], () => updates++); await tick(); cleanup(); const before = updates; pending.reject(new ApiError(401, 'invalid_session')); await tick(); assert.equal(updates, before);
});
for (const code of [401, 403]) test(`${code} closes all sibling resources, clears earlier data and ignores delayed success`, async () => {
  const pending = deferred(); let frame, rejected = 0;
  const stop = integration.startReads(async key => key === 'jobs' ? [job] : pending.promise, ['offers', 'jobs'], x => { frame = x; }, () => rejected++);
  await tick(); assert.equal(frame.jobs.rows.length, 1); pending.reject(new ApiError(code, 'local-test')); await tick();
  assert.equal(frame.jobs.state, 'error'); assert.deepEqual(frame.jobs.rows, []); assert.equal(frame.jobs.error.kind, code === 401 ? 'session' : 'forbidden'); assert.equal(rejected, code === 401 ? 1 : 0); stop();
});
test('Offline, timeout, malformed and503 errors remain distinct and retry does not use fixture fallback', async () => {
  assert.equal(integration.readError(new TypeError('Network request failed')).kind, 'offline');
  assert.equal(integration.readError(Object.assign(new Error(), { name: 'AbortError' })).kind, 'timeout');
  assert.equal(integration.readError(new ApiError(503, 'session_verification_unavailable')).kind, 'unavailable');
  let frame; let stop = integration.startReads(async () => null, ['offers'], x => { frame = x; }); await tick(); assert.equal(frame.offers.error.kind, 'contract'); stop();
  stop = integration.startReads(async () => [offer], ['offers'], x => { frame = x; }); assert.equal(frame.offers.state, 'loading'); assert.deepEqual(frame.offers.rows, []); await tick(); assert.deepEqual(frame.offers.rows, [offer]); stop();
});
test('Summary detail is source-specific even when offers and jobs share an id', () => {
  const data = integration.emptyReads(); data.offers = { state: 'ready', rows: [offer], error: null }; data.jobs = { state: 'ready', rows: [{ id: A, status: 'in_progress' }], error: null };
  assert.equal(integration.visibleSummary(data, 'offers', A).status, 'broadcasting');
  assert.equal(integration.visibleSummary(data, 'jobs', A).status, 'in_progress');
  assert.equal(integration.visibleSummary(data, undefined, A), null); assert.equal(integration.visibleSummary(data, 'requests', A), null);
});

const require = createRequire(new URL('../package.json', import.meta.url)), React = require('react'), ts = require('typescript');
function loadScreens(react, useSession, params = {}, source = readFileSync(new URL('../src/screens.tsx', import.meta.url), 'utf8')) {
  const code = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText;
  const mod = { exports: {} };
  const native = Object.fromEntries(['View', 'Text', 'ScrollView', 'Pressable', 'Image', 'TextInput', 'ActivityIndicator', 'RefreshControl'].map(x => [x, x]));
  const mocks = {
    react, 'react-native': { ...native, StyleSheet: { create: x => x }, useWindowDimensions: () => ({ width: 428 }) },
    'expo-router': { Redirect: 'redirect', router: { push() {}, replace() {} }, useLocalSearchParams: () => params },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '@hizmetpey/ui': { useSession }, '../../../packages/ui/src/notification-read-control':{NotificationReadControl:()=>null},'../../../packages/ui/src/user-visible-copy':userVisibleCopy,'./professional-status':{ProfessionalStatus:()=>null},'./appointment-calendar':{AppointmentCalendar:()=>null},'./financial-screen':{OwnFinancialRecords:()=>null},'../../../packages/ui/src/use-owned-resource':{useOwnedResource:()=>({value:null,error:'',reload(){}})}, '@hizmetpey/contracts': { parseSummaries: x => x },
    './offer-window':{offerWindow},'./appointment-input':{appointmentISO}, './auth-entry':authEntry, './read-integration': integration, './theme': { visual },
    './design': { colors: palette, s: {}, tabs: [{ key: 'home' }, { key: 'islerim' }], ...Object.fromEntries(['Icon', 'HeroBackdrop', 'Brand', 'Avatar', 'Card', 'Action', 'TabBar', 'SectionTitle'].map(x => [x, x])) },
  };
  new Function('require', 'module', 'exports', '__DEV__', code + '\nexports.probe={useJobs,Home,SubContent,JobList,Availability,ReadFailure:typeof ReadFailure === "function" ? ReadFailure : undefined,styles:l};')(key => { if (key.endsWith('.png')) return key; assert.ok(key in mocks, key); return mocks[key]; }, mod, mod.exports, true);
  return mod.exports;
}
function harness() {
  let session = ready(), cursor = 0, states = [], effects = [], pending = [], unmounted = false, lateWrites = 0;
  const react = { ...React,
    useState(initial) { const i = cursor++; if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial; return [states[i], next => { if (unmounted) lateWrites++; states[i] = typeof next === 'function' ? next(states[i]) : next; }]; },
    useEffect(fn, deps) { const i = cursor++, old = effects[i]; if (!old || deps.some((x, n) => x !== old.deps[n])) pending.push(() => { old?.cleanup?.(); effects[i] = { deps, cleanup: fn() }; }); },
  };
  const mod = loadScreens(react, () => session);
  return { mod, setSession(value) { session = value; }, render(preview = false, resources = ['offers', 'jobs']) { cursor = 0; return mod.probe.useJobs(preview, resources); }, commit() { const run = pending; pending = []; run.forEach(fn => fn()); }, unmount() { effects.forEach(x => x?.cleanup?.()); unmounted = true; }, get lateWrites() { return lateWrites; } };
}
test('Actual screen hook hides A synchronously on B switch, ignores unabortable A, and clears logout', async () => {
  const h = harness(), waitA = deferred(), waitB = deferred();
  h.setSession({ ...ready(A), read: () => waitA.promise }); h.render(); h.commit(); await tick();
  h.setSession({ ...ready(B), read: () => waitB.promise }); let data = h.render(); assert.deepEqual(data.jobs, []); assert.equal(data.resources.jobs.state, 'loading'); h.commit();
  waitA.resolve([{ id: A, status: 'assigned' }]); await tick(); assert.deepEqual(h.render().jobs, []);
  waitB.resolve([]); await tick(); assert.equal(h.render().resources.jobs.state, 'ready');
  h.setSession({ ...ready(), state: 'anonymous', account: null }); data = h.render(); assert.deepEqual(data.jobs, []); h.commit();
  h.setSession(ready(B)); assert.deepEqual(h.render().jobs, []); h.commit(); await tick(); h.unmount(); assert.equal(h.lateWrites, 0);
});
test('Refresh clears old rows before effects; unmount and late requests cannot update source hook', async () => {
  const h = harness(), wait = deferred(); let round = 0;
  h.setSession({ ...ready(), read: async key => round === 0 ? key === 'jobs' ? [job] : [offer] : wait.promise });
  h.render(); h.commit(); await tick(); let data = h.render(); assert.equal(data.jobs.length, 1);
  round++; data.retry(); data = h.render(); assert.equal(data.resources.jobs.state, 'loading'); assert.deepEqual(data.jobs, []); h.commit(); await tick(); h.unmount(); wait.resolve([job]); await tick(); assert.equal(h.lateWrites, 0);
});
test('Already resolved A records disappear on B render before effect cleanup or new response', async () => {
  const h = harness(), b = deferred();
  h.setSession({ ...ready(A), read: async key => key === 'jobs' ? [job] : [offer] });
  h.render(); h.commit(); await tick(); assert.equal(h.render().jobs.length, 1);
  h.setSession({ ...ready(B), read: () => b.promise });
  const firstBFrame = h.render(); assert.deepEqual(firstBFrame.jobs, []); assert.deepEqual(firstBFrame.offers, []); assert.equal(firstBFrame.resources.jobs.state, 'loading');
  h.commit(); await tick(); b.resolve([]); await tick(); assert.deepEqual(h.render().jobs, []); h.unmount();
});
test('Preview, wrong-role and unrelated routes do not read; profile requests only categories', async () => {
  const h = harness(), calls = []; h.setSession({ ...ready(), read: async key => { calls.push(key); return []; } });
  h.render(true); h.commit(); await tick(); assert.deepEqual(calls, []);
  h.render(false, []); h.commit(); await tick(); assert.deepEqual(calls, []);
  h.render(false, ['categories']); h.commit(); await tick(); assert.deepEqual(calls, ['categories']);
  h.setSession({ ...ready(), role: 'customer' }); assert.deepEqual(h.render().jobs, []); h.commit(); await tick(); assert.deepEqual(calls, ['categories']); h.unmount();
});
test('Screen production guard denies ready-but-wrong-role; summary navigation never merges sources', () => {
  const react = { ...React, useState: x => [x, () => {}], useRef:x=>({current:x}), useEffect() {} };
  const mod = loadScreens(react, () => ({ ...ready(), account: { id: A, role: 'customer', active: true } }));
  assert.equal(mod.TechnicianScreen({ page: 'home' }).type, 'redirect');
  assert.equal(mod.DetailScreen().type, 'redirect');
});

test('Approved Home preview tree, availability, style sheet and brand composition are preserved', () => {
  const lock = JSON.parse(readFileSync(new URL('./fixtures/t128-r5-design-lock.json', import.meta.url), 'utf8'));
  const after = readFileSync(new URL('../src/screens.tsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const react = { ...React, useState: x => [x, () => {}], useRef:x=>({current:x}), useEffect() {} }, session = () => ({ ...ready(), state: 'anonymous', account: null });
  const current = loadScreens(react, session);
  const data = { offers: [], jobs: [], state: 'ready', resources: integration.emptyReads() };
  const normalize = value => JSON.stringify(value, (key, item) => typeof item === 'function' ? `[function:${item.name}]` : typeof item === 'symbol' ? String(item) : key === '_owner' ? undefined : item);
  const digest = value => createHash('sha256').update(value).digest('hex');
  assert.equal(digest(normalize(current.probe.Home({ preview: true, data }))), lock.homePreviewTree);
  assert.equal(digest(normalize(current.probe.Availability({ preview: true }))), lock.availabilityPreviewTree);
  assert.equal(digest(after.slice(after.indexOf('const l = StyleSheet.create')).trim()), lock.screenStyleSource);
  for (const [path, expected] of Object.entries(lock.lockedFiles)) {
    const bytes = readFileSync(new URL('../../../../' + path, import.meta.url));
    const content = /\.(?:ts|tsx)$/.test(path) ? bytes.toString('utf8').replace(/\r\n/g, '\n') : bytes;
    assert.equal(digest(content), expected, path);
  }
});
function textOf(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (typeof node !== 'object') return String(node);
  if (typeof node.type === 'function') return textOf(node.type(node.props));
  return [node.props?.title ?? '', textOf(node.props?.children)].join(' ');
}
test('Actual İşlerim list components render separate API rows, loading, empty and error actions', () => {
  const mod = loadScreens({ ...React, useState: x => [x, () => {}], useRef:x=>({current:x}), useEffect() {} }, ready);
  const data = { resources: integration.emptyReads(), offers: [offer], jobs: [job], categories: [], retry() {} };
  data.resources.offers = { state: 'ready', rows: [offer], error: null }; data.resources.jobs = { state: 'ready', rows: [job], error: null };
  const offers = textOf(mod.probe.JobList({ preview: false, data, mode: 'offers' }));
  const jobs = textOf(mod.probe.JobList({ preview: false, data, mode: 'jobs' }));
  assert.ok(offers.includes('10000000') && !offers.includes('20000000')); assert.ok(jobs.includes('20000000') && !jobs.includes('10000000'));
  assert.doesNotMatch(offers + jobs, /Banyo Bataryası|TASARIM ÖRNEKLERİ|4\.8|24\.500/);
  data.jobs = []; data.resources.jobs = { state: 'ready', rows: [], error: null };
  assert.match(textOf(mod.probe.JobList({ preview: false, data, mode: 'jobs' })), /Aktif işiniz bulunmuyor/);
  data.resources.jobs = { state: 'loading', rows: [], error: null };
  assert.equal(mod.probe.JobList({ preview: false, data, mode: 'jobs' }).props.children.type, 'ActivityIndicator');
  data.resources.jobs = { state: 'error', rows: [], error: integration.readError(new ApiError(503, 'unavailable')) };
  assert.match(textOf(mod.probe.JobList({ preview: false, data, mode: 'jobs' })), /Yeniden dene/);
  data.resources.jobs.error = integration.readError(new ApiError(403, 'forbidden'));
  assert.match(textOf(mod.probe.JobList({ preview: false, data, mode: 'jobs' })), /Girişe dön/);
});
test('Actual profile delegates own professional data and never renders general catalog as assigned expertise', () => {
  const mod = loadScreens({ ...React, useState: x => [x, () => {}], useRef:x=>({current:x}), useEffect() {} }, ready);
  const resources = integration.emptyReads(); resources.categories = { state: 'ready', rows: [{ id: 'painting', name: 'Boya' }], error: null };
  const text = textOf(mod.probe.SubContent({ page: 'profilim', preview: false, data: { resources, categories: resources.categories.rows } }));
  assert.match(text, /Usta rolü ve aktif hesap doğrulandı/); assert.doesNotMatch(text, /Boya|Aktif hizmet kategorileri/); assert.match(text,/Bilgileri yenile/);
});
test('Actual summary view selects only requested resource; native refresh uses existing read retry', () => {
  const react = { ...React, useState: x => [x, () => {}], useRef:x=>({current:x}), useEffect() {} };
  const mod = loadScreens(react, ready, { id: A, resource: 'offers' });
  const resources = integration.emptyReads(); resources.offers = { state: 'ready', rows: [offer], error: null }; resources.jobs = { state: 'ready', rows: [{ id: A, status: 'in_progress' }], error: null };
  const data = { resources, offers: [offer], jobs: resources.jobs.rows, retry() {} };
  const detail = mod.probe.SubContent({ page: 'is-detayi', preview: false, data }); assert.equal(detail.type.name,'OwnOfferDetails'); assert.equal(detail.props.id,A); // Offer detail must never render an assigned-job row from the parallel jobs array.
  const home = mod.probe.Home({ preview: false, data }); assert.equal(home.props.refreshControl.props.onRefresh, data.retry); assert.equal(home.props.refreshControl.type, 'RefreshControl');
});
test('No second transport/Auth/mutation or preview fixture is introduced into read integration', () => {
  const source = readFileSync(new URL('../src/read-integration.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\b(fetch|createApi|createClient|signInWithPassword|signUp|rpc|setItem)\s*\(/);
  assert.doesNotMatch(source, /Banyo Bataryası|Su Tesisatı|total_amount|customer_name/);
});
