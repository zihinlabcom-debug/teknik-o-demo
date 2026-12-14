// T149 / B6 — a verified full refund must close the service; everything else stays paused.
// Static checks always run. Database checks run only against the isolated local T144/T145
// PostgreSQL container (never a hosted database). Every database case runs inside a sub-block
// whose closing RAISE rolls it back, and the outer transaction is rolled back as well.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {T154_CONTAINER,useT154Target,assertT154Target} from './t154-finance-target.mjs';

const dir=new URL('../supabase/migrations/',import.meta.url);
const T149='20261211150000_t149_full_refund_terminal_close.sql';
const sql=readFileSync(new URL(T149,dir),'utf8').replace(/\r\n/g,'\n');
const guard=sql.slice(sql.indexOf('create or replace function t100_private.t142_guard_rejected_cost_work'),sql.lastIndexOf('revoke all on function t100_private.t142_guard'));
const helper=sql.slice(sql.indexOf('create or replace function t100_private.t149_full_refund_close_verified'),sql.indexOf('revoke all on function t100_private.t149'));

test('B6 migration is forward-only and ordered after T147/T148',()=>{
  const files=readdirSync(dir).filter(f=>f.endsWith('.sql')).sort();
  assert.ok(files.indexOf(T149)>files.indexOf('20261211120000_t148_refund_context_direct_charge.sql'));
});

test('B6 guard keeps the T143 pause rule unchanged and only adds the terminal-close transitions',()=>{
  assert.match(guard,/c\.decision='rejected'and c\.state in\('admin_review','pending_initial_cancel','pending_partial_capture','unknown','requires_review'\)/);
  assert.match(guard,/c\.decision='accepted'and\(c\.state<>'ready_to_continue'or not t100_private\.t143_case_ready\(c\.id\)\)\)\)\s*then raise exception 'T143 additional cost finance pauses service progress'/);
  // (1) job cancel; nested IFs because PL/pgSQL does not short-circuit
  assert.match(guard,/if tg_table_name='service_jobs' and tg_op='UPDATE' then\s*if old\.status in\('assigned','in_progress'\) and new\.status='cancelled' then\s*if t100_private\.t149_full_refund_close_verified\(new\.id,new\.service_request_id\)/);
  // (2) its cascade: only voided_at changes on the completion report of an already cancelled job
  assert.match(guard,/if tg_table_name='t100_completion_reports' and tg_op='UPDATE' then\s*if old\.voided_at is null and new\.voided_at is not null\s*and \(to_jsonb\(new\)-'voided_at'\)=\(to_jsonb\(old\)-'voided_at'\) then\s*if exists\(select 1 from public\.service_jobs j where j\.id=new\.job_id and j\.status='cancelled'\)\s*and t100_private\.t149_full_refund_close_verified\(new\.job_id,new\.service_request_id\)/);
  assert.equal((guard.match(/return new;/g)??[]).length,3,'two early returns besides the original one');
  assert.match(guard,/security definer\s+set search_path = ''/);
});

test('B6 exception requires a verified refund finalization, full return and no open provider outcome',()=>{
  for(const rule of [/f\.action='refund' and f\.state='verified'/,/p\.state<>'verified'/,
    /i\.status='refunded' and i\.captured_amount>0 and i\.refunded_amount=i\.captured_amount/,
    /i\.status in\('voided','cancelled','authorization_failed'\) and i\.captured_amount=i\.refunded_amount/,
    /o\.state in\('in_flight','unknown'\)/,/f\.job_id=p_job_id/])assert.match(helper,rule);
  assert.match(helper,/stable\s+security definer\s+set search_path = ''/);
  assert.match(sql,/revoke all on function t100_private\.t149_full_refund_close_verified\(uuid,uuid\) from public, anon, authenticated, service_role;/);
});

// ---------------------------------------------------------------- local database (rolled back)
const DOCKER=process.env.T145_DOCKER??'D:\\DockerDesktop-T111\\app\\resources\\bin\\docker.exe';
const CONTAINER=useT154Target?T154_CONTAINER:'hizmetpey-t145-final-20261210';
if(useT154Target)assertT154Target(DOCKER);
function psql(script){
  return execFileSync(DOCKER,['exec','-i',CONTAINER,'psql','-X','-q','-At','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d','postgres'],
    {input:script,encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:120000}).replace(/\r/g,'').trim();
}
let dbReady=false;
try{dbReady=psql('select 1')==='1';}catch{}

