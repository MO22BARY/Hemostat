#!/usr/bin/env bash
# Runs the body of the GitHub Action against the demo shop, the way a runner would.
set -euo pipefail
bin=$(realpath "${1:-./hemostat}")
root=$(dirname "$(dirname "$(realpath "$0")")")
work=$(mktemp -d)
pids=()
trap 'kill "${pids[@]}" 2>/dev/null || true; rm -rf "$work"' EXIT
cd "$work"
SHOP_BUILD=buggy node "$root/demo/shop.mjs" 3920 & pids+=($!)
SHOP_BUILD=renamed node "$root/demo/shop.mjs" 3921 & pids+=($!)
"$bin" record --listen :3922 --target http://127.0.0.1:3920 --out session.trace & recorder=$!
sleep 1
node "$root/demo/traffic.mjs" http://127.0.0.1:3922 200 healthy
kill -INT "$recorder"; wait "$recorder"

action() { # action WANTED_EXIT TARGET [VAR=value...]
  local want=$1 target=$2 code=0; shift 2
  : > output; : > summary
  env HEMOSTAT="$bin" TRACE=session.trace TARGET="$target" IGNORE_FIELDS=id RUNNER_TEMP="$work" \
    GITHUB_OUTPUT="$work/output" GITHUB_STEP_SUMMARY="$work/summary" "$@" "$root/ci/replay.sh" > log 2>&1 || code=$?
  [ "$code" = "$want" ] || { cat log; echo "FAILED: exit $code, expected $want"; exit 1; }
}
curl -fsS -X POST http://127.0.0.1:3920/__reset
action 0 http://127.0.0.1:3920
grep -q '^changed=false' output; grep -q 'no differences' summary
action 1 http://127.0.0.1:3921 "HEADERS=X-One: 1
X-Two: 2"
grep -q '^changed=true' output; grep -q 'behaviour changed' summary; grep -q '^::error::' log
test -s "$(sed -n 's/^report=//p' output)"
action 0 http://127.0.0.1:3921 FAIL_ON_DIFFERENCE=false
grep -q '^changed=true' output
action 2 http://127.0.0.1:3929 WAIT_SECONDS=1
echo "the action behaves as documented"
