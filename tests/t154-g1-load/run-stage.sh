#!/bin/bash
# T154 G1 load stage on the local network-less finance target. usage: run-stage.sh <name> <clients> <tx-per-client>
# Prints throughput, latency p50/p95/p99 (ms, from per-transaction pgbench log), failures and deadlocks.
export MSYS_NO_PATHCONV=1
C=hizmetpey-t154-g1-finance; N=$1; CL=$2; T=$3
q(){ docker exec $C psql -X -At -U supabase_admin -d postgres -c "$1"; }
dl0=$(q "select deadlocks from pg_stat_database where datname='postgres'")
docker exec $C sh -c "rm -f /tmp/ld_$N*; cd /tmp && pgbench -n -U supabase_admin -d postgres -c $CL -j $CL -t $T -l --log-prefix=/tmp/ld_$N -f /tmp/lifecycle.pgbench 2>&1" | grep -E "tps|failed|processed|latency average" | sed 's/^/  /'
dl1=$(q "select deadlocks from pg_stat_database where datname='postgres'")
docker exec $C sh -c "cat /tmp/ld_$N* | awk '{print \$3/1000}' | sort -n | awk '{a[NR]=\$1} END{printf \"  n=%d p50=%.1fms p95=%.1fms p99=%.1fms max=%.1fms\n\",NR,a[int(NR*0.5)],a[int(NR*0.95)],a[int(NR*0.99)],a[NR]}'"
echo "  deadlocks_delta=$((dl1-dl0))"
