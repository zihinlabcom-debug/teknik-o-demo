#!/bin/bash
# T152 — security migration regression on a fresh, isolated Hosted TEST replica (network none):
# build replica from committed history -> permission check on the pre-migration state (migration applied inside a
# rolled-back transaction) -> apply the T152 migration for real (not recorded in history, so the T151 scenario's
# 14-record check stays meaningful) and rerun it ->
# full T151 kombi + finance scenario. Never touches a hosted project.
set -o pipefail; export MSYS_NO_PATHCONV=1
D=${T151_DOCKER:-/d/DockerDesktop-T111/app/resources/bin/docker.exe}
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../.." && pwd); C=${1:-hizmetpey-t151-t152int-20261211}
case "$C" in hizmetpey-t151-t152*) ;; *) echo "refusing container name $C"; exit 2;; esac
MIG="$REPO/supabase/migrations/20261211160000_t152_revoke_app_role_table_maintenance_privileges.sql"
bash "$REPO/tests/t151-db-alignment/build-replica.sh" "$C" || { echo "FAIL replica build"; exit 1; }
mpath(){ if command -v cygpath >/dev/null; then cygpath -m "$1"; else echo "$1"; fi; }
"$D" cp "$(mpath "$MIG")" "$C:/tmp/t152-migration.sql" >/dev/null || exit 1; "$D" cp "$(mpath "$HERE/permission-check.sql")" "$C:/tmp/t152-check.sql" >/dev/null || exit 1
out=$("$D" exec "$C" psql -X -At -U supabase_admin -d postgres -c "begin;" -c "\i /tmp/t152-check.sql" -c "rollback;" 2>&1)
echo "$out" | grep -E "\|(PASS|FAIL)\|" | sed 's/^/  /'
echo "$out" | grep -qE "^0\|12$" && echo "PASS permission check 12/12" || { echo "FAIL permission check"; exit 1; }
"$D" exec -i "$C" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres < "$MIG" || { echo "FAIL T152 migration"; exit 1; }
echo "PASS T152 migration applied as postgres"
"$D" exec -i "$C" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres < "$MIG" || { echo "FAIL T152 migration rerun"; exit 1; }
echo "PASS T152 migration rerun is a no-op"
bash "$REPO/tests/t151-db-alignment/scenario.sh" "$C"
