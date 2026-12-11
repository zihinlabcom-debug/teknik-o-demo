#!/usr/bin/env node
// T151 — builds the single-transaction kombi reference-data package for the Hosted TEST line.
//
// Inputs (all pinned by SHA-256 in manifest.json; LF-normalised content is hashed):
//   * source/vaillant_v1_raw_1422.csv   – the 1,422 Vaillant raw rows that existed in the original
//                                          project before 20260926000001 (never committed as SQL);
//   * supabase/migrations/20260927000010 … 20260928000036 at git HEAD – the committed kombi seeds.
// Output: output/t151/t151_kombi_reference_data.sql (+ .sha256). The output directory is git-ignored.
//
// The package never changes schema objects, never touches non-kombi tables, and is all-or-nothing:
//   preflight (fail closed) → raw Vaillant rows → committed seed files verbatim → postflight fingerprint.
// Only two mechanical changes are made to the seed files: their own BEGIN;/COMMIT; lines are removed
// (one outer transaction), and temp tables they create are dropped after each file (ON COMMIT DROP
// would otherwise collide inside one transaction).
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process'; import {fileURLToPath} from 'node:url';

const here=path.dirname(fileURLToPath(import.meta.url));
const repo=path.resolve(here,'../../..');
const manifest=JSON.parse(fs.readFileSync(path.join(here,'manifest.json'),'utf8'));
const lf=s=>s.replace(/\r\n/g,'\n');
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const fail=m=>{console.error(`t151_build_refused: ${m}`);process.exit(2);};

export function parseCsv(text){
  // RFC4180 with COPY ... CSV semantics: an unquoted empty field is NULL, a quoted "" is ''.
  const rows=[];let row=[],field='',quoted=false,inQ=false,i=0;
  const push=()=>{row.push(field===''&&!quoted?null:field);field='';quoted=false;};
  for(;i<text.length;i++){const c=text[i];
    if(inQ){ if(c==='"'){ if(text[i+1]==='"'){field+='"';i++;} else inQ=false; } else field+=c; continue; }
    if(c==='"'){inQ=true;quoted=true;continue;}
    if(c===','){push();continue;}
    if(c==='\n'){push();rows.push(row);row=[];continue;}
    field+=c;}
  if(field!==''||quoted||row.length){push();rows.push(row);}
  if(inQ) throw new Error('unterminated quoted field');
  return rows;
}
const lit=v=>v===null?'NULL':`'${v.replace(/'/g,"''")}'`;

// Target identity guard shared by the package and its rollback: the Hosted TEST migration history must match the
// manifest exactly (Production and old Staging never carry the T104 bootstrap record).
function targetCheck(){
  const hist=manifest.target.expected_history.map(h=>`('${h.version}','${h.name}','${h.md5}')`).join(',\n  ');
  return `  -- Target identity: the Hosted TEST migration history must match exactly (Production/old Staging never carry T104).
  if to_regclass('supabase_migrations.schema_migrations') is null then raise exception 'T151_TARGET_REFUSED: no migration history';end if;
  select string_agg(e.version,',') into v_missing from (values
  ${hist}) e(version,name,md5)
  where not exists(select 1 from supabase_migrations.schema_migrations m where m.version=e.version and m.name=e.name
                   and md5(array_to_string(m.statements,E'\\n;\\n'))=e.md5);
  if v_missing is not null then raise exception 'T151_TARGET_REFUSED: migration history differs at %',v_missing;end if;
  if exists(select 1 from supabase_migrations.schema_migrations m where m.version not in (${manifest.target.expected_history.map(h=>`'${h.version}'`).join(',')})) then
    raise exception 'T151_TARGET_REFUSED: unexpected migration history entries';end if;`;
}

