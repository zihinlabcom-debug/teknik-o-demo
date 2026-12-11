#!/bin/bash
# T151 — end-to-end local test of the kombi reference-data package on a Hosted TEST replica (isolated, network none).
# Never touches a hosted project. Prints PASS/FAIL per check and exits non-zero on the first failure.
# usage: tests/t151-db-alignment/scenario.sh [replica-container]   (build it first with build-replica.sh)
set -o pipefail; export MSYS_NO_PATHCONV=1
D=${T151_DOCKER:-/d/DockerDesktop-T111/app/resources/bin/docker.exe}
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../.." && pwd); C=${1:-hizmetpey-t151-replica-20261211}
case "$C" in hizmetpey-t151-*) ;; *) echo "refusing container name $C"; exit 2;; esac
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
PKG="$REPO/output/t151/t151_kombi_reference_data.sql"; RB="$REPO/output/t151/t151_kombi_reference_data_rollback.sql"
FP="$REPO/supabase/reference-data/t151-kombi/fingerprint.sql"
mpath(){ if command -v cygpath >/dev/null; then cygpath -m "$1"; else echo "$1"; fi; }
run(){ "$D" exec -i "$C" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres < "$1" > "$W/out" 2>&1; }
adm(){ "$D" exec "$C" psql -X -At -q -v ON_ERROR_STOP=1 -U supabase_admin -d postgres -c "$1"; }
fp(){ "$D" exec -i "$C" psql -X -At -v ON_ERROR_STOP=1 -U supabase_admin -d postgres < "$FP"; }
snap(){ "$D" exec -i "$C" psql -X -q -U supabase_admin -d postgres < "$HERE/nonkombi-snapshot.sql" 2>&1 | sed -n 's/^NOTICE:  SNAP //p'; }
cat_(){ "$D" exec -i "$C" psql -X -At -v ON_ERROR_STOP=1 -U supabase_admin -d postgres < "$REPO/supabase/hosted-test/catalog-fingerprint.sql"; }
code(){ grep -m1 -oE 'T151_[A-Z_]+' "$W/out"; }
pass(){ echo "PASS $*"; }; fail(){ echo "FAIL $*"; [ -f "$W/out" ] && grep -m3 -E "ERROR|CONTEXT" "$W/out" | cut -c1-300; exit 1; }
expect_refusal(){ local want=$1 file=$2 label=$3; if run "$file"; then fail "$label: expected $want, package ran"; fi; [ "$(code)" = "$want" ] && pass "$label -> $want" || fail "$label: got $(code)"; }
fp_is(){ node -e "
const f=require('fs');const m=JSON.parse(f.readFileSync(process.argv[1],'utf8')).expected_fingerprint;const g=JSON.parse(f.readFileSync(process.argv[2],'utf8'));
const want=process.argv[3];const ok=Object.keys(m).every(k=>want==='expected'?(g[k].rows===m[k].rows&&g[k].md5===m[k].md5):(g[k].rows===0));process.exit(ok?0:1);" \
  "$(mpath "$REPO/supabase/reference-data/t151-kombi/manifest.json")" "$(mpath "$1")" "$2"; }

node "$(mpath "$REPO/supabase/reference-data/t151-kombi/build-package.mjs")" >/dev/null || fail "package build"
fp > "$W/fp0"; fp_is "$W/fp0" empty && pass "kombi tables empty before load (TEST state)" || fail "replica kombi tables not empty"
[ "$(adm 'select count(*) from supabase_migrations.schema_migrations')" = 14 ] && pass "replica history = 14 records" || fail "replica history"
# Synthetic customer / finance rows, so the 'unchanged' checks below are not vacuous.
adm "do \$\$ declare c uuid;t uuid;a uuid;i int; begin
 if not exists(select 1 from public.cities) then insert into public.cities(name,is_active) values('T106 Sentetik Test İl',true);
   insert into public.districts(city_id,name,is_active) select id,'T106 Sentetik Test İlçe',true from public.cities; end if;
 update public.finance_runtime_config set gate_mode='test_only',provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true where id=1;
 for i in 1..3 loop c:=gen_random_uuid();t:=gen_random_uuid();a:=gen_random_uuid();
  insert into auth.users(id)values(c),(t);
  insert into public.users(id,name,role,is_active,is_test)values(c,'T151 synthetic customer '||i,'customer',true,true),(t,'T151 synthetic technician '||i,'technician',true,true)
   on conflict(id) do update set name=excluded.name,role=excluded.role,is_active=true,is_test=true;
  insert into public.customer_profiles(user_id)values(c) on conflict do nothing;
  insert into public.technician_profiles(user_id,approval_status,is_available)values(t,'approved',true) on conflict(user_id) do update set approval_status='approved',is_available=true;
  insert into public.customer_addresses(id,customer_id,label,address_line,city_id,district_id,is_default,profile_slot)
   select a,c,'Adres 1','T151',x.id,d.id,true,1 from public.cities x join public.districts d on d.city_id=x.id order by x.id,d.id limit 1;
  insert into public.technician_service_categories(technician_id,category_id,approval_status) select t,id,'approved' from public.service_categories where code in ('painting','boiler');
  insert into public.technician_service_areas(technician_id,city_id) select t,id from public.cities order by id limit 1;
  perform public.create_iyzico_payment_pending_service_request_v3(c,'painting',a,'T151 synthetic request '||i,'T151 synthetic','t143:local','t143:t151-scenario-'||i||'-'||gen_random_uuid(),'{\"schemaVersion\":\"1\",\"category\":\"painting\"}','immediate',null,'TRY',1000*i,0,1000*i,'{}','t143:t151-scenario-'||i||':'||gen_random_uuid()||':intent');
 end loop; end \$\$;" >/dev/null || fail "synthetic finance fixtures"
pass "synthetic customers/requests/payment intents created: $(adm 'select count(*) from public.finance_payment_intents') intents"
snap > "$W/snap0"; cat_ > "$W/cat0"
t0=$(date +%s); run "$PKG" || fail "package load"; pass "package loaded in one transaction ($(( $(date +%s)-t0 ))s)"
fp > "$W/fp1"; fp_is "$W/fp1" expected && pass "fingerprint equals the full repo chain (counts + natural-key md5, 7 tables)" || fail "fingerprint mismatch"
snap > "$W/snap1"; cmp -s "$W/snap0" "$W/snap1" && pass "all non-kombi tables byte-identical (customers, finance, history)" || fail "non-kombi data changed"
cat_ > "$W/cat1"; node "$(mpath "$HERE/catalog-diff.mjs")" "$(mpath "$W/cat0")" "$(mpath "$W/cat1")" before after >/dev/null && pass "schema/ACL/function catalog unchanged (data-only package)" || { node "$(mpath "$HERE/catalog-diff.mjs")" "$(mpath "$W/cat0")" "$(mpath "$W/cat1")" before after "$(mpath "$HERE/.catalog-diff.json")"; fail "catalog changed"; }
expect_refusal T151_KOMBI_ALREADY_APPLIED "$PKG" "re-run of package"
fp > "$W/fp2"; cmp -s "$W/fp1" "$W/fp2" && pass "no duplicates after re-run" || fail "data changed on re-run"
# Rollback guards.
adm "update public.boiler_diagnostic_questions set priority=priority+1 where question_key=(select min(question_key) from public.boiler_diagnostic_questions)" >/dev/null
expect_refusal T151_ROLLBACK_REFUSED "$RB" "rollback after reference data was edited"
adm "update public.boiler_diagnostic_questions set priority=priority-1 where question_key=(select min(question_key) from public.boiler_diagnostic_questions)" >/dev/null
adm "insert into public.boiler_repair_pricing(candidate_id,operation_name) select id,'T151 synthetic pricing' from public.boiler_fault_candidates order by candidate_key limit 1" >/dev/null || fail "pricing fixture"
expect_refusal T151_ROLLBACK_REFUSED "$RB" "rollback while application rows reference kombi data"
adm "delete from public.boiler_repair_pricing where operation_name='T151 synthetic pricing'" >/dev/null
run "$RB" || fail "clean rollback"; fp > "$W/fp3"; fp_is "$W/fp3" empty && pass "rollback returns kombi tables to empty" || fail "rollback left rows"
snap > "$W/snap3"; cmp -s "$W/snap0" "$W/snap3" && pass "rollback left non-kombi tables byte-identical" || fail "rollback changed non-kombi data"
expect_refusal T151_ROLLBACK_REFUSED "$RB" "rollback on empty tables"
run "$PKG" || fail "reload after rollback"; fp > "$W/fp4"; cmp -s "$W/fp1" "$W/fp4" && pass "reload after rollback gives the identical fingerprint" || fail "reload differs"
# Wrong-target and partial-state refusals (each inside the package's own transaction; nothing persists).
adm "insert into supabase_migrations.schema_migrations(version,name,statements) values('20990101000000','t151_unexpected',array['select 1'])" >/dev/null
expect_refusal T151_TARGET_REFUSED "$RB" "rollback with an unexpected history entry"
run "$RB" >/dev/null 2>&1; adm "delete from supabase_migrations.schema_migrations where version='20990101000000'" >/dev/null
adm "update supabase_migrations.schema_migrations set name='t149_renamed' where version='20261211150000'" >/dev/null
expect_refusal T151_TARGET_REFUSED "$RB" "rollback with a changed history entry"
adm "update supabase_migrations.schema_migrations set name='t149_full_refund_terminal_close' where version='20261211150000'" >/dev/null
run "$RB" || fail "rollback before partial-state test"
adm "insert into public.official_error_codes_raw(brand,official_model,error_code,official_description,source_url,import_batch) values('T151','x','x','x','x','t151_partial')" >/dev/null
expect_refusal T151_KOMBI_PARTIAL_STATE "$PKG" "package on partially filled tables"
adm "delete from public.official_error_codes_raw where import_batch='t151_partial'" >/dev/null
adm "delete from supabase_migrations.schema_migrations where version='20261211150000'" >/dev/null
expect_refusal T151_TARGET_REFUSED "$PKG" "package with a missing history entry"
fp > "$W/fp5"; fp_is "$W/fp5" empty && pass "refused runs left kombi tables empty" || fail "refused run left data"
echo "SCENARIO PASS (replica history now has 13 records; rebuild with build-replica.sh before reuse)"
