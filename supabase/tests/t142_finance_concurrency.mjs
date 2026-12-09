// Real two-connection T142 races. Disposable, network-isolated audit container only.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {promisify} from 'node:util';

const run=promisify(execFile);
const container=process.argv[2];
assert.equal(container,'hizmetpey-t142-audit-supabase-20261209','disposable T142 audit container only');
const base=['exec',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d','t142_audit'];
async function sql(source){
  const {stdout}=await run('docker',[...base,'-c',source],{maxBuffer:4*1024*1024});
  return stdout.trim();
}
async function outcome(source){
  try{return {ok:true,value:await sql(source)};}catch(error){return {ok:false,error:String(error.stderr||error.message)};}
}

assert.equal(await sql('select current_database()'),'t142_audit');
const fixtureSource=await readFile(new URL('./t142_finance_cron_integration.sql',import.meta.url),'utf8');
const prefix=fixtureSource.split("select pg_temp.t142_make_fixture('accepted-success',true);")[0]
  .replace(/^\\set ON_ERROR_STOP on\r?\n/,'');
const accepted=`race-accepted-${randomUUID()}`;
const rejected=`race-rejected-${randomUUID()}`;
const evidence=randomUUID();
const setup=`${prefix}
select pg_temp.t142_make_fixture('${accepted}',true);
select pg_temp.t142_make_fixture('${rejected}',false);
do $setup$ declare f t142_fixture%rowtype;s jsonb;op text;r uuid;begin
 select*into f from t142_fixture where label='${accepted}';s:=pg_temp.t142_start_initial(f.label,'succeeded',true);
 op:=s->>'operationId';r:=(s->>'reservation')::uuid;
 perform public.finance_apply_iyzico_operation(f.initial_intent_id,op);
 if public.t142_record_additional_finance_result(f.case_id,r,op,'succeeded')<>'awaiting_additional_authorization'then raise exception 'race setup failed';end if;
end$setup$;
insert into public.service_case_evidence(id,uploader_user_id,evidence_kind,storage_path,original_file_name,mime_type,byte_size,additional_cost_request_id)
select '${evidence}',customer_id,'document','stage10/'||customer_id::text||'/t142-race.pdf','t142-race.pdf','application/pdf',100,cost_id
from t142_fixture where label='${rejected}';
update public.t142_additional_cost_cases c set admin_deadline=clock_timestamp()-interval'1 second'
from t142_fixture f where f.label='${rejected}'and c.id=f.case_id;
select jsonb_build_object('accepted',(select to_jsonb(f)from t142_fixture f where label='${accepted}'),
 'rejected',(select to_jsonb(f)from t142_fixture f where label='${rejected}'));
commit;`;
const setupLines=(await sql(setup)).split(/\r?\n/).filter(Boolean);
const ids=JSON.parse(setupLines.at(-1));

const operationA=`t142-race-${randomUUID()}`;
const operationB=`t142-race-${randomUUID()}`;
const claim=operation=>`select public.finance_iyzico_claim_operation(
 '${ids.accepted.additional_intent_id}','${ids.accepted.request_id}','${ids.accepted.customer_id}','${ids.accepted.job_id}',
 'authorize','${operation}','${operation}','${operation}',repeat('e',64),500,'TRY','${ids.accepted.request_id}',null,null,null)::text`;
const authorizationRace=await Promise.all([outcome(claim(operationA)),outcome(claim(operationB))]);
assert.equal(authorizationRace.filter(x=>x.ok).length,1,'only one distinct additional authorization may reserve the provider call');
assert.match(authorizationRace.find(x=>!x.ok).error,/additional authorization already reserved/);
assert.equal(await sql(`select count(*)from public.finance_iyzico_operations where intent_id='${ids.accepted.additional_intent_id}'and operation='authorize'`),'1');

const decide=key=>`select public.t142_admin_decide_rejected_cost('${ids.rejected.case_id}','${ids.rejected.admin_id}',
 'partial_capture',100,'T142 concurrent late decision must lose to automatic timeout.',array['${evidence}'::uuid],'${key}')::text`;
const deadlineRace=await Promise.all([outcome(decide(`late-a-${randomUUID()}`)),outcome(decide(`late-b-${randomUUID()}`))]);
assert.equal(deadlineRace.filter(x=>x.ok).length,2,'both late retries return the same customer-safe outcome');
for(const result of deadlineRace)assert.equal(JSON.parse(result.value).timedOut,true);
assert.equal(await sql(`select count(*)from public.t142_additional_cost_admin_decisions where case_id='${ids.rejected.case_id}'and decision='automatic_void'`),'1');
assert.equal(await sql(`select state from public.t142_additional_cost_cases where id='${ids.rejected.case_id}'`),'pending_initial_cancel');

console.log('PASS: concurrent additional authorization has one provider reservation');
console.log('PASS: concurrent late admin decisions produce one automatic void');
