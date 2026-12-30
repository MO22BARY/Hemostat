#!/bin/sh
# Records, replays and shrinks where a script cannot send Ctrl-C, as in Git Bash on Windows. The
# recorder is killed instead, which it has to survive. Needs node: ci/smoke.sh ./hemostat.exe
set -eu
bin=$1
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
pids=
cleanup() { for p in $pids; do kill -9 "$p" 2>/dev/null || true; done; }
trap cleanup EXIT
case $bin in /*) ;; *) bin=$PWD/$bin ;; esac
cd "$work"
expect() {
  want=$1; shift
  code=0; "$@" || code=$?
  [ "$code" = "$want" ] || { echo "FAILED: exit $code, expected $want: $*" >&2; exit 1; }
}

node "$root/demo/shop.mjs" 3930 & pids="$pids $!"
"$bin" record --listen :3931 --target http://127.0.0.1:3930 --out session.trace & rec=$!
pids="$pids $rec"
sleep 2
node "$root/demo/traffic.mjs" http://127.0.0.1:3931 300
sleep 1
kill -9 "$rec"
sleep 1
curl -fsS -X POST http://127.0.0.1:3930/__reset
expect 0 "$bin" replay session.trace --target http://127.0.0.1:3930 --ignore-fields id --no-latency
expect 1 "$bin" shrink session.trace --target http://127.0.0.1:3930 --reset-url http://127.0.0.1:3930/__reset --json | tee shrink.json
grep -q '"requests_after":3' shrink.json
echo "recorded, replayed and shrunk"
