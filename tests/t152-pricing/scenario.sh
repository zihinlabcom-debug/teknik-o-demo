#!/bin/bash
# T152 — local test of the boiler pricing package path on an isolated Hosted TEST replica (network none).
# Prices used here are SYNTHETIC TEST VALUES, never real tariffs, and never leave the container.
set -o pipefail; export MSYS_NO_PATHCONV=1
D=${T151_DOCKER:-/d/DockerDesktop-T111/app/resources/bin/docker.exe}
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../.." && pwd); C=${1:-hizmetpey-t151-t152loc-20261211}
case "$C" in hizmetpey-t151-t152*) ;; *) echo "refusing container name $C"; exit 2;; esac
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
mpath(){ if command -v cygpath >/dev/null; then cygpath -m "$1"; else echo "$1"; fi; }
adm(){ "$D" exec "$C" psql -X -At -q -v ON_ERROR_STOP=1 -U supabase_admin -d postgres -c "$1"; }
run(){ "$D" exec -i "$C" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres < "$1" > "$W/out" 2>&1; }
pass(){ echo "PASS $*"; }; fail(){ echo "FAIL $*"; grep -m3 -E "ERROR" "$W/out" 2>/dev/null | cut -c1-250; exit 1; }
[ "$(adm 'select count(*) from public.boiler_fault_candidates')" = 0 ] || fail "kombi tables must start empty"
run "$REPO/output/t151/t151_kombi_reference_data.sql" || fail "kombi package load"; pass "kombi reference data loaded"
k1=$(adm "select candidate_key from public.boiler_fault_candidates where verification_status='verified' order by candidate_key limit 1")
k2=$(adm "select candidate_key from public.boiler_fault_candidates where verification_status='verified' order by candidate_key offset 1 limit 1")
H=$(head -1 "$REPO/supabase/reference-data/t152-boiler-pricing/pricing-template.csv" | tr -d '\r')
printf '%s\n%s,Sentetik test işlemi 1,range,100,200,false,,,,50,,,SENTETİK TEST — gerçek fiyat değildir\n%s,Sentetik test işlemi 2,onsite_required,,,,,,,,,,SENTETİK TEST — gerçek fiyat değildir\n' "$H" "$k1" "$k2" > "$W/p.csv"
node "$(mpath "$REPO/supabase/reference-data/t152-boiler-pricing/build-pricing.mjs")" "$(mpath "$W/p.csv")" "$(mpath "$W/p.sql")" >/dev/null || fail "builder"
run "$W/p.sql" || fail "pricing package"; [ "$(adm 'select count(*) from public.boiler_repair_pricing')" = 2 ] && pass "2 synthetic rules inserted" || fail "rule count"
run "$W/p.sql" || fail "pricing package rerun"; [ "$(adm 'select count(*) from public.boiler_repair_pricing')" = 2 ] && pass "rerun is a no-op" || fail "rerun duplicated"
[ "$(adm "select count(*) from public.boiler_repair_pricing p join public.boiler_fault_candidates c on c.id=p.candidate_id where c.candidate_key='$k1' and p.is_active and (p.valid_from is null or p.valid_from<=current_date) and (p.valid_until is null or p.valid_until>=current_date)")" = 1 ] && pass "engine lookup sees exactly one current rule for candidate 1" || fail "lookup"
sed "s/,100,200,/,100,300,/" "$W/p.csv" > "$W/q.csv"; node "$(mpath "$REPO/supabase/reference-data/t152-boiler-pricing/build-pricing.mjs")" "$(mpath "$W/q.csv")" "$(mpath "$W/q.sql")" >/dev/null
if run "$W/q.sql"; then fail "changed rule accepted silently"; fi; grep -q T152_PRICING_CONFLICT "$W/out" && pass "changed rule -> T152_PRICING_CONFLICT (no silent overwrite)" || fail "conflict code"
sed "s/^$k1,/no_such_candidate,/" "$W/p.csv" > "$W/r.csv"; node "$(mpath "$REPO/supabase/reference-data/t152-boiler-pricing/build-pricing.mjs")" "$(mpath "$W/r.csv")" "$(mpath "$W/r.sql")" >/dev/null
if run "$W/r.sql"; then fail "unknown key accepted"; fi; grep -q "unknown or unverified candidate_key" "$W/out" && pass "unknown candidate_key refused" || fail "unknown key code"
[ "$(adm 'select count(*) from public.boiler_repair_pricing')" = 2 ] && pass "refused runs changed nothing" || fail "refused run wrote"
out=$("$D" exec -i "$C" psql -X -At -U supabase_admin -d postgres < "$REPO/supabase/reference-data/t152-boiler-pricing/pricing-gap-report.sql" | head -3)
[ -n "$out" ] && pass "pricing gap report runs: $(echo $out | cut -c1-120)" || fail "gap report"
adm "delete from public.boiler_repair_pricing where source_type='t152_business_approved_csv'" >/dev/null; pass "synthetic rules removed from the local replica"
echo "PRICING SCENARIO PASS"
