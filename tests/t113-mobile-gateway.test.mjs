import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { AsyncLocalStorage } from 'node:async_hooks';
import {AuthApiError,AuthSessionMissingError,isAuthApiError,isAuthSessionMissingError} from '@supabase/supabase-js';
function load(file, modules, globals = {}) { const exports = {}; vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports, require: n => { assert.ok(n in modules, 'Unexpected import ' + n); return modules[n]; }, Request, Response, ...globals }); return exports; }
function fixture(overrides = {}, scenario = 'valid') {
    const env = { VERCEL_GIT_COMMIT_REF: 'codex/t112-native-mobile', VERCEL_ENV: 'preview', NODE_ENV: 'production', T113_MOBILE_READ_ENABLED: 'true', APP_ENV: 'staging', NEXT_PUBLIC_SUPABASE_URL: 'https://ysbaycbflopdmzwfhhnc.supabase.co', T100_SIMULATION_ONLY: 'true', STAGE12_IYZICO_SANDBOX_ENABLED: 'false', T100_IYZICO_EXECUTION_ENABLED: 'false', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'synthetic-public', SUPABASE_SERVICE_ROLE_KEY: 'synthetic-server', ...overrides };
    let reads = 0, calls = 0;
    const principal = load('src/lib/mobile-principal.ts', { 'node:async_hooks': { AsyncLocalStorage } });
    const createClient = (_u, _k, options) => { calls++; return { auth: { async getUser() { return { data: { user: { id: 'A', email: 'synthetic@example.invalid', email_confirmed_at: '2026-01-01' } }, error: scenario === 'expired' ? new AuthApiError('synthetic expired token',401,'bad_jwt') : scenario === 'revoked' ? new AuthSessionMissingError() : null }; } }, from(table) { assert.equal(table, 'users'); return { select(columns) { assert.equal(columns, 'id,role,is_active,is_test'); return this; }, eq(col, id) { assert.equal(col, 'id'); assert.equal(id, 'A'); return this; }, async maybeSingle() { return { data: { id: 'A', role: scenario === 'wrong-role' ? 'technician' : 'customer', is_active: true, is_test: true } }; } }; }, async rpc(name) { assert.equal(name, 'email_account_ready'); assert.ok(options.global.headers.Authorization.startsWith('Bearer ')); return scenario === 'missing-readiness-rpc' ? { error: { code: 'PGRST202' } } : { data: true }; } }; };
    const { mobileRead } = load('src/lib/mobile-gateway.ts', { 'server-only': {}, '@supabase/supabase-js': { createClient, isAuthApiError, isAuthSessionMissingError }, './mobile-principal': principal }, { process: { env } });
    return { calls: () => calls, reads: () => reads, run: (headers = { Authorization: 'Bearer ' + 'a'.repeat(30) }) => mobileRead(new Request('https://preview/api/mobile/v1/account', { headers }), 'customer', async () => { reads++; return { id: principal.mobileAccount().id }; }) };
}
for (const env of [{ VERCEL_GIT_COMMIT_REF: 'feature/t100-service-lifecycle' }, { VERCEL_ENV: 'production' }, { NEXT_PUBLIC_SUPABASE_URL: 'https://ygrvtndujbmeatexjdej.supabase.co' }, { T100_IYZICO_EXECUTION_ENABLED: 'true' }, { T113_MOBILE_READ_ENABLED: 'false' }])
    test('Mobile gateway rejects unsafe runtime before SDK/network: ' + Object.keys(env), async () => { const f = fixture(env), r = await f.run(); assert.equal(r.status, 503); assert.equal(f.calls(), 0); assert.equal(f.reads(), 0); });
for (const [scenario, status] of [['wrong-role', 403], ['revoked', 401], ['expired', 401], ['missing-readiness-rpc', 503]])
    test('Mobile ' + scenario + ' cannot read data', async () => { const f = fixture({}, scenario), r = await f.run(); assert.equal(r.status, status); assert.equal(f.reads(), 0); assert.equal(r.headers.get('cache-control'), 'private, no-store'); });
test('Mobile read uses verified context and does not expose credentials', async () => { const f = fixture(), r = await f.run(); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { data: { id: 'A' } }); assert.equal(f.reads(), 1); assert.equal(r.headers.get('vary'), 'Authorization'); });
test('Mobile cookie-only request is rejected', async () => { const f = fixture(), r = await f.run({ Cookie: 'synthetic' }); assert.equal(r.status, 401); assert.equal(f.reads(), 0); });
test('Mobile catalog honors database activity and does not activate moving', async () => {
    const { mobileCategories } = load('src/lib/mobile-catalog.ts', { 'server-only': {}, './mobile-principal': { MobileError: class extends Error {
            } } });
    let predicate;
    const db = { from(t) { assert.equal(t, 'service_categories'); return { select(c) { assert.equal(c, 'code'); return { async eq(k, v) { predicate = [k, v]; return { data: [{ code: 'upholstery_carpet' }, { code: 'moving' }] }; } }; } }; } };
    const rows = await mobileCategories(db, [{ id: 'painting', label: 'Boya' }, { id: 'sofa_cleaning', label: 'Koltuk' }, { id: 'carpet_cleaning', label: 'Halı' }, { id: 'moving', label: 'Nakliye' }]);
    assert.deepEqual(Array.from(rows, x => x.id), ['sofa_cleaning', 'carpet_cleaning']);
    assert.deepEqual(predicate, ['is_active', true]);
});

test('Catalog database failure cannot become a successful empty list',async()=>{const {mobileCategories}=load('src/lib/mobile-catalog.ts',{'server-only':{},'./mobile-principal':{MobileError:class extends Error{constructor(status,code){super(code);this.status=status}}}});const db={from(){return {select(){return {eq:async()=>({data:null,error:{message:'private diagnostic'}})}}}}};await assert.rejects(mobileCategories(db,[]),e=>e.status===503&&e.message==='catalog_unavailable')});
