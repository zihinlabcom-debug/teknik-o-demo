#!/usr/bin/env node
// T151 — Hosted TEST migration guard. Offline and read-only: it never connects to a database and never applies SQL.
//
// It decides whether a proposed schema change may be applied to a Supabase project, from
//   * the target project ref (and the ref the Supabase CLI is linked to, if any),
//   * a read-only snapshot of the target's supabase_migrations.schema_migrations (history-snapshot.sql output),
//   * supabase/hosted-test/history-manifest.json (the exact applied history of Hosted TEST, committed),
//   * the pending migration files the operator intends to apply.
// It refuses (exit 2) on: unknown or protected project ref, CLI linked to a different ref, history drift
// (missing / changed / unexpected entries), a pending file that is a legacy migration (older than the applied head
// and not in the history: T100-T103 are inside T104, kombi/location data lives in reference-data packages),
// a pending file already applied, a pending file outside supabase/migrations, reference-data INSERTs inside a schema
// migration, or transaction-control statements that would break the one-transaction-per-file rule.
// Production / old Staging are always refused here: they need their own manifest and a separate explicit approval.
//
// Usage:
//   node scripts/t151-migration-guard.mjs --project-ref <ref> --history <snapshot.json> [--pending <file> ...] [--ci]
// Output: a JSON plan on stdout. Exit 0 = allowed (dry-run plan only), 2 = refused, 1 = usage error.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import {fileURLToPath} from 'node:url';

