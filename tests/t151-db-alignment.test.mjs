// T151 — offline checks for the Hosted TEST migration line, the migration guard and the kombi reference-data package.
// No database, no network. The database-level scenario lives in tests/t151-db-alignment/scenario.sh.
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {evaluate,loadManifest,GuardRefusal,PROTECTED_REFS} from '../scripts/t151-migration-guard.mjs';
import {build,buildRollback,buildLocations,parseCsv} from '../supabase/reference-data/t151-kombi/build-package.mjs';

const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const md5=s=>crypto.createHash('md5').update(s).digest('hex');
const manifest=loadManifest();
const TEST_REF='ysbaycbflopdmzwfhhnc';
const liveSnapshot=()=>manifest.history.map(e=>({version:e.version,name:e.name,md5:e.md5_statements}));
const migrations=fs.readdirSync(path.join(repo,'supabase/migrations')).filter(f=>f.endsWith('.sql')).sort();
const mig=f=>path.join(repo,'supabase/migrations',f);
const refusal=(fn,code)=>assert.throws(fn,e=>e instanceof GuardRefusal&&e.code===code,`expected ${code}`);

test('hosted TEST history: 67 byte-exact records whose md5 matches the manifest', ()=>{
  assert.equal(manifest.project_ref,TEST_REF);
  assert.equal(manifest.history.length,67);
  assert.equal(manifest.history[13].version,'20261211150000');
  assert.equal(manifest.history[14].version,'20261211160000');
  assert.equal(manifest.history[15].version,'20261212100000');
  assert.equal(manifest.history[16].version,'20261213100000');
  assert.equal(manifest.history[17].version,'20261214100000');
  assert.equal(manifest.history[18].version,'20261216100000');
  assert.equal(manifest.history[19].version,'20261217100000');
  assert.equal(manifest.history[20].version,'20261218100000');
  for(let i=0;i<10;i++) assert.equal(manifest.history[21+i].version,'202612191'+i+'0000');
  assert.equal(manifest.history[32].version,'20261220120000');
  assert.equal(manifest.history[33].version,'20261220130000');
  assert.equal(manifest.history[34].version,'20261220140000');
  assert.equal(manifest.history[35].version,'20261220150000');
  assert.equal(manifest.history[36].version,'20261220160000');
  assert.equal(manifest.history[37].version,'20261220170000');
  assert.equal(manifest.history[38].version,'20261220180000');
  for(let i=0;i<8;i++) assert.equal(manifest.history[39+i].version,'20261221'+(10+i)+'0000');
  assert.equal(manifest.history[47].version,'20261222100000');
  assert.equal(manifest.history[48].version,'20261222110000');
  assert.equal(manifest.history[49].version,'20261223100000');
  assert.equal(manifest.history[50].version,'20261223110000');
  assert.equal(manifest.history[51].version,'20261223120000');
  assert.equal(manifest.history[52].version,'20261223130000');
  assert.equal(manifest.history[53].version,'20261223140000');
  assert.equal(manifest.history[54].version,'20261223150000');
  assert.equal(manifest.history[55].version,'20261223160000');
  assert.equal(manifest.history[56].version,'20261223170000');
  assert.equal(manifest.history[57].version,'20261223180000');
  assert.equal(manifest.history[58].version,'20261223190000');
  assert.equal(manifest.history[59].version,'20261223191000');
  assert.equal(manifest.history[60].version,'20261223200000');
  assert.equal(manifest.history[61].version,'20261223210000');
  assert.equal(manifest.history[62].version,'20261223220000');
  assert.equal(manifest.history[63].version,'20261223230000');
  assert.equal(manifest.history[64].version,'20261223240000');
  assert.equal(manifest.history[65].version,'20261223250000');
  assert.equal(manifest.history[66].version,'20261223260000');
  for(const e of manifest.history){
    const st=JSON.parse(fs.readFileSync(path.join(repo,'supabase/hosted-test',e.file),'utf8'));
    assert.equal(md5(st.join('\n;\n')),e.md5_statements,e.file);
    assert.equal(st.length,e.statements);
  }
});

test('T137: the three records are recovered as SQL derived verbatim from TEST history, outside supabase/migrations', ()=>{
  const t137=manifest.history.filter(e=>/^t137_/.test(e.name));
  assert.equal(t137.length,3);
  for(const e of t137){
    assert.equal(e.repo_migration,null,'T137 must not silently appear in supabase/migrations');
    assert.ok(!migrations.some(f=>f.startsWith(e.version)));
    const st=JSON.parse(fs.readFileSync(path.join(repo,'supabase/hosted-test',e.file),'utf8'));
    const sql=fs.readFileSync(path.join(repo,'supabase/hosted-test',e.recovered_sql),'utf8');
    assert.equal(sql,st.join(';\n')+';\n');
  }
});

