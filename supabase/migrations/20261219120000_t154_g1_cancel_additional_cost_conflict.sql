-- T154 G1 / H-12: a customer cancellation and a T142 additional-cost finance action must never both act on the
-- same initial PRE_AUTH. Before this migration a cancellation was accepted while the case still had to capture,
-- void or partially capture the initial authorization (or awaited the admin decision that leads to one), so the
-- T100 tick and the T142 tick could each move money on the same intent and the cancellation commit then failed
-- on the T143 work guard. Narrow fix: whichever starts first wins; the other is refused until it is resolved.
-- No product rule changes: cancellation fees, review routing and T142 states are untouched.

create or replace function t100_private.t154_g1_cancel_vs_additional_conflict()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  -- Serialize both directions on the job row so two concurrent inserts cannot each miss the other (write skew).
  perform 1 from public.service_jobs where id=new.job_id for update;
  if tg_table_name='t100_finalizations' then
    if new.action='cancel' and exists(
      select 1 from public.t142_additional_cost_cases c
      where c.job_id=new.job_id
        and (c.action_reservation is not null
             or c.state in('admin_review','pending_initial_capture','pending_initial_cancel','pending_partial_capture','unknown')))
    then raise exception 'T154 additional cost finance in progress; cancellation must wait'; end if;
  else
    if exists(select 1 from public.t100_finalizations f where f.job_id=new.job_id and f.action='cancel')
    then raise exception 'T154 cancellation in progress; additional cost decision closed'; end if;
  end if;
  return new;
end $$;
revoke all on function t100_private.t154_g1_cancel_vs_additional_conflict() from public,anon,authenticated,service_role;

create trigger t154_g1_cancel_vs_additional_conflict
  before insert on public.t100_finalizations
  for each row execute function t100_private.t154_g1_cancel_vs_additional_conflict();
create trigger t154_g1_additional_vs_cancel_conflict
  before insert on public.t142_additional_cost_cases
  for each row execute function t100_private.t154_g1_cancel_vs_additional_conflict();
