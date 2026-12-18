// T154 G12 §4.3: current-schema equivalents of the six T149 DB checks, on a MULTI-PAYMENT full refund
// (initial PRE_AUTH captured + additional-cost direct charge). The T149 suite needed a stuck legacy fixture that
// cannot be produced on today's schema; here the same state is built from the product functions instead:
// T143 fixture (accept, appointment, extra cost approved+accepted, initial capture, direct charge) -> technician
// completion report -> admin_refund finalization + t103 parts -> per-part refund through the provider journal
// (claim -> finalize -> apply -> record_part_result). Only the finalization row itself is inserted as test setup
// (the T111 admin decision needs complaint evidence that is out of scope); every guard under test is real code.
// Usage: node supabase/tests/t154-g12-t149-equiv.mjs hizmetpey-t151-g7-08N
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
const c=process.argv[2];
assert.match(c,/^hizmetpey-t151-g7-08[0-9]+$/);
assert.equal(execFileSync('docker',['inspect','-f','{{.HostConfig.NetworkMode}} {{.Config.Image}}',c],{encoding:'utf8'}).trim(),'none t154-g1-base:tmp');
const sql=input=>execFileSync('docker',['exec','-i',c,'psql','-X','-qAt','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1',
 '-v','t154_disposable=network-none-replica'],{input,encoding:'utf8',stdio:['pipe','pipe','inherit']}).trim();
const src=readFileSync('supabase/tests/t145_finance_reconciliation_integration.sql','utf8');
const fixture=src.slice(0,src.indexOf("select pg_temp.t143_make_fixture('success',true);"));
assert.ok(fixture.includes('create function pg_temp.t143_direct'));

