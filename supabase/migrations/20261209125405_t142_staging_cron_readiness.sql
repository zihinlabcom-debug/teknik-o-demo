-- T142 TEST -> STAGING scheduler readiness.
-- Installing this migration does not schedule jobs. An operator must populate Vault,
-- validate the Preview origin, then explicitly call t142_install_staging_cron().
begin;
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create table public.t142_cron_runs(
 id bigint generated always as identity primary key,
 job_name text not null check(job_name in('teknik-o-service-distribution-automation','hizmetpey-t100-finance-tick')),
 state text not null check(state in('started','succeeded','failed','enqueued','delivered')),
 request_id bigint,
 failure_class text check(failure_class in('transient','permanent')),
 detail text,
 started_at timestamptz not null default clock_timestamp(),
 finished_at timestamptz
);
create index t142_cron_runs_job_started_idx on public.t142_cron_runs(job_name,started_at desc);
alter table public.t142_cron_runs enable row level security;
revoke all on public.t142_cron_runs from public,anon,authenticated,service_role;
grant select on public.t142_cron_runs to service_role;

create function public.t142_run_distribution_cron() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_id bigint;v_result jsonb;
begin
 insert into public.t142_cron_runs(job_name,state)values('teknik-o-service-distribution-automation','started')returning id into v_id;
 begin
  v_result:=public.run_service_distribution_automation();
  update public.t142_cron_runs set state='succeeded',finished_at=clock_timestamp()where id=v_id;
  return v_result;
  exception when others then
   update public.t142_cron_runs set state='failed',failure_class='permanent',detail='distribution_failed:'||sqlstate,finished_at=clock_timestamp()where id=v_id;
   return jsonb_build_object('ok',false,'code','distribution_failed');
 end;
end$$;

create function public.t142_sweep_finance_tick_responses() returns integer
language plpgsql security definer set search_path='' as $$
declare v_count integer;
begin
 update public.t142_cron_runs r set
   state=case when h.status_code between 200 and 299 then'delivered'else'failed'end,
  failure_class=case when h.status_code between 200 and 299 then null
    when h.timed_out or h.error_msg is not null or h.status_code>=500 then'transient'else'permanent'end,
   detail=case when h.status_code between 200 and 299 then'transport_http_2xx_finance_unverified'
    else left(coalesce('HTTP '||h.status_code::text,h.error_msg,'timeout'),1000)end,
  finished_at=clock_timestamp()
 from net._http_response h
 where r.job_name='hizmetpey-t100-finance-tick'and r.state='enqueued'and r.request_id=h.id;
 get diagnostics v_count=row_count;return v_count;
end$$;

create function public.t142_enqueue_finance_tick() returns bigint
language plpgsql security definer set search_path='' as $$
 declare v_url text;v_secret text;v_request bigint;v_log bigint;
begin
 perform public.t142_sweep_finance_tick_responses();
 insert into public.t142_cron_runs(job_name,state)values('hizmetpey-t100-finance-tick','started')returning id into v_log;
 begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name='hizmetpey_t100_tick_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name='hizmetpey_t100_cron_secret';
  if v_url is null or v_secret is null then raise exception 'T142 finance cron Vault prerequisites missing';end if;
  if v_url!~'^https://teknik-o-customer-git-[a-z0-9-]+-teknik-o[.]vercel[.]app/api/internal/t100/tick$'
  then raise exception 'T142 finance cron URL is not an approved customer Preview tick endpoint';end if;
  select net.http_post(url:=v_url,headers:=jsonb_build_object('Authorization','Bearer '||v_secret,'Content-Type','application/json'),body:='{}'::jsonb,timeout_milliseconds:=15000)
  into v_request;
  update public.t142_cron_runs set state='enqueued',request_id=v_request,finished_at=clock_timestamp()where id=v_log;
  return v_request;
 exception when others then
  update public.t142_cron_runs set state='failed',
   failure_class=case when sqlstate like'08%'or sqlstate in('57014','57P01','58000','58030')then'transient'else'permanent'end,
   detail='enqueue_failed:'||sqlstate,finished_at=clock_timestamp()where id=v_log;
  return null;
 end;
end$$;

create function public.t142_install_staging_cron() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_distribution bigint;v_finance bigint;v_url text;v_secret text;
begin
 -- Fail closed before changing cron.job.
 select decrypted_secret into v_url from vault.decrypted_secrets where name='hizmetpey_t100_tick_url';
 select decrypted_secret into v_secret from vault.decrypted_secrets where name='hizmetpey_t100_cron_secret';
 if v_url is null or v_secret is null then raise exception 'T142 staging cron Vault prerequisites missing';end if;
 if v_url!~'^https://teknik-o-customer-git-[a-z0-9-]+-teknik-o[.]vercel[.]app/api/internal/t100/tick$'
 then raise exception 'T142 unapproved finance tick endpoint';end if;
 perform cron.unschedule(jobid)from cron.job where jobname in('teknik-o-service-distribution-automation','hizmetpey-t100-finance-tick');
 select cron.schedule('teknik-o-service-distribution-automation','* * * * *','select public.t142_run_distribution_cron();')into v_distribution;
 select cron.schedule('hizmetpey-t100-finance-tick','* * * * *','select public.t142_enqueue_finance_tick();')into v_finance;
 return jsonb_build_object('distributionJobId',v_distribution,'financeJobId',v_finance);
end$$;

create view public.t142_cron_health with(security_invoker=true)as
select r.id,r.job_name,r.state,r.request_id,r.failure_class,r.detail,r.started_at,r.finished_at,
 case when r.state='enqueued'and r.started_at<clock_timestamp()-interval'10 minutes'then'attention'
      when r.state='failed'then'attention'else'ok'end as health
from public.t142_cron_runs r;
revoke all on public.t142_cron_health from public,anon,authenticated,service_role;
grant select on public.t142_cron_health to service_role;

revoke all on function public.t142_run_distribution_cron(),public.t142_sweep_finance_tick_responses(),public.t142_enqueue_finance_tick(),public.t142_install_staging_cron()from public,anon,authenticated;
grant execute on function public.t142_run_distribution_cron(),public.t142_sweep_finance_tick_responses(),public.t142_enqueue_finance_tick()to service_role;
-- Installer is intentionally postgres-only; service_role cannot activate hosted cron jobs.
revoke all on function public.t142_install_staging_cron()from service_role;
commit;