export function build(){
  // 1. Raw CSV.
  const csvPath=path.join(here,manifest.raw.file);
  const csv=lf(fs.readFileSync(csvPath,'utf8')).replace(/^﻿/,'');
  if(sha(csv)!==manifest.raw.sha256_lf) fail(`raw CSV hash ${sha(csv)} != manifest`);
  const rows=parseCsv(csv); const header=rows.shift();
  if(header.join(',')!==manifest.raw.columns.join(',')) fail('raw CSV header differs');
  if(rows.length!==manifest.raw.rows) fail(`raw CSV rows ${rows.length} != ${manifest.raw.rows}`);
  for(const r of rows) if(r.length!==header.length) fail('raw CSV row with wrong column count');
  // 2. Seed files at HEAD.
  const seeds=manifest.seeds.map(s=>{
    const body=lf(execFileSync('git',['-C',repo,'show',`HEAD:supabase/migrations/${s.file}`],{encoding:'utf8',maxBuffer:64<<20}));
    if(sha(body)!==s.sha256_lf) fail(`${s.file} hash ${sha(body)} != manifest`);
    const lines=body.split('\n');
    const b=lines.filter(l=>/^\s*begin\s*;\s*$/i.test(l)).length, c=lines.filter(l=>/^\s*commit\s*;\s*$/i.test(l)).length;
    if(b!==1||c!==1) fail(`${s.file} must contain exactly one BEGIN; and one COMMIT; line`);
    const temps=[...new Set([...body.matchAll(/create\s+temp(?:orary)?\s+table\s+(?:if\s+not\s+exists\s+)?(\w+)/gi)].map(m=>m[1].toLowerCase()))];
    return {...s,sql:lines.filter(l=>!/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n'),temps};
  });
  const fp=lf(fs.readFileSync(path.join(here,'fingerprint.sql'),'utf8')).replace(/--[^\n]*\n/g,'').trim().replace(/;\s*$/,'');
  const expected=JSON.stringify(manifest.expected_fingerprint);
  const empty=JSON.stringify(Object.fromEntries(Object.keys(manifest.expected_fingerprint).map(k=>[k,{rows:0,md5:'d41d8cd98f00b204e9800998ecf8427e'}])));
  const hist=manifest.target.expected_history.map(h=>`('${h.version}','${h.name}','${h.md5}')`).join(',\n  ');
  const out=[];
  out.push(`-- T151 KOMBI REFERENCE DATA PACKAGE ${manifest.package_version} — generated by build-package.mjs; do not edit by hand.
-- Target: Supabase TEST ${manifest.target.project_ref} only, after explicit founder approval. Data only: no schema, ACL or migration-history change.
-- Sources (sha256 of LF content): raw ${manifest.raw.file} ${manifest.raw.sha256_lf}
${seeds.map(s=>`--   ${s.file} ${s.sha256_lf}`).join('\n')}
begin;
set local lock_timeout='5s';
set local statement_timeout=0;
set local search_path=public,extensions;
lock table public.official_error_codes_raw,public.boiler_model_families,public.boiler_official_models,public.boiler_model_aliases,
  public.boiler_fault_candidates,public.boiler_diagnostic_questions,public.boiler_question_effects in exclusive mode;
do $t151_preflight$
declare v_fp jsonb; v_missing text;
begin
${targetCheck()}
  -- Schema contract the committed seeds rely on (the COPA fuel_type DDL in 20260928000032 must be a no-op).
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='boiler_model_families' and column_name='fuel_type')
     or not exists(select 1 from pg_constraint where conrelid='public.boiler_model_families'::regclass and conname='boiler_model_families_fuel_type_check') then
    raise exception 'T151_TARGET_REFUSED: boiler_model_families.fuel_type contract missing';end if;
  select (${fp}) into v_fp;
  if v_fp=${lit(expected)}::jsonb then raise exception 'T151_KOMBI_ALREADY_APPLIED: reference data already present; nothing changed';end if;
  if v_fp<>${lit(empty)}::jsonb then raise exception 'T151_KOMBI_PARTIAL_STATE: kombi tables are not empty and not the expected set: %',v_fp;end if;
end
$t151_preflight$;
-- Raw source rows that pre-dated the first migration (Vaillant, import_batch vaillant_v1).
insert into public.official_error_codes_raw(${manifest.raw.columns.join(',')}) values`);
  out.push(rows.map(r=>`(${r.map(lit).join(',')})`).join(',\n')+';');
  for(const s of seeds){
    out.push(`\n-- ===== ${s.file} (verbatim; own BEGIN/COMMIT removed) =====\n${s.sql}`);
    if(s.temps.length) out.push(`drop table if exists ${s.temps.map(t=>`pg_temp.${t}`).join(', ')};`);
  }
  out.push(`do $t151_postflight$
declare v_fp jsonb;
begin
  select (${fp}) into v_fp;
  if v_fp<>${lit(expected)}::jsonb then raise exception 'T151_KOMBI_POSTFLIGHT_MISMATCH: %',v_fp;end if;
  if exists(select 1 from public.boiler_fault_candidates c join public.official_error_codes_raw r on r.id=c.official_error_record_id
            join public.boiler_model_families f on f.id=c.family_id where r.error_code<>c.error_code or r.brand<>f.brand) then
    raise exception 'T151_KOMBI_POSTFLIGHT_MISMATCH: candidate/raw brand-code relation broken';end if;
end
$t151_postflight$;
commit;
`);
  return out.join('\n');
}

// Reverse package: removes exactly the reference data this package loads, and nothing else.
// Refuses unless the kombi tables hold precisely the expected set and no application row refers to it.
export function buildRollback(){
  const fp=lf(fs.readFileSync(path.join(here,'fingerprint.sql'),'utf8')).replace(/--[^\n]*\n/g,'').trim().replace(/;\s*$/,'');
  const expected=JSON.stringify(manifest.expected_fingerprint);
  const empty=JSON.stringify(Object.fromEntries(Object.keys(manifest.expected_fingerprint).map(k=>[k,{rows:0,md5:'d41d8cd98f00b204e9800998ecf8427e'}])));
  const refs=['boiler_diagnosis_sessions','boiler_diagnosis_candidates','boiler_diagnosis_answers','boiler_field_results','boiler_field_parts','boiler_followups','boiler_repair_pricing'];
  return `-- T151 KOMBI REFERENCE DATA ROLLBACK ${manifest.package_version} — generated by build-package.mjs; do not edit by hand.
-- Removes only the rows loaded by t151_kombi_reference_data.sql. Separate founder approval required.
begin;
set local lock_timeout='5s';
lock table public.official_error_codes_raw,public.boiler_model_families,public.boiler_official_models,public.boiler_model_aliases,
  public.boiler_fault_candidates,public.boiler_diagnostic_questions,public.boiler_question_effects,
  ${refs.map(t=>`public.${t}`).join(',')} in exclusive mode;
do $t151_rollback_pre$
declare v_fp jsonb; v_missing text;
begin
${targetCheck()}
  select (${fp}) into v_fp;
  if v_fp<>${lit(expected)}::jsonb then raise exception 'T151_ROLLBACK_REFUSED: kombi data differs from the package (changed after load?): %',v_fp;end if;
  if ${refs.map(t=>`exists(select 1 from public.${t})`).join('\n     or ')} then
    raise exception 'T151_ROLLBACK_REFUSED: application rows reference kombi data; review instead of deleting';end if;
end
$t151_rollback_pre$;
delete from public.boiler_question_effects;
delete from public.boiler_fault_candidates;
delete from public.boiler_diagnostic_questions;
delete from public.boiler_model_aliases;
delete from public.boiler_official_models;
delete from public.boiler_model_families;
delete from public.official_error_codes_raw;
do $t151_rollback_post$
declare v_fp jsonb;
begin
  select (${fp}) into v_fp;
  if v_fp<>${lit(empty)}::jsonb then raise exception 'T151_ROLLBACK_POSTFLIGHT_MISMATCH: %',v_fp;end if;
end
$t151_rollback_post$;
commit;
`;
}

// Separate, independently approvable package: Turkey cities/districts (20260926000003 verbatim; ON CONFLICT on
// plate_code / (city_id,name) makes it naturally idempotent). Existing rows such as the synthetic T106 city
// (plate_code NULL) are not touched; nothing is deleted.
export function buildLocations(){
  const L=manifest.locations;
  const body=lf(execFileSync('git',['-C',repo,'show',`HEAD:supabase/migrations/${L.file}`],{encoding:'utf8',maxBuffer:64<<20})).replace(/^﻿/,'');
  if(sha(body)!==L.sha256_lf) fail(`${L.file} hash ${sha(body)} != manifest`);
  if(/^\s*(begin|commit)\s*;\s*$/im.test(body)) fail(`${L.file} unexpectedly contains transaction control`);
  return `-- T151 TURKEY LOCATIONS PACKAGE ${manifest.package_version} — generated by build-package.mjs; do not edit by hand.
-- Source: supabase/migrations/${L.file} ${L.sha256_lf} (verbatim). Data only. Separate founder approval required.
begin;
set local lock_timeout='5s';
lock table public.cities,public.districts in share row exclusive mode;
do $t151_loc_pre$
declare v_missing text;
begin
${targetCheck()}
end
$t151_loc_pre$;
${body}
do $t151_loc_post$
begin
  if (select count(distinct plate_code) from public.cities where plate_code between 1 and 81)<>${L.cities}
     or (select count(*) from public.districts d join public.cities c on c.id=d.city_id where c.plate_code is not null)<>${L.districts} then
    raise exception 'T151_LOCATIONS_POSTFLIGHT_MISMATCH';end if;
end
$t151_loc_post$;
commit;
`;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const outDir=path.join(repo,'output','t151'); fs.mkdirSync(outDir,{recursive:true});
  for(const [name,sql] of [['t151_kombi_reference_data.sql',build()],['t151_kombi_reference_data_rollback.sql',buildRollback()],['t151_turkey_locations.sql',buildLocations()]]){
    const file=path.join(outDir,name);
    fs.writeFileSync(file,sql); fs.writeFileSync(file+'.sha256',`${sha(sql)}  ${name}\n`);
    console.log(`built ${file} bytes=${Buffer.byteLength(sql)} sha256=${sha(sql)}`);
  }
}
