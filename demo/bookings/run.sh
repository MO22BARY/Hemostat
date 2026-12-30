#!/bin/sh
# A race that only shows when two requests overlap, and an N+1 on SQLite, which has no connection to
# stand in. Needs node 22.13 or newer and a built `hemostat`: demo/bookings/run.sh ./hemostat
set -eu
bin=$(realpath "${1:-./hemostat}")
here=$(dirname "$(realpath "$0")")
work=$(mktemp -d)
base=${BOOKINGS_PORT:-3960}
racy=http://127.0.0.1:$base
fixed=http://127.0.0.1:$((base + 1))
looped=http://127.0.0.1:$((base + 2))
proxy=$((base + 3))
pids=
cleanup() { for p in $pids; do kill "$p" 2>/dev/null || true; done; rm -rf "$work"; }
trap cleanup EXIT INT TERM
cd "$work"
expect() {
  want=$1; shift
  code=0; "$@" || code=$?
  [ "$code" = "$want" ] || { echo "FAILED: exit $code, expected $want: $*" >&2; exit 1; }
}
up() { node -e '(async()=>{for(let i=0;i<100;i++){const s=require("net").connect(+process.argv[1],"127.0.0.1");if(await new Promise(r=>{s.on("connect",()=>r(1));s.on("error",()=>r(0))})){s.destroy();process.exit(0)}await new Promise(r=>setTimeout(r,50))}process.exit(1)})()' "$1"; }
start() { # start BUILD PORT SQLITE_PORT
  BOOKINGS_BUILD=$1 HEMOSTAT_SQLITE=$3 node --no-warnings "$here/bookings.mjs" "$2" & pids="$pids $!"
}

echo "== record 122 requests, two of which overlap and collide"
start racy "$base" $((base + 10))
"$bin" record --listen ":$proxy" --target "$racy" --sqlite-listen ":$((base + 10))" --out race.trace & rec=$!
pids="$pids $rec"
up "$base"; up "$proxy"
# shellcheck disable=SC2016 # the ${} are JavaScript
node -e '
const call = (method, path, name) => fetch(process.argv[1] + path, { method, body: name && JSON.stringify({ name }) }).then(async (r) => (await r.text(), r.status));
for (let i = 1; i <= 120; i++) {
  if (i % 12 === 0) await call("POST", `/seats/${i / 6}/book`, "ada");
  else if (i === 70) console.log("both want seat 39:", await Promise.all([call("POST", "/seats/39/book", "bob"), call("GET", "/seats"), call("POST", "/seats/39/book", "eve")]));
  else await call("GET", "/seats");
}' "http://127.0.0.1:$proxy"
kill -INT "$rec"; wait "$rec"

echo; echo "== one request at a time the failure is gone: exit 2, nothing to shrink"
expect 2 "$bin" shrink race.trace --target "$racy" --reset-url "$racy/__reset" --out none.trace

echo; echo "== with the overlaps kept it comes back, and shrinks to the two that collide: exit 1"
expect 1 "$bin" shrink race.trace --target "$racy" --reset-url "$racy/__reset" --overlap --out race_min.trace --json | tee shrink.json
grep -q '"requests_after":2' shrink.json

echo; echo "== the fixed build answers 409 to whoever comes second, and never 500"
start fixed $((base + 1)) $((base + 11)); up $((base + 1))
expect 1 "$bin" replay race_min.trace --target "$fixed" --overlap --no-latency | tee fixed.txt
grep -q -- '-> 409' fixed.txt
if grep -q -- '-> 500' fixed.txt; then echo "FAILED: the fixed build answered 500" >&2; exit 1; fi
expect 2 "$bin" shrink race_min.trace --target "$fixed" --reset-url "$fixed/__reset" --overlap --out none.trace

echo; echo "== the same JSON from a build that asks SQLite once per seat: exit 1"
start looped $((base + 2)) $((base + 12)); up $((base + 2))
expect 1 "$bin" replay race.trace --target "$looped" --sqlite-listen ":$((base + 12))" --no-latency --out report.jsonl
grep -q '"n_plus_one"' report.jsonl

echo; echo "the race and the SQLite N+1 were both caught"
