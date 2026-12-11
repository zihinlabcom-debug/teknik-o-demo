#!/bin/bash
# T151 — builds an isolated local replica of Supabase Hosted TEST from committed files only:
# supabase/hosted-test/history/*.json (the 14 applied records, byte-exact) applied in order, each in one transaction
# as role postgres, and recorded in supabase_migrations.schema_migrations exactly as Hosted TEST stores them.
# The container has --network none and a random password; only names starting with hizmetpey-t151- are accepted.
# usage: tests/t151-db-alignment/build-replica.sh [container-name]
# T152: records after REPLICA_HEAD (default 20261211150000, the state the T151 packages are pinned to) are skipped;
# set REPLICA_HEAD=99999999999999 to replicate the full current TEST history.
set -o pipefail; export MSYS_NO_PATHCONV=1
D=${T151_DOCKER:-/d/DockerDesktop-T111/app/resources/bin/docker.exe}
REPLICA_HEAD=${REPLICA_HEAD:-20261211150000}
IMAGE=${T151_IMAGE:-public.ecr.aws/supabase/postgres:17.11.0.002}
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../.." && pwd); C=${1:-hizmetpey-t151-replica-20261211}
case "$C" in hizmetpey-t151-*) ;; *) echo "refusing container name $C (must start with hizmetpey-t151-)"; exit 2;; esac
mpath(){ if command -v cygpath >/dev/null; then cygpath -m "$1"; else echo "$1"; fi; }
if "$D" inspect "$C" >/dev/null 2>&1; then "$D" rm -f "$C" >/dev/null; fi
PW=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")
"$D" run -d --name "$C" --network none -e POSTGRES_PASSWORD="$PW" "$IMAGE" postgres -D /etc/postgresql >/dev/null || exit 1
for i in $(seq 1 80); do s=$("$D" inspect -f '{{.State.Health.Status}}' "$C"); [ "$s" = healthy ] && break; sleep 3; done
[ "$s" = healthy ] || { echo "container unhealthy"; exit 1; }
"$D" exec -i "$C" psql -X -q -v ON_ERROR_STOP=1 -U supabase_admin -d postgres < "$HERE/platform-stub.sql" || exit 1
n=0
for j in $(ls "$REPO/supabase/hosted-test/history"/*.json | sort); do b=$(basename "$j" .json)
  [ "${b:0:14}" \> "$REPLICA_HEAD" ] && continue
  node -e "const s=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));process.stdout.write('begin;\n'+s.join(';\n')+';\ncommit;\n')" "$(mpath "$j")" \
    | "$D" exec -i "$C" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres > /dev/null 2>"$HERE/.last-error" \
    || { echo "FAIL $b"; grep -m4 -E "ERROR|CONTEXT" "$HERE/.last-error"; exit 1; }
  node -e "
const fs=require('fs'),p=require('path');const j=process.argv[1];const st=JSON.parse(fs.readFileSync(j,'utf8'));
const b=p.basename(j,'.json');const q=s=>\"'\"+s.replace(/'/g,\"''\")+\"'\";
process.stdout.write('create schema if not exists supabase_migrations;\ncreate table if not exists supabase_migrations.schema_migrations(version text primary key, statements text[], name text, created_by text, idempotency_key text, rollback text[]);\n'
 +'insert into supabase_migrations.schema_migrations(version,statements,name) values('+q(b.slice(0,14))+',array['+st.map(q).join(',')+']::text[],'+q(b.slice(15))+');\n');" "$(mpath "$j")" \
    | "$D" exec -i "$C" psql -X -q -v ON_ERROR_STOP=1 -U supabase_admin -d postgres 2>/dev/null || { echo "FAIL history $b"; exit 1; }
  n=$((n+1))
done
rm -f "$HERE/.last-error"
echo "replica $C ready: $n history records applied"
