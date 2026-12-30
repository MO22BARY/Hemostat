#!/bin/sh
# Records the blog with its SQL and Redis commands, then catches two builds that answer the same JSON
# with an N+1, one against each.
# Needs node, docker and a built `hemostat`: demo/blog/run.sh ./hemostat
set -eu
bin=$(realpath "${1:-./hemostat}")
here=$(dirname "$(realpath "$0")")
[ -d "$here/node_modules/redis" ] || (cd "$here" && npm install --no-audit --no-fund)
work=$(mktemp -d)
db=hemostat-demo-pg-$$
cache=hemostat-demo-redis-$$
pids=
cleanup() { for p in $pids; do kill "$p" 2>/dev/null || true; done; docker rm -f "$db" "$cache" >/dev/null 2>&1 || true; rm -rf "$work"; }
trap cleanup EXIT INT TERM
cd "$work"
expect() {
  want=$1; shift
  code=0; "$@" || code=$?
  [ "$code" = "$want" ] || { echo "FAILED: exit $code, expected $want: $*" >&2; exit 1; }
}

docker run -d --name "$db" -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:5439:5432 postgres:17-alpine >/dev/null
docker run -d --name "$cache" -p 127.0.0.1:6389:6379 redis:7-alpine >/dev/null
ready=0
for _ in $(seq 100); do
  # Over TCP: the image's first-start server listens on its socket only.
  if docker exec "$db" pg_isready -q -h 127.0.0.1; then ready=1; break; fi
  sleep 0.2
done
[ "$ready" = 1 ] || { echo "FAILED: PostgreSQL did not start" >&2; exit 1; }
docker exec -i "$db" psql -q -U postgres < "$here/seed.sql"

echo "== record: HTTP on 3943 -> 3940, SQL on 5440 -> 5439, Redis on 6390 -> 6389"
"$bin" record --listen :3943 --target http://127.0.0.1:3940 --pg-listen :5440 --pg-target 127.0.0.1:5439 --redis-listen :6390 --redis-target 127.0.0.1:6389 --out blog.trace & rec=$!
pids="$pids $rec"
PGPORT=5440 REDISPORT=6390 BLOG_BUILD=joined node "$here/blog.mjs" 3940 & pids="$pids $!"
sleep 1
node -e '
const get = (p) => fetch("http://127.0.0.1:3943" + p).then((r) => (r.ok ? r.text() : Promise.reject(p)));
for (let i = 1; i <= 10; i++) { await get("/posts?limit=" + i * 5); await get("/count"); }
await Promise.all([1, 2, 3, 4].map((i) => get("/posts?limit=" + i)));' --input-type=module
kill -INT "$rec"; wait "$rec"

echo; echo "== the same build: exit 0"
expect 0 "$bin" replay blog.trace --target http://127.0.0.1:3940 --pg-listen :5440 --pg-target 127.0.0.1:5439 --redis-listen :6390 --redis-target 127.0.0.1:6389 --no-latency

echo; echo "== the same JSON from an N+1 build: exit 1"
PGPORT=5441 BLOG_BUILD=looped node "$here/blog.mjs" 3941 & pids="$pids $!"
sleep 1
expect 1 "$bin" replay blog.trace --target http://127.0.0.1:3941 --pg-listen :5441 --pg-target 127.0.0.1:5439 --no-latency --out report.jsonl
grep -q '"n_plus_one"' report.jsonl

echo; echo "== the same JSON from a build that asks Redis once per post: exit 1"
"$bin" record --listen :3944 --target http://127.0.0.1:3942 --pg-listen :5442 --pg-target 127.0.0.1:5439 --redis-listen :6391 --redis-target 127.0.0.1:6389 --out warmup.trace & rec=$!
pids="$pids $rec"
PGPORT=5442 REDISPORT=6391 BLOG_BUILD=chatty node "$here/blog.mjs" 3942 & pids="$pids $!"
sleep 1
kill -INT "$rec"; wait "$rec"
expect 1 "$bin" replay blog.trace --target http://127.0.0.1:3942 --pg-listen :5442 --pg-target 127.0.0.1:5439 --redis-listen :6391 --redis-target 127.0.0.1:6389 --no-latency --out redis.jsonl
grep '"n_plus_one"' redis.jsonl | grep -q 'GET author:?'
cp blog.trace report.jsonl "${KEEP:-/dev/null}" 2>/dev/null || true
echo; echo "both were caught although every response body is identical"
