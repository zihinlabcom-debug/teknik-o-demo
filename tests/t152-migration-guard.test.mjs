// T152 §8 — completion of the T151 Hosted TEST migration guard: applier/permission check, rollback requirement,
// post-apply verification. Offline; never connects to a database.
import test from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import crypto from 'node:crypto'; import path from 'node:path'; import {fileURLToPath} from 'node:url';
import {evaluate,loadManifest,GuardRefusal,checkPrivileges,verifyAfter,rollbackPlan} from '../scripts/t151-migration-guard.mjs';

const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
// The plan/apply scenarios below are evaluated against the history as it stood when T152 was approved (14 records,
// head 20261211150000). The live manifest has since recorded the approved apply; see the last test.
const current=loadManifest();
const T152_VERSION='20261211160000';
const manifest={...current,history:current.history.filter(e=>e.version<T152_VERSION)};
// The manifest exactly as it stood right after the approved T152 apply (later applies, e.g. T154 A1, come after it).
const atT152={...current,history:current.history.filter(e=>e.version<=T152_VERSION)};
const TEST_REF='ysbaycbflopdmzwfhhnc';
const live=()=>manifest.history.map(e=>({version:e.version,name:e.name,md5:e.md5_statements}));
const T152='supabase/migrations/20261211160000_t152_revoke_app_role_table_maintenance_privileges.sql';
const refusal=(fn,code)=>assert.throws(fn,e=>e instanceof GuardRefusal&&e.code===code,`expected ${code}`);
const before={current_user:'postgres',can_create_in_public:true,rls_off_tables:[],secdef_without_search_path:[],
  app_role_maintenance_tables:Array.from({length:25},(_,i)=>'t'+i),public_exec_functions:['set_updated_at()']};
const after={...before,app_role_maintenance_tables:[],public_exec_functions:[]};

test('T152 security migration is the next file after the Hosted TEST head and passes the dry-run in strict mode',()=>{
  const r=evaluate({manifest,projectRef:TEST_REF,linkedRef:TEST_REF,snapshot:live(),pending:[path.join(repo,T152)],privileges:before,strict:true});
  assert.equal(r.status,'allowed');
  assert.deepEqual(r.pending.map(p=>p.version),['20261211160000']);
  assert.equal(r.rollback.length,1);
  assert.match(r.rollback[0].rollback,/rollback\/20261211160000_.*\.rollback\.sql$/);
  assert.equal(r.permission.phase,'before');
});

test('strict mode refuses a plan without a privilege snapshot, with the wrong applier, or without a rollback file',()=>{
  const pending=[path.join(repo,T152)];
  refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:live(),pending,strict:true}),'T152_APPLIER_REFUSED');
  refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:live(),pending,strict:true,privileges:{...before,current_user:'authenticated'}}),'T152_APPLIER_REFUSED');
  refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:live(),pending,strict:true,privileges:{...before,can_create_in_public:false}}),'T152_APPLIER_REFUSED');
  refusal(()=>evaluate({manifest,projectRef:TEST_REF,snapshot:live(),pending,strict:true,privileges:before,rollbackDir:path.join(repo,'tests')}),'T152_ROLLBACK_MISSING');
  refusal(()=>evaluate({manifest,projectRef:'dvrjwsbfircyngjggdxx',snapshot:live(),pending,strict:true,privileges:before}),'T151_PROTECTED_TARGET');
  refusal(()=>evaluate({manifest,projectRef:'ygrvtndujbmeatexjdej',snapshot:live(),pending,strict:true,privileges:before}),'T151_PROTECTED_TARGET');
});

test('privilege regressions are refused after apply; RLS-off or unpinned SECURITY DEFINER are refused in any phase',()=>{
  assert.deepEqual(checkPrivileges(after,{phase:'after'}),{phase:'after',checked:true});
  refusal(()=>checkPrivileges(before,{phase:'after'}),'T152_PRIVILEGE_REGRESSION');
  refusal(()=>checkPrivileges({...after,public_exec_functions:['set_updated_at()']},{phase:'after'}),'T152_PRIVILEGE_REGRESSION');
  refusal(()=>checkPrivileges({...after,rls_off_tables:['service_requests']},{phase:'after'}),'T152_PRIVILEGE_REGRESSION');
  refusal(()=>checkPrivileges({...before,secdef_without_search_path:['public.x()']},{phase:'before'}),'T152_APPLIER_REFUSED');
  refusal(()=>checkPrivileges(null,{phase:'before'}),'T152_PRIVILEGES_UNREADABLE');
});

