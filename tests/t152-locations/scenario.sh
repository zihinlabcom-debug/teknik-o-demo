#!/bin/bash
# T152 §7 — local end-to-end test of the T151 Turkey locations package on a fresh Hosted TEST replica (network none).
# Mirrors TEST: one synthetic T106 city/district (plate_code NULL) referenced by a customer address and technician
# service areas. Then: load package -> 81 official provinces + 973 districts match old Staging (md5), synthetic rows and
# their references untouched, re-run idempotent, same-name districts never confused by address FKs, technician
# eligibility or job acceptance. Never touches a hosted project.
set -o pipefail; export MSYS_NO_PATHCONV=1
D=${T151_DOCKER:-/d/DockerDesktop-T111/app/resources/bin/docker.exe}
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../.." && pwd); C=${1:-hizmetpey-t151-t152loc-20261211}
case "$C" in hizmetpey-t151-t152*) ;; *) echo "refusing container name $C"; exit 2;; esac
PKG="$REPO/output/t151/t151_turkey_locations.sql"
OLD_STAGING_MD5=dd1d3bc99d1290214e26127350b876fb   # read-only on old Staging ygrvtndujbmeatexjdej, 2026-12-11
adm(){ "$D" exec "$C" psql -X -At -q -v ON_ERROR_STOP=1 -U supabase_admin -d postgres -c "$1"; }
run(){ "$D" exec -i "$C" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres < "$1" > /dev/null 2>"$HERE/.last-error"; }
pass(){ echo "PASS $*"; }; fail(){ echo "FAIL $*"; [ -f "$HERE/.last-error" ] && grep -m3 -E "ERROR|CONTEXT" "$HERE/.last-error" | cut -c1-300; exit 1; }
eq(){ [ -n "$1" ] && [ "$1" = "$2" ] && pass "$3 ($1)" || fail "$3: got '$1', want '$2'"; }
mpath(){ if command -v cygpath >/dev/null; then cygpath -m "$1"; else echo "$1"; fi; }

