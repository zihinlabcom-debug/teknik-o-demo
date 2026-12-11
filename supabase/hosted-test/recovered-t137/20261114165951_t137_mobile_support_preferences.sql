-- REVIEW CANDIDATE ONLY. NOT APPLIED TO ANY DATABASE.
-- Target, after separate founder approval: ysbaycbflopdmzwfhhnc only.
-- No Auth, financial, existing web, or existing RLS object is altered.
begin;
create table public.mobile_support_messages (
 id uuid primary key default gen_random_uuid(),
 actor_id uuid not null references public.users(id),
 actor_role text not null check(actor_role in ('customer','technician')),
 idempotency_key uuid not null,
 topic text not null check(topic in ('general','suggestion','technical')),
 message text not null check(char_length(message) between 20 and 2000),
 status text not null default 'queued' check(status in ('queued','triaged','closed')),
 created_at timestamptz not null default clock_timestamp(),
 unique(actor_id,idempotency_key)
);
create index mobile_support_messages_owner_created on public.mobile_support_messages(actor_id,created_at desc);
create table public.mobile_notification_preferences (
 actor_id uuid primary key references public.users(id),
 revision bigint not null check(revision>0),
 requests boolean not null,
 appointments boolean not null,
 campaigns boolean not null default false check(not campaigns),
 system boolean not null,
 updated_at timestamptz not null default clock_timestamp()
);
alter table public.mobile_support_messages enable row level security;
alter table public.mobile_notification_preferences enable row level security;
revoke all on public.mobile_support_messages,public.mobile_notification_preferences from public,anon,authenticated;
grant select,insert on public.mobile_support_messages to service_role;
grant select,insert,update on public.mobile_notification_preferences to service_role;

-- SECURITY INVOKER: no new owner/role or elevated definer authority.
create function public.mobile_submit_support(p_actor_id uuid,p_key uuid,p_topic text,p_message text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare a public.users%rowtype; prior public.mobile_support_messages%rowtype; result uuid;
begin
 select * into a from public.users where id=p_actor_id;
 if not found or a.role not in ('customer','technician') or a.is_active is distinct from true or a.is_test is distinct from true then raise exception 'Mobile actor denied';end if;
 if p_key is null or p_topic not in ('general','suggestion','technical') or p_topic is null or p_message is null or char_length(btrim(p_message)) not between 20 and 2000 then raise exception 'Invalid support input';end if;
 -- A per-actor lock serializes duplicate keys without adding a new lock table.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mobile-support:'||p_actor_id::text,0));
 select * into prior from public.mobile_support_messages where actor_id=p_actor_id and idempotency_key=p_key;
 if found then
  if prior.topic<>p_topic or prior.message<>btrim(p_message) then raise exception 'Support intent conflict';end if;
  return prior.id;
 end if;
 if (select count(*) from public.mobile_support_messages where actor_id=p_actor_id and created_at>clock_timestamp()-interval '5 minutes')>=10 then raise exception 'support_rate_limited';end if;
 insert into public.mobile_support_messages(actor_id,actor_role,idempotency_key,topic,message)
 values(p_actor_id,a.role,p_key,p_topic,btrim(p_message)) returning id into result;
 return result;
end $$;

create function public.mobile_save_notification_preferences(p_actor_id uuid,p_revision bigint,p_requests boolean,p_appointments boolean,p_system boolean)
returns bigint language plpgsql security invoker set search_path='' as $$
declare a public.users%rowtype; current_revision bigint; next_revision bigint;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('mobile-preferences:'||p_actor_id::text,0));
 select * into a from public.users where id=p_actor_id;
 if not found or a.role not in ('customer','technician') or a.is_active is distinct from true or a.is_test is distinct from true then raise exception 'Mobile actor denied';end if;
 if p_revision is null or p_revision<0 or p_revision>9007199254740990 or p_requests is null or p_appointments is null or p_system is null then raise exception 'Invalid preferences';end if;
 select revision into current_revision from public.mobile_notification_preferences where actor_id=p_actor_id;
 current_revision:=coalesce(current_revision,0);
 if current_revision<>p_revision then raise exception 'Preferences revision conflict';end if;
 next_revision:=current_revision+1;
 insert into public.mobile_notification_preferences(actor_id,revision,requests,appointments,campaigns,system)
 values(p_actor_id,next_revision,p_requests,p_appointments,false,p_system)
 on conflict(actor_id) do update set revision=excluded.revision,requests=excluded.requests,appointments=excluded.appointments,campaigns=false,system=excluded.system,updated_at=clock_timestamp();
 return next_revision;
end $$;
revoke all on function public.mobile_submit_support(uuid,uuid,text,text),public.mobile_save_notification_preferences(uuid,bigint,boolean,boolean,boolean) from public,anon,authenticated;
grant execute on function public.mobile_submit_support(uuid,uuid,text,text),public.mobile_save_notification_preferences(uuid,bigint,boolean,boolean,boolean) to service_role;
commit;

;
