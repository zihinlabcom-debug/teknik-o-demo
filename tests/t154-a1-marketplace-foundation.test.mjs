// T154 A1 — offline checks for the marketplace data-foundation migration and its rollback.
// No database, no network. The database-level test is supabase/tests/t154_a1_marketplace_foundation_integration.sql,
// run on a disposable network-less Hosted TEST replica (tests/t151-db-alignment/build-replica.sh).
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import {fileURLToPath} from 'node:url';
import {evaluate,loadManifest} from '../scripts/t151-migration-guard.mjs';

const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const FILE='20261212100000_t154_a1_marketplace_foundation';
const migPath=path.join(repo,'supabase/migrations',FILE+'.sql');
const rbPath=path.join(repo,'supabase/hosted-test/rollback',FILE+'.rollback.sql');
const strip=s=>s.replace(/--[^\n]*/g,'');
const sql=strip(fs.readFileSync(migPath,'utf8'));
const rb=strip(fs.readFileSync(rbPath,'utf8'));
const NEW_TABLES=['finance_commission_policies','finance_submerchants','finance_payment_items','finance_payout_assignments'];
const NEW_FUNCTIONS=['t154_guard_submerchant()','t154_guard_payment_item()','t154_guard_payout_assignment()',
  'finance_active_commission_policy(timestamptz)','finance_marketplace_split(bigint,integer)'];
const fnName=s=>s.slice(0,s.indexOf('('));

test('T-O1 additive only: no drop/truncate/data rewrite; the only existing table touched is finance_runtime_config (add column + checks)', ()=>{
  assert.doesNotMatch(sql,/\bdrop\s+(table|function|column|constraint|index|trigger|policy|schema|type)\b/i);
  assert.doesNotMatch(sql,/\btruncate\b/i);
  assert.doesNotMatch(sql,/\bdelete\s+from\b/i);
  assert.doesNotMatch(sql,/^\s*update\s+public\./im);
  assert.doesNotMatch(sql,/create\s+or\s+replace/i,'no existing function may be redefined');
  const altered=[...sql.matchAll(/alter\s+table\s+public\.(\w+)\s+([^;]*);/gi)];
  for(const [,table,body] of altered){
    if(NEW_TABLES.includes(table)){ assert.match(body,/^enable row level security$/i,table); continue; }
    assert.equal(table,'finance_runtime_config');
    assert.doesNotMatch(body,/\b(drop|alter\s+column|rename|type)\b/i);
    assert.match(body,/add column merchant_model text not null default 'standard'/);
  }
  assert.equal(altered.filter(([,t])=>!NEW_TABLES.includes(t)).length,1);
  const inserts=[...sql.matchAll(/insert\s+into\s+public\.(\w+)/gi)].map(m=>m[1]);
  assert.deepEqual(inserts,['finance_commission_policies'],'only the commission decision row is seeded');
  for(const t of NEW_TABLES) assert.match(sql,new RegExp(`create table public\\.${t}\\(`));
});

test('T-O2 every new table: RLS on, no policy, all revoked from app roles and service_role, service_role select only', ()=>{
  assert.doesNotMatch(sql,/create\s+policy/i);
  for(const t of NEW_TABLES) assert.match(sql,new RegExp(`alter table public\\.${t}\\s+enable row level security`));
  const revoke=sql.match(/revoke all on public\.finance_commission_policies[^;]*;/)[0];
  const grant=sql.match(/grant select on public\.finance_commission_policies[^;]*;/)[0];
  for(const t of NEW_TABLES){ assert.ok(revoke.includes(t),t); assert.ok(grant.includes(t),t); }
  assert.match(revoke,/from public,anon,authenticated,service_role;$/);
  assert.match(grant,/to service_role;$/);
  assert.doesNotMatch(sql,/grant\s+(all|insert|update|delete|truncate)/i);
  assert.doesNotMatch(sql,/grant[^;]*\b(anon|authenticated)\b/i);
});

test('T-O3 every SECURITY DEFINER function pins search_path; guards are not executable by anyone; volatility matches B1', ()=>{
  const fns=[...sql.matchAll(/create function public\.(\w+)\(([\s\S]*?)\)\s*returns\s+\w+\s+language\s+\w+\s+([^$]*?)as \$\$([\s\S]*?)\$\$;/g)];
  assert.equal(fns.length,5);
  for(const [,name,,attrs,body] of fns){
    assert.match(attrs,/security definer set search_path=''/,name);
    if(/\bstable\b|\bimmutable\b/i.test(attrs)) assert.doesNotMatch(body,/\bfor\s+(update|share|no key update)\b|\bpg_advisory/i,`${name} locks but is not volatile`);
    if(name.startsWith('t154_guard_')) assert.doesNotMatch(attrs,/\bstable\b|\bimmutable\b/i,name);
  }
  const guardRevoke=sql.match(/revoke all on function public\.t154_guard_submerchant\(\)[^;]*;/)[0];
  assert.match(guardRevoke,/from public,anon,authenticated,service_role;$/);
  assert.match(sql,/grant execute on function public\.finance_active_commission_policy\(timestamptz\),\s*public\.finance_marketplace_split\(bigint,integer\) to service_role;/);
});