// Fixture: a multi-payment refund finalization whose initial and additional intents are both
// refunded by signed refunds, but whose last T103 part is stuck 'unknown' (the B6 symptom left
// by T146/T16 runs before the fix). The cases re-run the durable close on that evidence.
const CASES=String.raw`
begin;
create temp table t149_r(name text,outcome text) on commit drop;
do $t$
declare f record; r text; n_ev bigint; n_tx bigint; n_led bigint; v text; u record;
begin
  select f0.id,f0.service_request_id req,f0.job_id job,ai.id add_intent,ii.id init_intent into f
  from public.t100_finalizations f0
  join public.t142_additional_cost_cases c on c.service_request_id=f0.service_request_id and c.decision='accepted'
  join public.finance_payment_intents ai on ai.id=c.additional_intent_id and ai.status='refunded' and ai.refunded_amount=ai.captured_amount
  join public.finance_payment_intents ii on ii.id=c.initial_intent_id and ii.status='refunded' and ii.refunded_amount=ii.captured_amount
  join public.service_jobs j on j.id=f0.job_id and j.status in('assigned','in_progress')
  where f0.action='refund' and f0.multi_payment and f0.state='unknown'
    and exists(select 1 from public.t103_finance_parts p where p.finalization_id=f0.id and p.state='unknown')
    and not exists(select 1 from public.t103_finance_parts p where p.finalization_id=f0.id and p.state not in('unknown','verified'))
    and not exists(select 1 from public.finance_iyzico_operations o where o.intent_id in(ai.id,ii.id) and o.state in('in_flight','unknown'))
  order by f0.created_at desc limit 1;
  if f.id is null then insert into t149_r values('fixture','missing');return;end if;
  select u0.c_id case_id,u0.job_id,u0.status into u from (
    select c.id c_id,j.id job_id,j.status from public.t142_additional_cost_cases c join public.service_jobs j on j.id=c.job_id
    where c.decision='accepted' and not t100_private.t143_case_ready(c.id) and j.status='assigned'
      and not exists(select 1 from public.finance_payment_intents i where i.service_request_id=j.service_request_id and i.status in('refunded','partially_refunded'))
    limit 1) u0;

  -- A. full refund: the durable close now verifies the finalization and cancels job + request
  begin
    update public.t103_finance_parts set state='verified',verified_at=clock_timestamp() where finalization_id=f.id and state='unknown';
    select count(*) into n_ev from public.operational_events where service_request_id=f.req;
    select count(*) into n_tx from public.finance_transactions where service_request_id=f.req;
    select count(*) into n_led from public.finance_ledger_entries where service_request_id=f.req;
    r:=t100_private.t103_refresh_parent(f.id);
    select r||'|fin='||(select state from public.t100_finalizations where id=f.id)
      ||'|job='||(select status from public.service_jobs where id=f.job)
      ||'|req='||(select status from public.service_requests where id=f.req)
      ||'|t149_event='||(select count(*) from public.operational_events where service_request_id=f.req and event_type='finance.t149_full_refund_close')
      ||'|report_open='||(select count(*) from public.t100_completion_reports where job_id=f.job and voided_at is null)
      ||'|verified_event='||(select count(*) from public.operational_events where service_request_id=f.req and event_type='finance.t100_verified')
      ||'|tx_delta='||((select count(*) from public.finance_transactions where service_request_id=f.req)-n_tx)
      ||'|ledger_delta='||((select count(*) from public.finance_ledger_entries where service_request_id=f.req)-n_led) into v;
    -- E. replay of the same close: no second commit, no new transaction/ledger rows, no new events
    select count(*) into n_ev from public.operational_events where service_request_id=f.req;
    r:=t100_private.t103_refresh_parent(f.id);
    perform t100_private.commit_verified_finalization(f.id);
    v:=v||'#replay='||r||'|events_delta='||((select count(*) from public.operational_events where service_request_id=f.req)-n_ev)
      ||'|tx_delta='||((select count(*) from public.finance_transactions where service_request_id=f.req)-n_tx)
      ||'|ledger_delta='||((select count(*) from public.finance_ledger_entries where service_request_id=f.req)-n_led);
    raise exception 'T149CASE:%',v;
  exception when others then insert into t149_r values('full_refund',replace(sqlerrm,'T149CASE:',''));end;

  -- B. incomplete refund: additional intent still holds captured money
  begin
    set local session_replication_role=replica;
    update public.finance_payment_intents set refunded_amount=0,status='captured' where id=f.add_intent;
    set local session_replication_role=origin;
    update public.t103_finance_parts set state='verified',verified_at=clock_timestamp() where finalization_id=f.id and state='unknown';
    r:=t100_private.t103_refresh_parent(f.id);
    raise exception 'T149CASE:closed:%',r;
  exception when others then insert into t149_r values('incomplete_refund',replace(sqlerrm,'T149CASE:',''));end;
  begin
    set local session_replication_role=replica;
    update public.finance_payment_intents set refunded_amount=0,status='captured' where id=f.add_intent;
    update public.t100_finalizations set state='verified',verified_at=clock_timestamp() where id=f.id;
    update public.t103_finance_parts set state='verified',verified_at=coalesce(verified_at,clock_timestamp()) where finalization_id=f.id;
    set local session_replication_role=origin;
    update public.service_jobs set status='cancelled',cancelled_at=clock_timestamp() where id=f.job;
    raise exception 'T149CASE:closed';
  exception when others then insert into t149_r values('incomplete_refund_direct_cancel',replace(sqlerrm,'T149CASE:',''));end;

  -- C. unknown provider outcome: the part stays unknown -> the finalization is not verified
  begin
    update public.service_jobs set status='cancelled',cancelled_at=clock_timestamp() where id=f.job;
    raise exception 'T149CASE:closed';
  exception when others then insert into t149_r values('unknown_part_direct_cancel',replace(sqlerrm,'T149CASE:',''));end;
  begin
    set local session_replication_role=replica;
    update public.t100_finalizations set state='verified',verified_at=clock_timestamp() where id=f.id;
    update public.t103_finance_parts set state='verified',verified_at=coalesce(verified_at,clock_timestamp()) where finalization_id=f.id;
    update public.finance_iyzico_operations set state='unknown',claim_token=null
     where id=(select id from public.finance_iyzico_operations where intent_id=f.add_intent and operation='refund' and state='succeeded' limit 1);
    set local session_replication_role=origin;
    update public.service_jobs set status='cancelled',cancelled_at=clock_timestamp() where id=f.job;
    raise exception 'T149CASE:closed';
  exception when others then insert into t149_r values('unknown_refund_operation',replace(sqlerrm,'T149CASE:',''));end;

  -- D. normal progress stays paused: after the full refund only 'cancelled' is allowed ...
  begin
    update public.t103_finance_parts set state='verified',verified_at=clock_timestamp() where finalization_id=f.id and state='unknown';
    set local session_replication_role=replica;
    update public.t100_finalizations set state='verified',verified_at=clock_timestamp() where id=f.id;
    set local session_replication_role=origin;
    update public.service_jobs set status='completed',started_at=coalesce(started_at,clock_timestamp()-interval '1 hour'),completed_at=clock_timestamp() where id=f.job;
    raise exception 'T149CASE:progressed';
  exception when others then insert into t149_r values('refunded_job_cannot_complete',replace(sqlerrm,'T149CASE:',''));end;
  -- completion report path: voiding is only allowed as the cascade of the verified close
  begin
    update public.t103_finance_parts set state='verified',verified_at=clock_timestamp() where finalization_id=f.id and state='unknown';
    set local session_replication_role=replica;
    update public.t100_finalizations set state='verified',verified_at=clock_timestamp() where id=f.id;
    set local session_replication_role=origin;
    update public.t100_completion_reports set voided_at=clock_timestamp() where job_id=f.job and voided_at is null;
    raise exception 'T149CASE:voided:%',(select count(*) from public.t100_completion_reports where job_id=f.job and voided_at is not null);
  exception when others then insert into t149_r values('report_void_job_not_cancelled',replace(sqlerrm,'T149CASE:',''));end;
  begin
    update public.t103_finance_parts set state='verified',verified_at=clock_timestamp() where finalization_id=f.id and state='unknown';
    set local session_replication_role=replica;
    update public.t100_finalizations set state='verified',verified_at=clock_timestamp() where id=f.id;
    update public.service_jobs set status='cancelled',cancelled_at=clock_timestamp() where id=f.job;
    set local session_replication_role=origin;
    update public.t100_completion_reports set voided_at=clock_timestamp(),prepare_attempts=prepare_attempts+1 where job_id=f.job and voided_at is null;
    raise exception 'T149CASE:changed:%',(select count(*) from public.t100_completion_reports where job_id=f.job and voided_at is not null);
  exception when others then insert into t149_r values('report_void_with_other_change',replace(sqlerrm,'T149CASE:',''));end;
  -- ... and an accepted additional cost without payment security still pauses progress
  if u.job_id is null then insert into t149_r values('unpaid_accepted_progress','no_fixture');
  else begin
    update public.service_jobs set status='in_progress' where id=u.job_id;
    raise exception 'T149CASE:progressed';
  exception when others then insert into t149_r values('unpaid_accepted_progress',replace(sqlerrm,'T149CASE:',''));end;
  begin
    update public.service_jobs set status='cancelled',cancelled_at=clock_timestamp() where id=u.job_id;
    raise exception 'T149CASE:closed';
  exception when others then insert into t149_r values('unpaid_accepted_cancel_without_refund',replace(sqlerrm,'T149CASE:',''));end;
  end if;

  -- F. client roles can neither evaluate the exception nor drive the durable close
  begin
    set local role authenticated;
    perform t100_private.t149_full_refund_close_verified(f.job,f.req);
    raise exception 'T149CASE:executed';
  exception when others then insert into t149_r values('authenticated_helper',replace(sqlerrm,'T149CASE:',''));end;
  begin
    set local role anon;
    perform t100_private.t103_refresh_parent(f.id);
    raise exception 'T149CASE:executed';
  exception when others then insert into t149_r values('anon_refresh_parent',replace(sqlerrm,'T149CASE:',''));end;
  begin
    set local role authenticated;
    perform public.t103_record_part_result(gen_random_uuid(),gen_random_uuid(),'x','succeeded');
    raise exception 'T149CASE:executed';
  exception when others then insert into t149_r values('authenticated_record_part',replace(sqlerrm,'T149CASE:',''));end;
end
$t$;
select coalesce(json_object_agg(name,outcome),'{}') from t149_r;
rollback;
`;

