-- Roll back only when no automatic finalization was created.
do $$ begin
 if exists(select 1 from public.t100_finalizations where source='technician_unavailable') then
  raise exception 'Automatic cancellation records exist; rollback requires a reviewed forward migration';
 end if;
end $$;
do $patch$
declare body text;
begin
 select pg_get_functiondef('t100_private.g8_dispatch()'::regprocedure) into strict body;
 body:=replace(body,$new$and (g.enrolled_by='g10_auto' or r.issue_title like 'T154 G8 %' or exists(select from t100_private.g12_pilot p where p.service_request_id=r.id and 'dispatch'=any(p.features)))$new$,
  $old$and (r.issue_title like 'T154 G8 %' or exists(select from t100_private.g12_pilot p where p.service_request_id=r.id and 'dispatch'=any(p.features)))$old$);
 body:=replace(body,
  $new$if t100_private.t154_unavailable_cancel(v.req,v.payment) is null then
    insert into public.finance_reconciliation_issues(service_request_id,intent_id,code)
    values(v.req,v.payment,'g8_free_cancellation_review') on conflict do nothing;
   end if;$new$,
  $old$insert into public.finance_reconciliation_issues(service_request_id,intent_id,code)
    values(v.req,v.payment,'g8_free_cancellation_review') on conflict do nothing;$old$);
 if strpos(body,'t154_unavailable_cancel')>0 then raise exception 'Rollback patch failed'; end if;
 execute body;
end $patch$;
drop function public.t154_record_cancel_observation(uuid,text,text,text,boolean,text);
drop function public.t154_claim_unknown_cancels(integer);
drop table t100_private.t154_cancel_observations;
drop function t100_private.t154_unavailable_cancel(uuid,uuid);
do $patch$
declare body text;
begin
 select pg_get_functiondef('t100_private.guard_terminal_request_resolution()'::regprocedure) into strict body;
 body:=replace(body,
  $new$and not (new.status='cancelled' and exists(
    select 1 from public.t100_finalizations f where f.service_request_id=new.id
    and f.source='technician_unavailable' and f.action='cancel' and f.amount=0))
  then raise exception 'T100 financial resolution reserved'; end if;$new$,
  $old$then raise exception 'T100 financial resolution reserved'; end if;$old$);
 if strpos(body,$new$f.source='technician_unavailable'$new$)>0 then raise exception 'Terminal guard rollback failed'; end if;
 execute body;
end $patch$;
alter table public.t100_finalizations drop constraint t100_finalizations_check1;
alter table public.t100_finalizations add constraint t100_finalizations_check1
 check ((source='admin_refund' and action='refund') or
        (source='customer_cancel' and action='cancel') or
        (source in ('customer_yes','timeout','admin_distribute') and action='distribute'));
alter table public.t100_finalizations drop constraint t100_finalizations_source_check;
alter table public.t100_finalizations add constraint t100_finalizations_source_check
 check (source in ('customer_yes','timeout','admin_distribute','admin_refund','customer_cancel'));
