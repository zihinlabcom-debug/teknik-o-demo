-- Run only after t154-r2-journal.mjs --race in its isolated disposable clone.
\set ON_ERROR_STOP on
begin;
do $$
declare
 i uuid:='15450000-0000-4000-8000-000000000201';
 adm uuid:='15450000-0000-4000-8000-0000000000a1';
 customer uuid:='15450000-0000-4000-8000-000000000001';
 req uuid:='15450000-0000-4000-8000-000000000101';
 complaint uuid:=gen_random_uuid(); d uuid; j uuid; b uuid; op text;
begin
 if inet_server_addr() is not null or current_database()<>'postgres' or not exists(
 select from public.t154_marketplace_adjustments where settlement_reference='verified-transfer')
 then raise exception 'Missing isolated R2 fixture'; end if;
 set local session_replication_role=replica;
 update public.service_complaints set status='resolved',resolved_at=clock_timestamp() where service_request_id=req;
 insert into public.service_complaints(id,service_request_id,related_job_id,applicant_user_id,applicant_role,description,status,idempotency_key)
 values(complaint,req,'15450000-0000-4000-8000-000000000301',customer,'customer','Second synthetic complaint','under_review','r2-second-complaint');
 set local session_replication_role=origin;
 begin
  perform public.t154_decide_refund(adm,complaint,i,8001,'Synthetic excess');
  raise exception 'excess was allowed';
 exception when others then if sqlerrm not like '%exceeds captured%' then raise;end if;end;
 b:=public.t154_chargeback_open(adm,i,'dispute-test-r2',10,clock_timestamp()+interval '1 day','Synthetic dispute');
 begin
  perform public.t154_decide_refund(adm,complaint,i,8000,'Synthetic balance');
  raise exception 'disputed refund was allowed';
 exception when others then if sqlerrm not like '%financial hold%' then raise;end if;end;
 perform public.t154_chargeback_close(adm,b,'won','Synthetic bank outcome');
 d:=public.t154_decide_refund(adm,complaint,i,8000,'Synthetic balance');
 perform t100_private.t154_refund_instruction(adm,d);
 op:=t100_private.t154_refund_key(i,d);
 if (select allocation->>'decision' from public.t154_refund_decisions where id=d)<>'full_refund' then raise exception 'full expected';end if;
 set local session_replication_role=replica;
 update public.finance_payment_intents set refunded_amount=100,status='refunded' where id=i;
 insert into public.finance_iyzico_operations(intent_id,service_request_id,customer_id,job_id,provider,environment,operation,
 operation_id,business_operation_key,conversation_id,fingerprint,state,amount,currency,basket_id,payment_id,payment_transaction_id,provider_phase,signature_verified,retryable,lease_expires_at,created_at)
 values(i,req,customer,'15450000-0000-4000-8000-000000000301','iyzico','sandbox','refund',op,op,'conv-r2-full',repeat('d',64),'succeeded',80,'TRY','basket-r1','pay-r1','ptx-r1','POST_AUTH',true,false,clock_timestamp(),clock_timestamp());
 set local session_replication_role=origin;
 j:=t100_private.t154_book_refund(d,op,'transferred',0,'proof-full',null);
 if not (select count(*)=2 and sum(technician_minor)=0 and sum(platform_minor)=10000 and sum(total_minor)=10000
 from public.t154_marketplace_adjustments where intent_id=i and kind='refund') then raise exception 'full split wrong'; end if;
 if exists(select id from public.t154_adjustment_lines group by id having sum(case direction when 'debit' then amount_minor else -amount_minor end)<>0) then raise exception 'unbalanced'; end if;
end $$;
rollback;
select 'R3 FULL AFTER PARTIAL / DISPUTE PASS';