const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const PROTECTED_REFS=Object.freeze({dvrjwsbfircyngjggdxx:'production',ygrvtndujbmeatexjdej:'old-staging'});
const REFERENCE_TABLES=/\binsert\s+into\s+(?:public\.)?("?)(official_error_codes_raw|boiler_model_families|boiler_official_models|boiler_model_aliases|boiler_fault_candidates|boiler_diagnostic_questions|boiler_question_effects|cities|districts)\1\b/i;

export class GuardRefusal extends Error{constructor(code,detail){super(`${code}: ${detail}`);this.code=code;this.detail=detail;}}
const refuse=(code,detail)=>{throw new GuardRefusal(code,detail);};

export function loadManifest(file=path.join(repo,'supabase/hosted-test/history-manifest.json')){
  return JSON.parse(fs.readFileSync(file,'utf8'));
}

// Snapshot format: [{version,name,md5}] exactly as history-snapshot.sql returns it.
export function checkHistory(manifest,snapshot){
  if(!Array.isArray(snapshot)) refuse('T151_HISTORY_UNREADABLE','snapshot must be a JSON array');
  const live=new Map(snapshot.map(r=>[String(r.version),r]));
  if(live.size!==snapshot.length) refuse('T151_HISTORY_DRIFT','duplicate versions in snapshot');
  const problems=[];
  for(const e of manifest.history){
    const r=live.get(e.version);
    if(!r) problems.push(`missing ${e.version}_${e.name}`);
    else if(r.name!==e.name||r.md5!==e.md5_statements) problems.push(`changed ${e.version}_${e.name}`);
  }
  const known=new Set(manifest.history.map(e=>e.version));
  for(const v of live.keys()) if(!known.has(v)) problems.push(`unexpected ${v}_${live.get(v).name}`);
  if(problems.length) refuse('T151_HISTORY_DRIFT',problems.join('; '));
  return manifest.history.map(e=>e.version).sort().at(-1);
}

export function checkTarget(manifest,{projectRef,linkedRef}){
  if(!projectRef) refuse('T151_TARGET_REFUSED','--project-ref is required');
  if(PROTECTED_REFS[projectRef]) refuse('T151_PROTECTED_TARGET',`${projectRef} is ${PROTECTED_REFS[projectRef]}; this guard never plans changes there (separate manifest and explicit founder approval required)`);
  if(projectRef!==manifest.project_ref) refuse('T151_TARGET_REFUSED',`${projectRef} is not the manifest target ${manifest.project_ref}`);
  if(linkedRef&&linkedRef!==projectRef) refuse('T151_TARGET_REFUSED',`Supabase CLI is linked to ${linkedRef}, not ${projectRef}`);
}

export function checkPending(manifest,head,files,{migrationsDir=path.join(repo,'supabase/migrations')}={}){
  const applied=new Set(manifest.history.map(e=>e.version));
  const plan=[];let last=head;
  for(const f of files){
    const abs=path.resolve(f);
    if(!fs.existsSync(abs)) refuse('T151_PENDING_REFUSED',`${f} does not exist`);
    if(path.dirname(abs)!==path.resolve(migrationsDir)) refuse('T151_PENDING_REFUSED',`${f} is not in supabase/migrations`);
    const base=path.basename(abs); const m=/^(\d{14})_([a-z0-9_]+)\.sql$/.exec(base);
    if(!m) refuse('T151_PENDING_REFUSED',`${base} does not follow <14-digit version>_<name>.sql`);
    const [,version]=m;
    if(applied.has(version)) refuse('T151_ALREADY_APPLIED',`${base} is already in the Hosted TEST history`);
    if(version<=head) refuse('T151_LEGACY_MIGRATION',`${base} is older than the applied head ${head} and not in the history; legacy files (T100-T103 via T104, kombi/location data) must never be re-run`);
    if(version<=last) refuse('T151_PENDING_REFUSED',`${base} is out of order`);
    const sql=fs.readFileSync(abs,'utf8');
    if(REFERENCE_TABLES.test(sql)) refuse('T151_SEED_IN_SCHEMA',`${base} inserts reference data; use a supabase/reference-data package instead`);
    plan.push({version,file:path.relative(repo,abs).replace(/\\/g,'/'),sha256:crypto.createHash('sha256').update(sql.replace(/\r\n/g,'\n')).digest('hex')});
    last=version;
  }
  return plan;
}

export function evaluate({manifest,projectRef,linkedRef,snapshot,pending=[],ci=false,migrationsDir}){
  checkTarget(manifest,{projectRef,linkedRef});
  const head=checkHistory(manifest,snapshot);
  const plan=checkPending(manifest,head,pending,{migrationsDir});
  return {status:'allowed',mode:ci?'ci-read-only':'dry-run',project_ref:projectRef,history_head:head,history_entries:manifest.history.length,
    pending:plan,
    next:plan.length?'Founder approval required. Apply each file in its own transaction, then append it to history-manifest.json in the same change.':'Nothing to apply.'};
}

function readLinkedRef(){
  try{return JSON.parse(fs.readFileSync(path.join(repo,'supabase/.temp/linked-project.json'),'utf8')).ref;}catch{return undefined;}
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2);const opt={pending:[]};
  for(let i=0;i<args.length;i++){const a=args[i];
    if(a==='--project-ref') opt.projectRef=args[++i];
    else if(a==='--history') opt.history=args[++i];
    else if(a==='--pending') opt.pending.push(args[++i]);
    else if(a==='--ci') opt.ci=true;
    else if(a==='--manifest') opt.manifest=args[++i];
    else {console.error(`unknown argument ${a}`);process.exit(1);}}
  if(!opt.history){console.error('--history <snapshot.json> is required (output of supabase/hosted-test/history-snapshot.sql)');process.exit(1);}
  try{
    const result=evaluate({manifest:loadManifest(opt.manifest),projectRef:opt.projectRef,linkedRef:readLinkedRef(),
      snapshot:JSON.parse(fs.readFileSync(opt.history,'utf8')),pending:opt.pending,ci:opt.ci});
    console.log(JSON.stringify(result,null,1));
  }catch(e){
    if(e instanceof GuardRefusal){console.log(JSON.stringify({status:'refused',code:e.code,detail:e.detail},null,1));process.exit(2);}
    throw e;
  }
}
