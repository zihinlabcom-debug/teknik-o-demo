-- T147 / B1: forward-only repair for a volatility regression.
--
-- public.finance_iyzico_refund_context(uuid,uuid) locks the intent with SELECT ... FOR SHARE,
-- which PostgreSQL only allows in VOLATILE functions. 20261014234840 made it VOLATILE, but
-- 20261025192501_t103_provider_parts_and_review.sql re-created it with CREATE OR REPLACE ...
-- STABLE, so every refund context lookup fails with
-- "SELECT FOR SHARE is not allowed in a non-volatile function" (surfaced as refund_context_missing).
--
-- ALTER FUNCTION keeps the body, owner, SECURITY DEFINER and search_path unchanged. The grants are
-- re-asserted to the same service-role-only boundary the T103 migration established.

do $$
begin
  if to_regprocedure('public.finance_iyzico_refund_context(uuid,uuid)') is null then
    raise exception 'T147: finance_iyzico_refund_context(uuid,uuid) prerequisite is missing';
  end if;

  if not exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public'
      and p.proname='finance_iyzico_refund_context'
      and p.prokind='f'
      and p.prosecdef
      and p.proconfig @> array['search_path=""']
      and pg_get_function_identity_arguments(p.oid)='p_intent_id uuid, p_customer_id uuid'
      and p.prorettype='jsonb'::regtype
  ) then
    raise exception 'T147: finance_iyzico_refund_context security contract mismatch';
  end if;
end
$$;

alter function public.finance_iyzico_refund_context(uuid,uuid) volatile;

revoke all on function public.finance_iyzico_refund_context(uuid,uuid)
from public,anon,authenticated;

grant execute on function public.finance_iyzico_refund_context(uuid,uuid)
to service_role;

comment on function public.finance_iyzico_refund_context(uuid,uuid) is
  'Returns the locked, service-role-only refundable iyzico Sandbox context; VOLATILE is required for SELECT FOR SHARE (re-asserted by T147 after the T103 re-definition).';

-- Post-condition: no public function that takes row locks may be STABLE/IMMUTABLE.
do $$
declare v_bad text;
begin
  if (select provolatile from pg_proc
      where oid='public.finance_iyzico_refund_context(uuid,uuid)'::regprocedure)<>'v' then
    raise exception 'T147: finance_iyzico_refund_context is still not VOLATILE';
  end if;
  select string_agg(p.oid::regprocedure::text,', ') into v_bad
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname in ('public','t100_private')
    and p.prokind='f' and p.provolatile in ('s','i')
    and p.prosrc ~* '\mfor\s+(share|update|no\s+key\s+update|key\s+share)\M';
  if v_bad is not null then
    raise exception 'T147: non-volatile functions take row locks: %',v_bad;
  end if;
end
$$;