node "$(mpath "$REPO/supabase/reference-data/t151-kombi/build-package.mjs")" >/dev/null || fail "package build"
bash "$REPO/tests/t151-db-alignment/build-replica.sh" "$C" >/dev/null || fail "replica build"
# TEST-like state: synthetic city/district (plate NULL) + 1 customer address + 3 technician service areas.
adm "do \$\$ declare c uuid:=gen_random_uuid(); t uuid; i int; begin
 insert into public.cities(name,is_active) values('T106 Sentetik Test İl',true);
 insert into public.districts(city_id,name,is_active) select id,'T106 Sentetik Test İlçe',true from public.cities;
 insert into auth.users(id) values(c); insert into public.users(id,name,role,is_active,is_test) values(c,'T152 loc customer','customer',true,true)
   on conflict(id) do update set role='customer',is_active=true,is_test=true;
 insert into public.customer_profiles(user_id) values(c) on conflict do nothing;
 insert into public.customer_addresses(customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
   select c,'Sentetik','T152',x.id,d.id,true,1 from public.cities x join public.districts d on d.city_id=x.id;
 for i in 1..3 loop t:=gen_random_uuid(); insert into auth.users(id) values(t);
   insert into public.users(id,name,role,is_active,is_test) values(t,'T152 loc tech '||i,'technician',true,true) on conflict(id) do update set role='technician',is_active=true,is_test=true;
   insert into public.technician_profiles(user_id,approval_status,is_available) values(t,'approved',true) on conflict(user_id) do update set approval_status='approved',is_available=true;
   insert into public.technician_service_areas(technician_id,city_id) select t,id from public.cities; end loop; end \$\$;" || fail "TEST-like fixtures"
eq "$(adm "select count(*)||'/'||(select count(*) from public.districts)||'/'||(select count(*) from public.customer_addresses)||'/'||(select count(*) from public.technician_service_areas) from public.cities")" "1/1/1/3" "TEST-like state: cities/districts/addresses/areas"
before=$(adm "select md5(string_agg(concat_ws('|',a.id,a.city_id,a.district_id),',' order by a.id))||md5((select string_agg(concat_ws('|',s.technician_id,s.city_id,s.district_id),',' order by s.technician_id,s.city_id) from public.technician_service_areas s))||(select id::text||name||coalesce(plate_code::text,'null') from public.cities where name like 'T106%') from public.customer_addresses a")

run "$PKG" || fail "locations package load"; pass "locations package loaded as postgres in one transaction"
eq "$(adm "select count(*) from public.cities where plate_code is not null")" 81 "official provinces"
eq "$(adm "select count(*) from public.districts d join public.cities c on c.id=d.city_id where c.plate_code is not null")" 973 "official districts"
eq "$(adm "select md5(string_agg(concat_ws('|',c.plate_code,c.name,c.is_active,d.name,d.is_active),E'\n' order by c.plate_code,d.name)) from public.districts d join public.cities c on c.id=d.city_id where c.plate_code is not null")" $OLD_STAGING_MD5 "provinces+districts md5 equals old Staging (read-only)"
eq "$(adm "select count(*) from public.cities c where c.plate_code is not null and not exists(select 1 from public.districts d where d.city_id=c.id)")" 0 "every province has districts"
eq "$(adm "select string_agg(c.name||':'||n,',' order by c.name) from (select city_id,count(*) n from public.districts group by 1) x join public.cities c on c.id=x.city_id where c.name in ('ANKARA','İSTANBUL','İZMİR','HAKKARİ')")" "ANKARA:25,HAKKARİ:5,İSTANBUL:39,İZMİR:30" "district counts of reference provinces"
after=$(adm "select md5(string_agg(concat_ws('|',a.id,a.city_id,a.district_id),',' order by a.id))||md5((select string_agg(concat_ws('|',s.technician_id,s.city_id,s.district_id),',' order by s.technician_id,s.city_id) from public.technician_service_areas s))||(select id::text||name||coalesce(plate_code::text,'null') from public.cities where name like 'T106%') from public.customer_addresses a")
eq "$after" "$before" "synthetic T106 city, customer address and 3 service areas untouched"
run "$PKG" || fail "locations package re-run"
eq "$(adm "select count(*)||'/'||(select count(*) from public.districts) from public.cities")" "82/974" "re-run is idempotent (81+1 synthetic / 973+1)"
eq "$(adm "select count(*) from (select city_id,name from public.districts group by 1,2 having count(*)>1) x")" 0 "no duplicate district per province"
eq "$(adm "select count(*) from (select name from public.districts group by 1 having count(distinct city_id)>1) x")" 25 "same-name districts across provinces (kept distinct by id)"

# Same-name districts: KEMER exists in ANTALYA and BURDUR. An address cannot mix a province with another's district.
if adm "insert into public.customer_addresses(customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
  select (select id from public.users where name='T152 loc customer'),'x','x',(select id from public.cities where name='BURDUR'),
  (select d.id from public.districts d join public.cities c on c.id=d.city_id where c.name='ANTALYA' and d.name='KEMER'),false,2" >/dev/null 2>&1
then fail "address with BURDUR province and ANTALYA/KEMER district was accepted"; else pass "address FK refuses BURDUR + ANTALYA/KEMER"; fi
if adm "insert into public.technician_service_areas(technician_id,city_id,district_id) select (select id from public.users where name='T152 loc tech 1'),
  (select id from public.cities where name='BURDUR'),(select d.id from public.districts d join public.cities c on c.id=d.city_id where c.name='ANTALYA' and d.name='KEMER')" >/dev/null 2>&1
then fail "service area with mismatched province/district was accepted"; else pass "service-area FK refuses BURDUR + ANTALYA/KEMER"; fi

# Region matching: technician A serves ANTALYA/KEMER only, B serves all of BURDUR, C serves the synthetic city.
# A BURDUR/KEMER request must reach B only; an ANTALYA/KEMER request must reach A only.
out=$(adm "do \$\$ declare cu uuid:=gen_random_uuid(); ta uuid:=gen_random_uuid(); tb uuid:=gen_random_uuid(); a1 uuid:=gen_random_uuid(); a2 uuid:=gen_random_uuid();
  r1 uuid; r2 uuid; e1 uuid[]; e2 uuid[]; cat uuid; begin
 update public.finance_runtime_config set gate_mode='test_only',provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true where id=1;
 select id into cat from public.service_categories where code='boiler';
 insert into auth.users(id) values(cu),(ta),(tb);
 insert into public.users(id,name,role,is_active,is_test) values(cu,'T152 region customer','customer',true,true),(ta,'T152 tech ANTALYA-KEMER','technician',true,true),(tb,'T152 tech BURDUR','technician',true,true)
   on conflict(id) do update set role=excluded.role,is_active=true,is_test=true,name=excluded.name;
 insert into public.customer_profiles(user_id) values(cu) on conflict do nothing;
 insert into public.technician_profiles(user_id,approval_status,is_available) values(ta,'approved',true),(tb,'approved',true)
   on conflict(user_id) do update set approval_status='approved',is_available=true;
 insert into public.technician_service_categories(technician_id,category_id,approval_status) values(ta,cat,'approved'),(tb,cat,'approved');
 -- stage4_new_category_status forces 'pending' on insert; approve explicitly as an admin would.
 update public.technician_service_categories set approval_status='approved' where technician_id in (ta,tb);
 insert into public.technician_service_areas(technician_id,city_id,district_id)
   select ta,c.id,d.id from public.cities c join public.districts d on d.city_id=c.id where c.name='ANTALYA' and d.name='KEMER';
 insert into public.technician_service_areas(technician_id,city_id) select tb,id from public.cities where name='BURDUR';
 insert into public.customer_addresses(id,customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
   select a1,cu,'Burdur Kemer','T152',c.id,d.id,true,1 from public.cities c join public.districts d on d.city_id=c.id where c.name='BURDUR' and d.name='KEMER';
 insert into public.customer_addresses(id,customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
   select a2,cu,'Antalya Kemer','T152',c.id,d.id,false,2 from public.cities c join public.districts d on d.city_id=c.id where c.name='ANTALYA' and d.name='KEMER';
 select (public.create_iyzico_payment_pending_service_request_v3(cu,'boiler',a1,'T152 Burdur Kemer','T152','t152:local','t152:loc-1-'||gen_random_uuid(),'{\"schemaVersion\":\"1\",\"category\":\"boiler\"}','immediate',null,'TRY',1000,0,1000,'{}','t152:loc-1:'||gen_random_uuid()||':intent')->>'id')::uuid into r1;
 select (public.create_iyzico_payment_pending_service_request_v3(cu,'boiler',a2,'T152 Antalya Kemer','T152','t152:local','t152:loc-2-'||gen_random_uuid(),'{\"schemaVersion\":\"1\",\"category\":\"boiler\"}','immediate',null,'TRY',1000,0,1000,'{}','t152:loc-2:'||gen_random_uuid()||':intent')->>'id')::uuid into r2;
 e1:=public.find_eligible_technicians(r1); e2:=public.find_eligible_technicians(r2);
 raise notice 'T152R %|%', (select string_agg(u.name,',' order by u.name) from public.users u where u.id=any(e1)), (select string_agg(u.name,',' order by u.name) from public.users u where u.id=any(e2));
end \$\$;" 2>&1)
res=$(echo "$out" | sed -n 's/.*T152R //p')
[ -n "$res" ] || { echo "$out" | head -5; fail "region scenario did not run"; }
eq "$res" "T152 tech BURDUR|T152 tech ANTALYA-KEMER" "BURDUR/KEMER request -> BURDUR technician only; ANTALYA/KEMER request -> ANTALYA/KEMER technician only"
echo "LOCATIONS SCENARIO PASS"