test('T-O4 T151/T152 guard (strict): A1 was allowed as the only pending file, is recorded byte-exactly, and is now refused', ()=>{
  const current=loadManifest();
  const V='20261212100000';
  // State right before the approved TEST apply (2026-12-12): the A1 file is the only pending file and is allowed.
  const before={...current,history:current.history.filter(e=>e.version<V)};
  const snap=m=>m.history.map(e=>({version:e.version,name:e.name,md5:e.md5_statements}));
  const privileges={current_user:'postgres',can_create_in_public:true,rls_off_tables:[],secdef_without_search_path:[]};
  const r=evaluate({manifest:before,projectRef:before.project_ref,snapshot:snap(before),pending:[migPath],privileges,strict:true});
  assert.equal(r.status,'allowed');
  assert.deepEqual(r.pending.map(p=>p.version),[V]);
  assert.equal(r.rollback.length,1);
  assert.equal(r.rollback[0].rollback,`supabase/hosted-test/rollback/${FILE}.rollback.sql`);
  // After the apply: the live record is the committed file byte for byte (LF), and the guard refuses a re-run.
  const rec=current.history.find(e=>e.version===V);
  assert.deepEqual([rec.name,rec.statements,rec.repo_migration],['t154_a1_marketplace_foundation',1,`supabase/migrations/${FILE}.sql`]);
  const st=JSON.parse(fs.readFileSync(path.join(repo,'supabase/hosted-test',rec.file),'utf8'));
  assert.deepEqual(st,[fs.readFileSync(migPath,'utf8').replace(/\r\n/g,'\n')]);
  assert.equal(crypto.createHash('md5').update(st.join('\n;\n')).digest('hex'),rec.md5_statements);
  assert.equal(rec.md5_statements,'17afd9debf8e06fd6ef39241f52c2377');
  assert.throws(()=>evaluate({manifest:current,projectRef:current.project_ref,snapshot:snap(current),pending:[migPath],privileges,strict:true}),
    e=>e.code==='T151_ALREADY_APPLIED');
});

test('T-O5 rollback reverses every A1 object, refuses on data or marketplace flag, and deletes no row', ()=>{
  assert.match(rb,/^\s*begin;[\s\S]*commit;\s*$/);
  assert.match(rb,/T154_A1_ROLLBACK_REFUSED: marketplace data or flag present/);
  for(const t of ['finance_submerchants','finance_payment_items','finance_payout_assignments']) assert.match(rb,new RegExp(`exists\\(select 1 from public\\.${t}\\)`));
  assert.match(rb,/merchant_model<>'standard'/);
  for(const t of NEW_TABLES) assert.match(rb,new RegExp(`drop table public\\.${t};`));
  for(const f of NEW_FUNCTIONS) assert.ok(rb.includes(`drop function public.${f};`),f);
  assert.match(rb,/drop constraint finance_runtime_marketplace_provider_check/);
  assert.match(rb,/drop constraint finance_runtime_config_merchant_model_check/);
  assert.match(rb,/drop column merchant_model;/);
  assert.doesNotMatch(rb,/\b(delete\s+from|truncate|cascade)\b/i);
  const created=[...sql.matchAll(/create (?:table|function) public\.(\w+)/g)].map(m=>m[1]).sort();
  const dropped=[...rb.matchAll(/drop (?:table|function) public\.(\w+)/g)].map(m=>m[1]).sort();
  assert.deepEqual(dropped,created);
  assert.deepEqual(NEW_FUNCTIONS.map(fnName).sort(),created.filter(n=>!NEW_TABLES.includes(n)).sort());
});

test('T-O6 no raw identity/IBAN/tax columns and no secret material; only optional last-4 digits', ()=>{
  const cols=[...sql.matchAll(/^\s{2}(\w+)\s+(?:text|uuid|bigint|integer|smallint|timestamptz)/gm)].map(m=>m[1]);
  for(const c of cols.filter(c=>!c.endsWith('_last4'))) assert.doesNotMatch(c,/^(iban|identity_number|tax_number|tckn|vkn|tax_office|api_key|secret_key|card)/i,c);
  assert.ok(cols.includes('iban_last4')&&cols.includes('identity_last4'));
  assert.match(sql,/iban_last4 ~ '\^\[0-9\]\{4\}\$'/);
  assert.match(sql,/identity_last4 ~ '\^\[0-9\]\{4\}\$'/);
  const raw=fs.readFileSync(migPath,'utf8')+fs.readFileSync(rbPath,'utf8');
  assert.doesNotMatch(raw,/sandbox-[A-Za-z0-9]{16,}|eyJ[A-Za-z0-9_-]{20,}|\bTR\d{24}\b|\b\d{11}\b/);
});

test('T-O7 commission split: 70/30, exact integer half-up, equal to T100 round(total*0.70), total always preserved', ()=>{
  assert.match(sql,/values \(1,7000,'half_up_technician'/);
  assert.match(sql,/tech:=\(p_total_minor\*p\.technician_bps\+5000\)\/10000;/);
  const t100=fs.readFileSync(path.join(repo,'supabase/migrations/20261025084022_t100_finance_simulation.sql'),'utf8');
  assert.match(t100,/round\(minor\*0\.70\)::bigint/);
  // BigInt only. JS float Math.round(t*0.7) is NOT a valid reference (5*0.7 = 3.4999…); PostgreSQL numeric round is
  // exact half-up, i.e. floor((7t+5)/10) for integers.
  for(let t=1n;t<=1000000n;t++){
    const tech=(t*7000n+5000n)/10000n;
    if(tech!==(7n*t+5n)/10n||tech+(t-tech)!==t) assert.fail(`split mismatch at ${t}`);
  }
  assert.equal((5n*7000n+5000n)/10000n,4n);
  assert.equal((100n*7000n+5000n)/10000n,70n);
});
