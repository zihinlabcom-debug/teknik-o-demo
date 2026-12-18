-- T154 G12 F07/F09: explicit pilot designation for new synthetic TEST orders.
-- The G8 target quote (t154_test_extra) and the isolated dispatcher (g8_dispatch) only accepted requests whose
-- issue title starts with 'T154 G8 ', a title the application never produces, so neither path could run on a
-- normal TEST order. A request now also qualifies when it is explicitly designated here. Designation is refused
-- unless the request is new, belongs to an active test customer, has a Sandbox initial payment that the G10
-- automatic scope enrolled (never a manual or historical one), and has no finalization yet.
-- Nothing else changes: the runtime gate, the 96/4 split checks, the 5224 fence, the cancellation fence and the
-- three-round policy stay as they are, and old or real orders cannot be designated.
create table t100_private.g12_pilot(
 service_request_id uuid primary key references public.service_requests(id),
 features text[] not null check(cardinality(features) between 1 and 2 and features <@ array['extra','dispatch']::text[]),
 note text not null check(length(note) between 3 and 200),
 designated_at timestamptz not null default clock_timestamp()
);
alter table t100_private.g12_pilot enable row level security;
revoke all on t100_private.g12_pilot from public,anon,authenticated,service_role;

create function public.t154_designate_pilot(p_request uuid,p_features text[],p_note text) returns text
language plpgsql security definer set search_path='' as $$
declare existing text[];
begin
 if not public.t154_payout_runtime_ready() then raise exception 'G12 pilot runtime'; end if;
 if p_features is null or cardinality(p_features) not between 1 and 2 or not p_features <@ array['extra','dispatch']::text[]
 then raise exception 'G12 pilot features'; end if;
 perform 1 from public.service_requests where id=p_request for update;
 if not exists(select from public.service_requests r
  join public.users u on u.id=r.customer_id and u.is_test and u.is_active
  join public.finance_payment_intents i on i.service_request_id=r.id and i.purpose='initial' and i.environment='sandbox'
  join t100_private.g8_scope g on g.intent_id=i.id and g.enrolled_by='g10_auto'
  where r.id=p_request and r.created_at>clock_timestamp()-interval '24 hours'
  and r.status not in ('cancelled','completed','technician_unavailable'))
 or exists(select from public.t100_finalizations where service_request_id=p_request)
 then raise exception 'G12 pilot scope'; end if;
 select features into existing from t100_private.g12_pilot where service_request_id=p_request;
 if found then
  if existing @> p_features and existing <@ p_features then return 'already'; end if;
  raise exception 'G12 pilot conflict';
 end if;
 insert into t100_private.g12_pilot(service_request_id,features,note) values(p_request,p_features,btrim(p_note));
 return 'designated';
end $$;
revoke all on function public.t154_designate_pilot(uuid,text[],text) from public,anon,authenticated;
grant execute on function public.t154_designate_pilot(uuid,text[],text) to service_role;

do $patch$
declare body text; before_text text; after_text text;
begin
 select pg_get_functiondef('public.t154_test_extra(uuid,uuid,numeric,text,text,jsonb)'::regprocedure) into strict body;
 before_text:=$old$r.issue_title like 'T154 G8 %')$old$;
 after_text:=$new$(r.issue_title like 'T154 G8 %' or exists(select from t100_private.g12_pilot p where p.service_request_id=r.id and 'extra'=any(p.features))))$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected t154_test_extra definition'; end if;
 execute replace(body,before_text,after_text);
 select pg_get_functiondef('t100_private.g8_dispatch()'::regprocedure) into strict body;
 before_text:=$old$r.issue_title like 'T154 G8 %'$old$;
 after_text:=$new$(r.issue_title like 'T154 G8 %' or exists(select from t100_private.g12_pilot p where p.service_request_id=r.id and 'dispatch'=any(p.features)))$new$;
 if array_length(string_to_array(body,before_text),1) is distinct from 2 then raise exception 'Unexpected g8_dispatch definition'; end if;
 execute replace(body,before_text,after_text);
end $patch$;
