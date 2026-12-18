-- T154 G10 F04: new eligible TEST orders enter the G8 scope automatically. Read-only monitoring (watch, fees,
-- daily summary, dispatch) starts at once; the money-moving net entitlement (g8_effective) stays off until a
-- signed, booked refund deduction sets deduction_checked. Existing rows and old orders are never enrolled.
alter table t100_private.g8_scope add column enrolled_by text not null default 'manual' check(enrolled_by in ('manual','g10_auto'));
alter table t100_private.g8_scope add column enrolled_at timestamptz not null default clock_timestamp();

create function t100_private.g10_auto_scope() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.environment='sandbox' and new.provider='iyzico'
  and exists(select from public.finance_runtime_config where id=1 and provider='iyzico' and environment='sandbox'
   and merchant_model='marketplace' and gate_mode='test_only' and iyzico_sandbox_enabled)
  and exists(select from public.users where id=new.customer_id and is_test and is_active)
  and exists(select from public.service_requests r where r.id=new.service_request_id and r.customer_id=new.customer_id)
 then
  insert into t100_private.g8_scope(intent_id,deduction_checked,evidence_reference,enrolled_by)
  values(new.id,false,'G10-auto:'||left(new.id::text,8),'g10_auto') on conflict do nothing;
 end if;
 return null;
end $$;
revoke all on function t100_private.g10_auto_scope() from public,anon,authenticated,service_role;
create trigger g10_auto_scope after insert on public.finance_payment_intents for each row execute function t100_private.g10_auto_scope();

-- A technician who is not an active TEST user removes the automatic enrolment before any payout work.
create function t100_private.g10_scope_technician() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from public.users where id=new.technician_id and is_test and is_active) then
  delete from t100_private.g8_scope g using public.finance_payment_items t
  where t.id=new.item_id and g.intent_id=t.intent_id and g.enrolled_by='g10_auto';
 end if;
 return null;
end $$;
revoke all on function t100_private.g10_scope_technician() from public,anon,authenticated,service_role;
create trigger g10_scope_technician after insert or update of technician_id on public.finance_payout_assignments
 for each row execute function t100_private.g10_scope_technician();