const out=JSON.parse(sql(fixture+String.raw`
create temp table g12_r(name text primary key,outcome text);

-- One refund part through the provider journal. p_outcome: succeeded | unknown | leave (claimed, nothing sent).
create function pg_temp.g12_refund_part(p_part uuid,p_res uuid,p_outcome text)returns text language plpgsql as $$
declare cl jsonb;op text;pc jsonb;i public.finance_payment_intents%rowtype;pay text;ptx text;
begin
 cl:=public.t103_claim_part(p_part,p_res);
 if not coalesce((cl->>'claimed')::boolean,false)then return 'not_claimed:'||cl::text;end if;
 if p_outcome='leave'then return 'claimed';end if;
 select*into i from public.finance_payment_intents where id=(cl->>'intentId')::uuid;
 select payment_id,payment_transaction_id into pay,ptx from public.finance_iyzico_operations where intent_id=i.id and state='succeeded' and operation in('direct_charge','capture','authorize') and payment_transaction_id is not null order by created_at desc limit 1;
 op:='g12-t149-'||replace(gen_random_uuid()::text,'-','');
 perform public.t103_bind_part_operation(p_part,(cl->>'reservation')::uuid,op);
 pc:=public.finance_iyzico_claim_operation(i.id,i.service_request_id,i.customer_id,(cl->>'jobId')::uuid,'refund',op,op,op,repeat('e',64),
   (cl->>'amount')::numeric,'TRY',i.service_request_id::text,pay,ptx,null);
 if pc->>'kind'<>'claimed'then return 'op_not_claimed:'||pc::text;end if;
 if p_outcome='succeeded'then
  perform public.finance_iyzico_finalize_operation(op,(pc->>'claimToken')::uuid,'succeeded',pay,ptx,null,null,true,false,null);
  perform public.finance_apply_iyzico_operation(i.id,op);
 else
  perform public.finance_iyzico_finalize_operation(op,(pc->>'claimToken')::uuid,'unknown',null,null,null,null,false,false,'iyzico_transport_unknown');
 end if;
 return public.t103_record_part_result(p_part,(cl->>'reservation')::uuid,op,p_outcome);
end$$;

-- Multi-payment fixture with an open completion report and an admin_refund finalization (parts made, parent claimed).
create function pg_temp.g12_setup(p_label text)returns jsonb language plpgsql as $$
declare f t143_fixture%rowtype;tech uuid;fid uuid;cl jsonb;
begin
 perform pg_temp.t143_make_fixture(p_label,true);
 perform pg_temp.t143_capture_initial(p_label);
 perform pg_temp.t143_direct(p_label,'succeeded');
 select*into f from t143_fixture where label=p_label;
 select technician_id into tech from public.service_jobs where id=f.job_id;
 update public.service_jobs set status='in_progress',started_at=clock_timestamp()where id=f.job_id;
 perform public.complete_service_job(f.job_id,tech);
 insert into public.t100_finalizations(service_request_id,job_id,source,action,amount,intent_id)
 values(f.request_id,f.job_id,'admin_refund','refund',public.t100_approved_total(f.request_id),f.initial_intent_id)returning id into fid;
 perform public.t103_make_parts(fid);
 cl:=public.t100_claim_finalization(fid);
 return jsonb_build_object('fid',fid,'res',cl->>'reservation','req',f.request_id,'job',f.job_id,'init',f.initial_intent_id,'add',f.additional_intent_id,
  'multi',(select multi_payment from public.t100_finalizations where id=fid),
  'parts',(select string_agg(operation||':'||amount,',' order by amount desc)from public.t103_finance_parts where finalization_id=fid));
end$$;

create function pg_temp.g12_snap(s jsonb)returns text language sql as $$
 select 'fin='||(select state from public.t100_finalizations where id=(s->>'fid')::uuid)
  ||'|job='||(select status from public.service_jobs where id=(s->>'job')::uuid)
  ||'|req='||(select status from public.service_requests where id=(s->>'req')::uuid)
  ||'|close_event='||(select count(*)from public.operational_events where service_request_id=(s->>'req')::uuid and event_type='finance.t149_full_refund_close')
  ||'|report_open='||(select count(*)from public.t100_completion_reports where job_id=(s->>'job')::uuid and voided_at is null)
  ||'|refunded='||(select sum(refunded_amount)||'/'||sum(captured_amount)from public.finance_payment_intents where id in((s->>'init')::uuid,(s->>'add')::uuid))$$;

do $t$
declare acc jsonb:='{}';s jsonb;p record;r text;v text;n_tx bigint;n_led bigint;n_ev bigint;
begin
 -- A. full multi-payment refund: both parts refunded through the journal -> verified, job+request cancelled; E. replay
 begin
  s:=pg_temp.g12_setup('g12-a');
  acc:=acc||jsonb_build_object('setup',(s->>'multi')||'|'||(s->>'parts'));
  for p in select id from public.t103_finance_parts where finalization_id=(s->>'fid')::uuid order by amount desc loop
   r:=pg_temp.g12_refund_part(p.id,(s->>'res')::uuid,'succeeded');
  end loop;
  v:=r||'|'||pg_temp.g12_snap(s);
  select count(*)into n_tx from public.finance_transactions where service_request_id=(s->>'req')::uuid;
  select count(*)into n_led from public.finance_ledger_entries where service_request_id=(s->>'req')::uuid;
  select count(*)into n_ev from public.operational_events where service_request_id=(s->>'req')::uuid;
  r:=t100_private.t103_refresh_parent((s->>'fid')::uuid);
  perform t100_private.commit_verified_finalization((s->>'fid')::uuid);
  v:=v||'#replay='||r||'|tx_delta='||((select count(*)from public.finance_transactions where service_request_id=(s->>'req')::uuid)-n_tx)
   ||'|ledger_delta='||((select count(*)from public.finance_ledger_entries where service_request_id=(s->>'req')::uuid)-n_led)
   ||'|events_delta='||((select count(*)from public.operational_events where service_request_id=(s->>'req')::uuid)-n_ev);
  acc:=acc||jsonb_build_object('full_refund',v);
  -- D. after the close the job cannot progress
  begin
   update public.service_jobs set status='completed',completed_at=clock_timestamp()where id=(s->>'job')::uuid;
   acc:=acc||jsonb_build_object('closed_job_completes','progressed');
  exception when others then acc:=acc||jsonb_build_object('closed_job_completes','refused:'||left(sqlerrm,80));end;
  raise exception 'G12ROLLBACK';
 exception when others then if sqlerrm<>'G12ROLLBACK'then acc:=acc||jsonb_build_object('full_refund_error',sqlerrm);end if;end;

 -- B. incomplete refund: initial refunded, additional part still owed -> no close, direct cancel refused
 begin
  s:=pg_temp.g12_setup('g12-b');
  for p in select id,intent_id from public.t103_finance_parts where finalization_id=(s->>'fid')::uuid order by amount desc loop
   r:=pg_temp.g12_refund_part(p.id,(s->>'res')::uuid,case when p.intent_id=(s->>'init')::uuid then 'succeeded' else 'leave' end);
  end loop;
  acc:=acc||jsonb_build_object('incomplete_refund',r||'|'||pg_temp.g12_snap(s));
  begin
   update public.service_jobs set status='cancelled',cancelled_at=clock_timestamp()where id=(s->>'job')::uuid;
   acc:=acc||jsonb_build_object('incomplete_direct_cancel','closed');
  exception when others then acc:=acc||jsonb_build_object('incomplete_direct_cancel','refused:'||left(sqlerrm,80));end;
  -- D. normal progress stays paused while the refund is incomplete
  begin
   update public.service_jobs set status='completed',completed_at=clock_timestamp()where id=(s->>'job')::uuid;
   acc:=acc||jsonb_build_object('incomplete_job_completes','progressed');
  exception when others then acc:=acc||jsonb_build_object('incomplete_job_completes','refused:'||left(sqlerrm,80));end;
  -- D2. the completion report cannot be voided outside the verified close cascade
  begin
   update public.t100_completion_reports set voided_at=clock_timestamp()where job_id=(s->>'job')::uuid and voided_at is null;
   acc:=acc||jsonb_build_object('report_void_without_close','voided:'||(select count(*)from public.t100_completion_reports where job_id=(s->>'job')::uuid and voided_at is not null));
  exception when others then acc:=acc||jsonb_build_object('report_void_without_close','refused:'||left(sqlerrm,80));end;
  raise exception 'G12ROLLBACK';
 exception when others then if sqlerrm<>'G12ROLLBACK'then acc:=acc||jsonb_build_object('incomplete_error',sqlerrm);end if;end;

 -- C. unknown provider outcome on the additional refund -> no terminal close, cancel refused, no ledger for it
 begin
  s:=pg_temp.g12_setup('g12-c');
  for p in select id,intent_id from public.t103_finance_parts where finalization_id=(s->>'fid')::uuid order by amount desc loop
   r:=pg_temp.g12_refund_part(p.id,(s->>'res')::uuid,case when p.intent_id=(s->>'init')::uuid then 'succeeded' else 'unknown' end);
  end loop;
  acc:=acc||jsonb_build_object('unknown_refund',r||'|'||pg_temp.g12_snap(s)
   ||'|add_refund_tx='||(select count(*)from public.finance_transactions where intent_id=(s->>'add')::uuid and operation='refund'));
  begin
   update public.service_jobs set status='cancelled',cancelled_at=clock_timestamp()where id=(s->>'job')::uuid;
   acc:=acc||jsonb_build_object('unknown_direct_cancel','closed');
  exception when others then acc:=acc||jsonb_build_object('unknown_direct_cancel','refused:'||left(sqlerrm,80));end;
  raise exception 'G12ROLLBACK';
 exception when others then if sqlerrm<>'G12ROLLBACK'then acc:=acc||jsonb_build_object('unknown_error',sqlerrm);end if;end;

 -- F. client roles can neither evaluate the exception nor drive the close
 begin
  s:=pg_temp.g12_setup('g12-f');
  begin set local role authenticated;
   perform t100_private.t149_full_refund_close_verified((s->>'job')::uuid,(s->>'req')::uuid);
   acc:=acc||jsonb_build_object('authenticated_helper','executed');
  exception when others then acc:=acc||jsonb_build_object('authenticated_helper','refused:'||left(sqlerrm,60));end;
  begin set local role anon;
   perform t100_private.t103_refresh_parent((s->>'fid')::uuid);
   acc:=acc||jsonb_build_object('anon_refresh_parent','executed');
  exception when others then acc:=acc||jsonb_build_object('anon_refresh_parent','refused:'||left(sqlerrm,60));end;
  begin set local role authenticated;
   perform public.t103_record_part_result(gen_random_uuid(),gen_random_uuid(),'x','succeeded');
   acc:=acc||jsonb_build_object('authenticated_record_part','executed');
  exception when others then acc:=acc||jsonb_build_object('authenticated_record_part','refused:'||left(sqlerrm,60));end;
  raise exception 'G12ROLLBACK';
 exception when others then if sqlerrm<>'G12ROLLBACK'then acc:=acc||jsonb_build_object('roles_error',sqlerrm);end if;end;
 insert into g12_r select key,value#>>'{}' from jsonb_each(acc);
end$t$;
select json_object_agg(name,outcome)from g12_r;
rollback;`).split('\n').filter(Boolean).pop());
if(process.env.G12_PRINT)console.log(JSON.stringify(out,null,1));
for(const k of Object.keys(out))assert.ok(!k.endsWith('_error'),`${k}: ${out[k]}`);
assert.equal(out.setup,'true|refund:2000.00,refund:500.00');
// A + E
assert.match(out.full_refund,/^verified\|fin=verified\|job=cancelled\|req=cancelled\|close_event=1\|report_open=0\|refunded=2500\.00\/2500\.00#replay=verified\|tx_delta=0\|ledger_delta=0\|events_delta=0$/);
// B
assert.match(out.incomplete_refund,/\|fin=running\|job=in_progress\|req=[a-z_]+\|close_event=0\|report_open=1\|refunded=2000\.00\/2500\.00$/);
assert.match(out.incomplete_direct_cancel,/^refused:/);
// C
assert.match(out.unknown_refund,/^unknown\|fin=unknown\|job=in_progress\|req=[a-z_]+\|close_event=0\|report_open=1\|refunded=2000\.00\/2500\.00\|add_refund_tx=0$/);
assert.match(out.unknown_direct_cancel,/^refused:/);
// D / D2
assert.match(out.closed_job_completes,/^refused:/);
assert.match(out.incomplete_job_completes,/^refused:/);
assert.match(out.report_void_without_close,/^refused:/);
// F
for(const k of ['authenticated_helper','anon_refresh_parent','authenticated_record_part'])assert.match(out[k],/^refused:/,k);
console.log('G12 T149 equivalents (multi-payment full refund): A/B/C/D/D2/E/F PASS');
