-- T151 local-only prerequisite for running the committed finance SQL suites (t142..t145) on a Hosted TEST replica.
-- Those suites draw the accepting technician from the dispatch offer list and assume the database already holds an
-- admin-approved technician for the request's city/category, as the long-lived T145 container does from earlier
-- fixtures. stage4_new_category_status forces every new category row to 'pending' (BEFORE INSERT), so approval is a
-- separate UPDATE here, the same state an admin approval produces. Synthetic rows only; never apply to a hosted project.
\set ON_ERROR_STOP on
begin;
do $$
declare t uuid:=gen_random_uuid();
begin
  if not exists(select 1 from public.cities) then
    insert into public.cities(name,is_active) values('T106 Sentetik Test İl',true);
    insert into public.districts(city_id,name,is_active) select id,'T106 Sentetik Test İlçe',true from public.cities;
  end if;
  for i in 1..3 loop
    t:=gen_random_uuid();
    insert into auth.users(id) values(t);
    insert into public.users(id,name,role,is_active,is_test) values(t,'T151 approved synthetic technician '||i,'technician',true,true)
      on conflict(id) do update set name=excluded.name,role='technician',is_active=true,is_test=true;
    insert into public.technician_profiles(user_id,approval_status,is_available) values(t,'approved',true)
      on conflict(user_id) do update set approval_status='approved',is_available=true;
    insert into public.technician_service_categories(technician_id,category_id,approval_status)
      select t,id,'approved' from public.service_categories;
    update public.technician_service_categories set approval_status='approved' where technician_id=t;
    insert into public.technician_service_areas(technician_id,city_id) select t,id from public.cities;
  end loop;
end $$;
commit;
