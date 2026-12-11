#!/bin/bash
# T151 — rebuilds the "repo chain" reference database: the original project's 7 manual tables (pre-baseline.sql,
# reconstructed from supabase/README.md and the first migration's expectations) + the 1,422 Vaillant raw rows
# (supabase/reference-data/t151-kombi/source) + all committed migrations at HEAD, in order, as role postgres.
# ENV-ADAPT (logged): when pg_cron is already installed the image's supautils after-create hook fails on a
# repeated "create extension if not exists pg_cron" as role postgres; that line is a no-op there and is skipped.
# usage: tests/t151-db-alignment/build-repo-chain.sh [container-name]
set -o pipefail; export MSYS_NO_PATHCONV=1
D=${T151_DOCKER:-/d/DockerDesktop-T111/app/resources/bin/docker.exe}
IMAGE=${T151_IMAGE:-public.ecr.aws/supabase/postgres:17.11.0.002}
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../.." && pwd); C=${1:-hizmetpey-t151-audit-20261211}
case "$C" in hizmetpey-t151-*) ;; *) echo "refusing container name $C"; exit 2;; esac
GREPO=$(if command -v cygpath >/dev/null; then cygpath -m "$REPO"; else echo "$REPO"; fi)
CSV="$REPO/supabase/reference-data/t151-kombi/source/vaillant_v1_raw_1422.csv"; LOG="$HERE/.repo-chain.log"
if "$D" inspect "$C" >/dev/null 2>&1; then "$D" rm -f "$C" >/dev/null; fi
PW=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")
"$D" run -d --name "$C" --network none -e POSTGRES_PASSWORD="$PW" "$IMAGE" postgres -D /etc/postgresql >/dev/null || exit 1
for i in $(seq 1 80); do s=$("$D" inspect -f '{{.State.Health.Status}}' "$C"); [ "$s" = healthy ] && break; sleep 3; done
[ "$s" = healthy ] || { echo "container unhealthy"; exit 1; }
"$D" exec -i "$C" psql -X -q -v ON_ERROR_STOP=1 -U supabase_admin -d postgres < "$HERE/platform-stub.sql" || exit 1
"$D" exec -i "$C" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres < "$HERE/pre-baseline.sql" || exit 1
sed '1s/^\xEF\xBB\xBF//' "$CSV" | "$D" exec -i "$C" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres -c "\copy public.official_error_codes_raw(brand,official_model,error_code,official_description,official_action,source_url,import_batch) from stdin with (format csv, header true)" || exit 1
: > "$LOG"; n=0
for f in $(git -C "$GREPO" ls-tree --name-only HEAD supabase/migrations/ | grep '\.sql$' | sort); do n=$((n+1))
  sqlsrc() { git -C "$GREPO" show HEAD:$f; }
  if [ "$(sqlsrc | grep -ci 'create extension if not exists pg_cron')" != 0 ] && [ "$("$D" exec "$C" psql -X -At -U supabase_admin -d postgres -c "select count(*) from pg_extension where extname='pg_cron'")" = 1 ]; then
    echo "ENV-ADAPT skip no-op 'create extension if not exists pg_cron' in $(basename $f)" >> "$LOG"
    sqlsrc() { git -C "$GREPO" show HEAD:$f | grep -vi '^\s*create extension if not exists pg_cron'; }
  fi
  if sqlsrc | "$D" exec -i "$C" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres > "$HERE/.last-error" 2>&1; then echo "OK $n $(basename $f)" >> "$LOG"
  else echo "FAIL $n $(basename $f)"; grep -m4 -E "ERROR|CONTEXT" "$HERE/.last-error"; exit 1; fi
done
rm -f "$HERE/.last-error"; echo "repo chain $C: $(grep -c ^OK "$LOG")/104 migrations applied; $(grep -c ENV-ADAPT "$LOG") ENV-ADAPT"