// T152: new schema files after the applied head are listed explicitly as pending (awaiting a separate TEST approval).
// The T152 security migration was applied to TEST with approval on 2026-12-11, so it now counts as applied:
// the 104 files that existed at T151 stay accounted exactly as before (10 applied + 94 legacy), plus 1 applied T152 file.
// T154 A1: the marketplace foundation migration was applied to TEST with approval on 2026-12-12, so it now counts as applied.
// T154 A3: the sub-merchant writer migration was applied to TEST with approval on 2026-12-12, so it now counts as applied.
// T154 A5: the payout migration was applied to TEST with approval on 2026-12-12, so it now counts as applied.
// T154 A6: the payout automation migration was applied to TEST with approval on 2026-12-12, so it now counts as applied.
// T154 S1: the completion-requires-appointment migration was applied to TEST with approval on 2026-12-13, so it now counts as applied.
// T154 S1 recovery: the automatic payout recovery migration was applied to TEST with approval on 2026-12-14, so it now counts as applied.
const PENDING_AFTER_HEAD=[];
const APPLIED_AFTER_T151=['20261211160000_t152_revoke_app_role_table_maintenance_privileges.sql',
  '20261212100000_t154_a1_marketplace_foundation.sql','20261213100000_t154_a3_submerchant_writers.sql',
  '20261214100000_t154_a5_marketplace_payout.sql','20261216100000_t154_a6_payout_automation.sql',
  '20261217100000_t154_t100_completion_requires_appointment.sql','20261218100000_t154_s1_payout_auto_recovery.sql',
  '20261219100000_t154_g1_a14_technician_payment_eligibility.sql',
  '20261219110000_t154_g1_c06_additional_payment_attempts.sql',
  '20261219120000_t154_g1_cancel_additional_cost_conflict.sql',
  '20261219130000_t154_g1_review_window_and_extra_cost_closure.sql',
  '20261219140000_t154_g1_dispute_holds_and_chargebacks.sql',
  '20261219150000_t154_g1_refund_share_allocation.sql',
  '20261219160000_t154_g1_daily_reconciliation.sql',
  '20261219170000_t154_r2_c06_cancel_lock_after_acceptance.sql',
  '20261219180000_t154_r2_c01_lower_final_price.sql',
  '20261219190000_t154_r2_marketplace_adjustments.sql','20261220110000_t154_f11_capture_reservation.sql','20261220120000_t154_reviewed_refund_fence.sql','20261220130000_t154_net_entitlement.sql','20261220140000_t154_extra_target.sql','20261220150000_t154_watch_inbox.sql','20261220160000_t154_event_day_fees.sql','20261220170000_t154_dispatch_fence.sql','20261220180000_t154_tick_prepare.sql',
  '20261221100000_t154_g10_f01_provider_precision.sql','20261221110000_t154_g10_f04_auto_scope.sql','20261221120000_t154_g10_f02_f03_f05_refund_recovery.sql','20261221130000_t154_g10_f03_legacy_label.sql','20261221140000_t154_g10_f05_watch_full_close.sql','20261221150000_t154_g10_single_partial_refund.sql','20261221160000_t154_g10_recovery_policy_label.sql','20261221170000_t154_g10_recovery_view_grants.sql','20261222100000_t154_g11_f06_watch_dedupe.sql','20261222110000_t154_g11_payout_gate_privilege.sql','20261223100000_t154_g12_refund_report_evidence.sql','20261223110000_t154_g12_pilot_scope.sql','20261223120000_t154_g12_extra_charge_split.sql','20261223130000_t154_unavailable_auto_cancel.sql','20261223140000_t154_unavailable_terminal_bridge.sql','20261223150000_t154_cancel_report_recovery.sql','20261223160000_t154_cancel_scope_and_provider_day.sql','20261223170000_t154_dual_report_refund_recovery.sql','20261223180000_t154_refund_report_lease_guard.sql','20261223190000_t154_cancel_report_pages_insert.sql','20261223191000_t154_daily_external_reconciliation.sql','20261223200000_t154_direct_charge_report_decline.sql','20261223210000_t154_close_unsent_second_partial.sql','20261223220000_t154_customer_cancel_report_recovery.sql','20261223230000_t154_customer_cancel_needs_daily_finding.sql','20261223240000_t154_refund_commission_reported.sql','20261223250000_t154_refund_commission_conversation_match.sql','20261223260000_t154_close_fulfilled_free_cancel_review.sql'];