let results=null;
function run(){
  if(results)return results;
  results=JSON.parse(psql(CASES).split('\n').filter(Boolean)[0]);
  if(process.env.T149_PRINT)console.log(JSON.stringify(results));
  return results;
}
const PAUSE=/T143 additional cost finance pauses service progress/;
const BLOCKED=/T143 additional cost finance pauses service progress|T100 financial resolution reserved|Two verified T143 captures|T100 full return|T103 full return incomplete|T100 customer completion decision required/;
const dbTest=(name,fn)=>test(name,{skip:!dbReady&&'isolated local container not available'},t=>{
  const r=run();if(r.fixture==='missing')return t.skip('no stuck full-refund fixture (run the T146 T16 scenario on the pre-T149 schema first)');
  fn(r,t);
});

dbTest('A. full refund: finalization verified, job and request cancelled, no money movement',r=>{
  const [first,replay]=r.full_refund.split('#');
  assert.equal(first,'verified|fin=verified|job=cancelled|req=cancelled|t149_event=1|report_open=0|verified_event=1|tx_delta=0|ledger_delta=0');
  assert.equal(replay,'replay=verified|events_delta=0|tx_delta=0|ledger_delta=0','E. replaying the close is a no-op');
});
dbTest('B. incomplete refund: the service is not closed',r=>{
  assert.match(r.incomplete_refund,/T100 full return not verified|T103|financial|pauses service progress/);
  assert.doesNotMatch(r.incomplete_refund,/^closed/);
  assert.match(r.incomplete_refund_direct_cancel,PAUSE);
});
dbTest('C. unknown provider outcome: no terminal close',r=>{
  assert.match(r.unknown_part_direct_cancel,BLOCKED);
  assert.match(r.unknown_refund_operation,PAUSE);
});
dbTest('D. normal progress stays paused',(r,t)=>{
  assert.match(r.refunded_job_cannot_complete,BLOCKED);
  if(r.unpaid_accepted_progress==='no_fixture')return t.diagnostic('no unpaid accepted-cost job fixture');
  assert.match(r.unpaid_accepted_progress,BLOCKED);
  assert.match(r.unpaid_accepted_cancel_without_refund,PAUSE);
});
dbTest('D2. completion report can only be voided as the cascade of the verified close',r=>{
  assert.match(r.report_void_job_not_cancelled,PAUSE);
  assert.match(r.report_void_with_other_change,PAUSE);
});
dbTest('F. client roles cannot evaluate or drive the close',r=>{
  for(const k of ['authenticated_helper','anon_refresh_parent','authenticated_record_part'])
    assert.match(r[k],/permission denied/,`${k}: ${r[k]}`);
});
