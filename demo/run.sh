#!/bin/sh
# The whole story against a real server, checked at every step. Needs node and a built `hemostat`:
#   blood build hemostat.cli.main --release -o hemostat && demo/run.sh ./hemostat
set -eu
bin=$(realpath "${1:-./hemostat}")
here=$(dirname "$(realpath "$0")")
work=$(mktemp -d)
base=${SHOP_PORT:-3900}
buggy=http://127.0.0.1:$base
fixed=http://127.0.0.1:$((base + 1))
renamed=http://127.0.0.1:$((base + 2))
proxy=$((base + 3))
pids=
cleanup() { for p in $pids; do kill "$p" 2>/dev/null || true; done; rm -rf "$work"; }
trap cleanup EXIT INT TERM
cd "$work"

# Runs a command that must end with the given code.
expect() {
  want=$1; shift
  code=0; "$@" || code=$?
  [ "$code" = "$want" ] || { echo "FAILED: exit $code, expected $want: $*" >&2; exit 1; }
}
reset() { node -e 'fetch(process.argv[1]+"/__reset",{method:"POST"}).then(r=>process.exit(r.status===204?0:1))' "$1"; }
up() { node -e '(async()=>{for(let i=0;i<100;i++){const s=require("net").connect(+process.argv[1],"127.0.0.1");if(await new Promise(r=>{s.on("connect",()=>r(1));s.on("error",()=>r(0))})){s.destroy();process.exit(0)}await new Promise(r=>setTimeout(r,50))}process.exit(1)})()' "$1"; }
record() { # record OUT [traffic args]
  out=$1; shift
  reset "$buggy"
  "$bin" record --listen ":$proxy" --target "$buggy" --out "$out" & rec=$!
  pids="$pids $rec"
  up "$proxy"
  node "$here/traffic.mjs" "http://127.0.0.1:$proxy" "$@"
  kill -INT "$rec"; wait "$rec"
}

SHOP_BUILD=buggy node "$here/shop.mjs" "$base" & pids="$pids $!"
SHOP_BUILD=fixed node "$here/shop.mjs" $((base + 1)) & pids="$pids $!"
SHOP_BUILD=renamed node "$here/shop.mjs" $((base + 2)) & pids="$pids $!"
up "$base"; up $((base + 1)); up $((base + 2))

echo; echo "== 1. record 500 requests, one of which fails"
record session.trace 500

echo; echo "== 2. the same build answers the same: exit 0"
reset "$buggy"
expect 0 "$bin" replay session.trace --target "$buggy" --ignore-fields id --no-latency

echo; echo "== 3. a build that renamed a field: exit 1"
expect 1 "$bin" replay session.trace --target "$renamed" --ignore-fields id --no-latency --out diff_report.jsonl
[ "$(tail -n 1 diff_report.jsonl | grep -c summary)" = 1 ]

echo; echo "== 4. 500 requests shrink to 3: exit 1"
expect 1 "$bin" shrink session.trace --target "$buggy" --match-status 500 --reset-url "$buggy/__reset" --out minimal_repro.trace --json | tee shrink.json
grep -q '"requests_after":3' shrink.json

echo; echo "== 5. the three requests pass on the fixed build, which the report shows as 500 -> 404"
expect 1 "$bin" replay minimal_repro.trace --target "$fixed" --ignore-fields id --no-latency

echo; echo "== 6. healthy traffic, broken only by reordering: a seed finds it, shrink cuts it down"
record healthy.trace 400 healthy
reset "$buggy"
expect 1 "$bin" chaos healthy.trace --target "$buggy" --seed 42 --reorder 3 --save chaos.trace
expect 1 "$bin" shrink chaos.trace --target "$buggy" --match-status 500 --reset-url "$buggy/__reset" --out chaos_min.trace
reset "$fixed"
expect 0 "$bin" chaos chaos_min.trace --target "$fixed"

echo; echo "== 7. a run that cannot happen leaves no report: exit 2"
echo stale > gone.jsonl
expect 2 "$bin" replay session.trace --target http://127.0.0.1:1 --out gone.jsonl
[ ! -e gone.jsonl ]

echo; echo "== 8. the same operations for an AI agent, over MCP"
expect 0 node "$here/mcp_check.mjs" "$bin" session.trace "$buggy"

echo; echo "all steps behaved as expected"