test('migration accounting: all 157 repo files are either applied on TEST or legacy (94), none unaccounted', ()=>{
  assert.equal(migrations.length,104+APPLIED_AFTER_T151.length+PENDING_AFTER_HEAD.length);
  for(const f of PENDING_AFTER_HEAD){
    assert.ok(migrations.includes(f),f);
    assert.deepEqual(evaluate({manifest,projectRef:TEST_REF,snapshot:liveSnapshot(),pending:[mig(f)]}).pending.map(x=>x.version),[f.slice(0,14)]);
  }
  const applied=new Set(manifest.history.filter(e=>e.repo_migration).map(e=>path.basename(e.repo_migration)));
  assert.equal(applied.size,10+APPLIED_AFTER_T151.length);
  for(const f of APPLIED_AFTER_T151) assert.ok(applied.has(f),f);
  for(const f of applied) assert.ok(migrations.includes(f),f);
  const legacy=migrations.filter(f=>!applied.has(f)&&!PENDING_AFTER_HEAD.includes(f));
  assert.equal(legacy.length,94);
  // Every legacy file is refused by the guard, so it can never be re-run by accident.
  for(const f of legacy) refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:liveSnapshot(),pending:[mig(f)]}),'T151_LEGACY_MIGRATION');
  for(const f of applied) refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:liveSnapshot(),pending:[mig(f)]}),'T151_ALREADY_APPLIED');
});

test('guard: matching TEST history yields a dry-run plan with nothing to apply', ()=>{
  const r=evaluate({manifest,projectRef:TEST_REF,linkedRef:TEST_REF,snapshot:liveSnapshot()});
  assert.equal(r.status,'allowed'); assert.equal(r.mode,'dry-run'); assert.deepEqual(r.pending,[]);
  assert.equal(r.history_head,'20261223260000');
  assert.equal(evaluate({manifest,projectRef:TEST_REF,snapshot:liveSnapshot(),ci:true}).mode,'ci-read-only');
});

test('guard: wrong targets are refused (Production, old Staging, unknown ref, CLI linked elsewhere, missing ref)', ()=>{
  for(const ref of Object.keys(PROTECTED_REFS)) refusal(()=>evaluate({manifest,projectRef:ref,snapshot:liveSnapshot()}),'T151_PROTECTED_TARGET');
  assert.deepEqual(Object.keys(PROTECTED_REFS).sort(),['dvrjwsbfircyngjggdxx','ygrvtndujbmeatexjdej']);
  refusal(()=>evaluate({manifest,projectRef:'abcdefghijklmnopqrst',snapshot:liveSnapshot()}),'T151_TARGET_REFUSED');
  refusal(()=>evaluate({manifest,projectRef:TEST_REF,linkedRef:'dvrjwsbfircyngjggdxx',snapshot:liveSnapshot()}),'T151_TARGET_REFUSED');
  refusal(()=>evaluate({manifest,projectRef:undefined,snapshot:liveSnapshot()}),'T151_TARGET_REFUSED');
});

test('guard: history drift stops everything (missing, changed md5, renamed, unexpected, duplicate)', ()=>{
  const s=liveSnapshot();
  refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:s.slice(1)}),'T151_HISTORY_DRIFT');
  refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:s.map((r,i)=>i===5?{...r,md5:'0'.repeat(32)}:r)}),'T151_HISTORY_DRIFT');
  refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:s.map((r,i)=>i===13?{...r,name:'x'}:r)}),'T151_HISTORY_DRIFT');
  refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:[...s,{version:'20991231000000',name:'manual',md5:'x'}]}),'T151_HISTORY_DRIFT');
  refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:[...s,s[0]]}),'T151_HISTORY_DRIFT');
  refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:{}}),'T151_HISTORY_UNREADABLE');
});