test('post-apply verification: exactly manifest + planned file, nothing else changed',()=>{
  const planned=[{version:'20261211160000',file:T152}];
  const applied=[...live(),{version:'20261211160000',name:'t152_revoke_app_role_table_maintenance_privileges',md5:'x'}];
  assert.equal(verifyAfter(manifest,applied,planned).status,'verified');
  refusal(()=>verifyAfter(manifest,live(),planned),'T152_APPLY_UNVERIFIED');
  refusal(()=>verifyAfter(manifest,[...applied.slice(0,-1),{...applied.at(-1),name:'renamed'}],planned),'T152_APPLY_UNVERIFIED');
  refusal(()=>verifyAfter(manifest,[...applied,{version:'20261211170000',name:'manual',md5:'y'}],planned),'T151_HISTORY_DRIFT');
  refusal(()=>verifyAfter(manifest,applied.map((r,i)=>i===3?{...r,md5:'0'}:r),planned),'T151_HISTORY_DRIFT');
});

test('approved TEST apply is recorded byte-exactly and the guard now refuses to re-run it',()=>{
  assert.equal(manifest.history.length,14);
  assert.equal(manifest.history.at(-1).version,'20261211150000');
  const rec=atT152.history.at(-1);
  assert.equal(atT152.history.length,15);
  assert.equal(current.history[14].version,T152_VERSION);
  assert.deepEqual([rec.version,rec.name,rec.statements,rec.repo_migration],
    [T152_VERSION,'t152_revoke_app_role_table_maintenance_privileges',1,T152]);
  const md5=s=>crypto.createHash('md5').update(s).digest('hex');
  const st=JSON.parse(fs.readFileSync(path.join(repo,'supabase/hosted-test',rec.file),'utf8'));
  // Git may check the file out with CRLF (core.autocrlf); TEST stores the LF bytes that were applied.
  assert.deepEqual(st,[fs.readFileSync(path.join(repo,T152),'utf8').replace(/\r\n/g,'\n')]);
  assert.equal(md5(st.join('\n;\n')),rec.md5_statements);
  const liveNow=atT152.history.map(e=>({version:e.version,name:e.name,md5:e.md5_statements}));
  refusal(()=>evaluate({manifest:atT152,projectRef:TEST_REF,snapshot:liveNow,pending:[path.join(repo,T152)],privileges:after,strict:true}),'T151_ALREADY_APPLIED');
  const r=evaluate({manifest:atT152,projectRef:TEST_REF,linkedRef:TEST_REF,snapshot:liveNow,privileges:after,strict:true});
  assert.equal(r.history_head,T152_VERSION); assert.deepEqual(r.pending,[]);
  // The pre-apply snapshot no longer matches the live manifest.
  refusal(()=>evaluate({manifest:atT152,projectRef:TEST_REF,snapshot:live()}),'T151_HISTORY_DRIFT');
});

test('the rollback file is target-guarded, transactional and exactly mirrors the revoke',()=>{
  const [plan]=rollbackPlan([{version:'20261211160000',file:T152}]);
  const sql=fs.readFileSync(path.join(repo,plan.rollback),'utf8');
  assert.match(sql,/T152_ROLLBACK_REFUSED: 20261211160000 is not applied/);
  assert.match(sql,/t104_hosted_bootstrap_t100_t103_v2/);
  assert.match(sql,/^begin;$/m); assert.match(sql,/^commit;$/m);
  assert.equal((sql.match(/public\.[a-z_]+,?\s/g)??[]).filter(s=>!/set_updated_at/.test(s)).length,25);
  const mig=fs.readFileSync(path.join(repo,T152),'utf8');
  assert.match(mig,/revoke truncate, references, trigger, maintain on table %s from anon, authenticated/);
  assert.match(mig,/revoke execute on function public\.set_updated_at\(\) from public, anon, authenticated/);
  assert.doesNotMatch(mig.replace(/--.*$/gm,''),/\b(grant|drop|delete|update|insert|alter\s+table|create\s+policy|security\s+definer)\b/i);
  assert.match(mig,/raise exception 'T152 permission fix incomplete/);
});
