#!/usr/bin/env bash
# T154: the R2/R3 race tests share one throwaway, network-less clone and must run in this order:
#   1. t154-r2-journal.mjs --race   commits the synthetic rows (second job, approved assignment) the others need
#   2. t154-r2-approval-race.mjs    a refund decision in one session blocks an approval insert in another
#   3. t154-r3-reviewed-flow.mjs    decision -> SQL claim -> real client/adapter -> signed synthetic transport (TS loader)
#   4. t154-g11-approval-refund-race.mjs  an approval that starts first holds a concurrent refund decision (and the reverse)
# Running 2 or 3 on their own (or on a per-test replica) fails before any assertion: that is a harness error, not a
# finance result. The clone is removed at the end; it never has a network.
# Usage (repo root): bash supabase/tests/run-t154-race-chain.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1
C=hizmetpey-t151-r2codex
docker rm -f "$C" >/dev/null 2>&1 || true
trap 'docker rm -f "$C" >/dev/null 2>&1 || true' EXIT
docker run -d --name "$C" --network none -e POSTGRES_PASSWORD="$(openssl rand -hex 16)" t154-g1-base:tmp postgres -D /etc/postgresql >/dev/null
for _ in $(seq 1 60); do [ "$(docker inspect -f '{{.State.Health.Status}}' "$C")" = healthy ] && break; sleep 2; done
node supabase/tests/t154-replica-history.mjs "$C" >/dev/null 2>&1
docker exec "$C" psql -X -q -U postgres -d postgres -c "update public.finance_runtime_config set gate_mode='test_only',provider='iyzico',environment='sandbox',iyzico_sandbox_enabled=true where id=1" >/dev/null
echo "history: $(docker exec "$C" psql -X -qAt -U supabase_admin -d postgres -c "select count(*)||'/'||max(version) from supabase_migrations.schema_migrations")"
node supabase/tests/t154-r2-journal.mjs --race
node supabase/tests/t154-r2-approval-race.mjs
node --import ./tests/register-typescript.mjs supabase/tests/t154-r3-reviewed-flow.mjs
node supabase/tests/t154-g11-approval-refund-race.mjs
echo "T154 race chain PASS"