test('guard: pending files must be new, ordered, inside supabase/migrations and free of reference-data inserts', ()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'t151-guard-'));
  try{
    const w=(n,sql)=>{fs.writeFileSync(path.join(dir,n),sql);return path.join(dir,n);};
    const ok1=w('20991222000000_t152_example.sql','begin;\ncreate table public.t152_x(id int);\ncommit;\n');
    const ok2=w('20991222000001_t152_example2.sql','select 1;\n');
    const r=evaluate({manifest,projectRef:TEST_REF,snapshot:liveSnapshot(),pending:[ok1,ok2],migrationsDir:dir});
    assert.deepEqual(r.pending.map(p=>p.version),['20991222000000','20991222000001']);
    refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:liveSnapshot(),pending:[ok2,ok1],migrationsDir:dir}),'T151_PENDING_REFUSED');
    const seed=w('20991222000002_t152_seed.sql','insert into public.boiler_fault_candidates(id) values (gen_random_uuid());\n');
    refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:liveSnapshot(),pending:[seed],migrationsDir:dir}),'T151_SEED_IN_SCHEMA');
    const city=w('20991222000003_t152_city.sql','INSERT INTO cities (name) VALUES (\'x\');\n');
    refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:liveSnapshot(),pending:[city],migrationsDir:dir}),'T151_SEED_IN_SCHEMA');
    const badName=w('t152.sql','select 1;');
    refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:liveSnapshot(),pending:[badName],migrationsDir:dir}),'T151_PENDING_REFUSED');
    refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:liveSnapshot(),pending:[ok1]}),'T151_PENDING_REFUSED'); // outside supabase/migrations
    refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:liveSnapshot(),pending:[path.join(dir,'20991222000009_missing.sql')],migrationsDir:dir}),'T151_PENDING_REFUSED');
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('kombi package: deterministic, pinned to its sources and data-only', ()=>{
  const pm=JSON.parse(fs.readFileSync(path.join(repo,'supabase/reference-data/t151-kombi/manifest.json'),'utf8'));
  const a=build(), b=build();
  assert.equal(md5(a),md5(b));
  assert.equal(pm.seeds.length,27);
  assert.equal(pm.target.project_ref,TEST_REF);
  // The package was pinned to (and applied on) the 14-record history; later approved records only append after it.
  assert.equal(pm.target.expected_history.length,14);
  assert.deepEqual(pm.target.expected_history.map(h=>[h.version,h.md5]),manifest.history.slice(0,14).map(e=>[e.version,e.md5_statements]));
  assert.ok(manifest.history.slice(14).every(e=>e.version>pm.target.expected_history.at(-1).version));
  assert.deepEqual(Object.fromEntries(Object.entries(pm.expected_fingerprint).map(([k,v])=>[k,v.rows])),
    {boiler_model_aliases:392,boiler_model_families:141,boiler_official_models:229,boiler_fault_candidates:10862,
     boiler_question_effects:8445,official_error_codes_raw:6064,boiler_diagnostic_questions:15});
  // One outer transaction; seed files' own BEGIN/COMMIT removed.
  assert.equal((a.match(/^\s*begin\s*;\s*$/gim)||[]).length,1);
  assert.equal((a.match(/^\s*commit\s*;\s*$/gim)||[]).length,1);
  // Never writes migration history, never touches finance/customer tables.
  assert.doesNotMatch(a,/(insert\s+into|update|delete\s+from)\s+supabase_migrations/i);
  assert.doesNotMatch(a,/(insert\s+into|update|delete\s+from|truncate)\s+(public\.)?(finance_|service_requests|users|customer_|payment)/i);
  for(const code of ['T151_TARGET_REFUSED','T151_KOMBI_ALREADY_APPLIED','T151_KOMBI_PARTIAL_STATE','T151_KOMBI_POSTFLIGHT_MISMATCH']) assert.ok(a.includes(code),code);
  const rb=buildRollback();
  for(const code of ['T151_TARGET_REFUSED','T151_ROLLBACK_REFUSED','T151_ROLLBACK_POSTFLIGHT_MISMATCH','boiler_diagnosis_sessions','boiler_field_results']) assert.ok(rb.includes(code),code);
  assert.doesNotMatch(rb,/truncate|drop\s+table/i);
});

test('kombi raw CSV: 1,422 unique Vaillant rows, COPY-compatible NULL semantics', ()=>{
  const csv=fs.readFileSync(path.join(repo,'supabase/reference-data/t151-kombi/source/vaillant_v1_raw_1422.csv'),'utf8').replace(/^﻿/,'');
  const rows=parseCsv(csv.replace(/\r\n/g,'\n')); const header=rows.shift();
  assert.deepEqual(header,['brand','official_model','error_code','official_description','official_action','source_url','import_batch']);
  assert.equal(rows.length,1422);
  assert.ok(rows.every(r=>r[0]==='Vaillant'&&r[6]==='vaillant_v1'));
  assert.equal(new Set(rows.map(r=>`${r[1]}|${r[2]}|${r[3]}`)).size,1422);
  assert.deepEqual(parseCsv('a,"",,"x""y"\n'),[['a','',null,'x"y']]);
});

test('locations package: verbatim 20260926000003 behind the TEST target guard, upsert-only', ()=>{
  const sql=buildLocations();
  assert.ok(sql.includes('T151_TARGET_REFUSED')&&sql.includes('T151_LOCATIONS_POSTFLIGHT_MISMATCH'));
  assert.equal((sql.match(/^insert into public\.cities/gim)||[]).length,81);
  assert.equal((sql.match(/^insert into public\.districts/gim)||[]).length,973);
  assert.doesNotMatch(sql,/delete\s+from|truncate|drop\s+/i);
});
