-- T154 G10 F01: keep iyzico's raw signed sub-merchant payout (1e-8 TL) next to the kuruş value the payout
-- engine compares. The application rounds only within 0,0001 TL; the database re-checks the same bound and
-- records nothing for an unsigned, unknown or mismatching observation.
create table t100_private.g10_provider_amounts(
 operation_id text not null,
 field text not null check(field='subMerchantPayoutAmount'),
 intent_id uuid not null references public.finance_payment_intents,
 raw8 numeric(24,0) not null check(raw8>=0),
 minor bigint not null check(minor>=0),
 deviation8 numeric(24,0) generated always as (raw8-minor*1000000) stored,
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(operation_id,field),
 check(abs(raw8-minor*1000000)<=10000)
);
alter table t100_private.g10_provider_amounts enable row level security;
revoke all on t100_private.g10_provider_amounts from public,anon,authenticated,service_role;

create function public.t154_observe_provider_amount(p_operation text,p_field text,p_raw8 text,p_minor text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if p_field is distinct from 'subMerchantPayoutAmount' or p_raw8 !~ '^[0-9]{1,24}$' or p_minor !~ '^[0-9]{1,18}$'
 then raise exception 'G10 provider amount';end if;
 if abs(p_raw8::numeric-p_minor::numeric*1000000)>10000 then raise exception 'G10 provider tolerance';end if;
 insert into t100_private.g10_provider_amounts(operation_id,field,intent_id,raw8,minor)
 select o.operation_id,p_field,o.intent_id,p_raw8::numeric,p_minor::bigint from public.finance_marketplace_operations o
 where o.operation_id=p_operation and o.operation='item_retrieve' and o.state='succeeded' and o.signature_verified
 and o.environment='sandbox' and o.observed_payout_minor=p_minor::bigint
 on conflict do nothing;
end $$;
revoke all on function public.t154_observe_provider_amount from public,anon,authenticated;
grant execute on function public.t154_observe_provider_amount to service_role;
