<img src="assets/icon.svg" width="64" height="64" alt="">

# Hemostat

Hemostat records the traffic of an HTTP service, sends it to another build, and reports what changed. When a recording ends in a failure, it cuts the recording down to the few requests that cause it.

```console
$ hemostat shrink session.trace --target http://127.0.0.1:3900 --reset-url http://127.0.0.1:3900/__reset
POST /carts/:id/pay answered 500
500 requests reduced to 3 in 11 runs, saved to minimal_repro.trace

  #152 POST /carts
  #302 DELETE /carts/60e1054a-c3f3-4ae2-a251-113f88371955
  #452 POST /carts/60e1054a-c3f3-4ae2-a251-113f88371955/pay
```

It is one 7 MB executable that needs only the C library, written in [Blood](https://github.com/anomalyco/blood). There is a [short video](assets/demo.mp4) of a whole run.

## Install

Download the archive for your system from the [releases](https://github.com/MO22BARY/hemostat/releases), check it against `SHA256SUMS.txt`, and put `hemostat` on your `PATH`.

To build it, install Blood 0.0.26 and Clang 16 or newer, then:

```sh
cd cli && blood build --release -o ../hemostat
```

Linux on x86-64 is where Hemostat was developed and tested. The macOS and Windows builds come from CI and have had far less use.

## Record

Put Hemostat between the clients and the server:

```sh
hemostat record --listen :8080 --target http://127.0.0.1:3000 --out session.trace
```

Requests go through as they arrive, so ones that overlap still overlap. Ctrl-C ends the recording. If the process is killed instead, the trace still opens and lacks about the last 0.2 seconds.

`:8080` accepts connections from this machine only. Use `0.0.0.0:8080` to accept them from others.

Add the database to record which SQL each request ran:

```sh
hemostat record --listen :8080 --target http://127.0.0.1:3000 \
  --pg-listen :5433 --pg-target 127.0.0.1:5432
```

Then start the server with its database port set to 5433. Only the shape of each statement is kept, such as `SELECT name FROM authors WHERE id = ?`.

Redis works the same way with `--redis-listen :6380 --redis-target 127.0.0.1:6379`. Of each command the name and the leading words of its key are kept, such as `GET user:?`.

SQLite runs inside the server, so there is no connection to stand in. Add `--sqlite-listen :5480` and a hook in the server that reports each statement: [`report.mjs`](examples/sqlite/report.mjs) for Node, [`report.py`](examples/sqlite/report.py) for Python. For any other language or embedded database, send one JSON object per line to that port, before you answer the request:

```json
{"sql": "SELECT name FROM seats WHERE id = ?", "us": 40, "rows": 1}
```

Only `sql` is required. `replay` takes the same database options.

### Secrets

Passwords, tokens, cookies, API keys and similar values are replaced with `[REDACTED]` before anything is written. Hemostat finds them by field name, by header, and by known shapes such as `sk-…` or a JWT. A test [proves](docs/redactor-proof.md) that how the network splits the data cannot let one through.

It cannot recognise a secret in a field with an ordinary name. Name such fields with `--redact-keys internal_ref,legacy_code`. Look through a trace before you share it.

## Replay

```sh
hemostat replay session.trace --target http://127.0.0.1:3001
```

```
GET /products/:id
  $.name removed (was "Product 1")  (289 times, first #3)
  $.title added: "Product 1"  (289 times, first #3)
```

Replay sends the requests one at a time, in order. It compares status, JSON field by field, content type, p50 and p95 latency per endpoint and, if recorded, SQL:

```
GET /posts
  query now runs 5 times (was 0): SELECT name FROM authors WHERE id = ?  (13 times, first #1)
```

Ids, cookies and tokens the new build hands out replace the recorded ones in later requests, so a login or a created cart keeps working.

| Option | Use |
| --- | --- |
| `--overlap` | Send requests at the same time where the recorded ones overlapped |
| `--ignore-fields id,$.meta.at` | Leave out fields that differ on every run |
| `--header 'Authorization: Bearer …'` | Send a working credential in place of a masked one |
| `--no-latency`, `--max-latency-ratio 1.5` | Skip the latency comparison, or loosen it |
| `--out report.jsonl`, `--json` | Write the report as JSON lines |

**Replaying repeats every POST and DELETE.** Point it at a test copy, never at production.

## Shrink

```sh
hemostat shrink session.trace --target http://127.0.0.1:3000 --match-status 500 \
  --reset-cmd 'docker compose restart api'
```

Hemostat replays parts of the trace until no request can be left out, then confirms the result three times. Each try must start from the same state: give `--reset-url` (it gets a POST) or `--reset-cmd`. The result is a trace, so `replay` tells you when the bug is fixed.

Some failures need two requests at the same moment, such as two customers booking one seat. Add `--overlap`:

```console
$ hemostat shrink race.trace --target http://127.0.0.1:3960 --reset-url http://127.0.0.1:3960/__reset --overlap
POST /seats/:id/book answered 500
122 requests reduced to 2 in 7 runs with overlaps kept, saved to minimal_repro.trace

  #70 POST /seats/39/book
  #72 POST /seats/39/book
```

A request then waits only for the ones that had been answered before it began, and follows the others at the recorded distance. A race is not lost every time, so each sequence gets 10 attempts before it counts as passing. Raise `--attempts` for a rarer one. Replay the result with `--overlap` too.

## Chaos

```sh
hemostat chaos session.trace --target http://127.0.0.1:3000 --seed 42 --reorder 3 --retry-rate 0.05 --save broken.trace
```

This replays with requests delayed, lost, sent twice or moved, and reports what broke. The same seed gives the same faults. `--save` keeps the faults with the trace, and `shrink` accepts that file.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | No differences |
| 1 | Differences, or a failure was found |
| 2 | The run itself failed, for example because nothing listens at the target |

## On every pull request

This repository is also a GitHub Action. It replays a committed trace against the pull request's build and writes the differences to the job summary:

```yaml
- uses: MO22BARY/hemostat@v0.1.0
  with:
    trace: tests/session.trace
    target: http://127.0.0.1:3000
    ignore-fields: id,created_at
```

[`examples/hemostat-replay.yml`](examples/hemostat-replay.yml) is a whole workflow to copy.

## For AI agents

`hemostat mcp` serves four tools over stdio: `list_traces`, `replay_trace`, `shrink_failure` and `inspect_diff`. An agent gets the three requests that break the server instead of a log to guess from. [`demo/agent.mjs`](demo/agent.mjs) lets Claude Code find and fix the demo shop's bug this way, and then checks the fix itself.

```sh
claude mcp add hemostat -- hemostat mcp
```

For Cursor and others that read a JSON file:

```json
{ "mcpServers": { "hemostat": { "command": "hemostat", "args": ["mcp"] } } }
```

## Viewer

```sh
hemostat ui session.trace report.jsonl
```

![The viewer: a list of requests on the left, and on the right the recorded and the live answer side by side with a renamed field marked](assets/viewer.png)

The viewer is a separate program, `hemostat-ui`, which must sit next to `hemostat` or on the `PATH`. On Linux it needs a Vulkan driver and [wgpu-native](https://github.com/gfx-rs/wgpu-native/releases) v29 in `/usr/local/lib`.

## Benchmarks

Median of 3 runs with 50 connections and a 1 KB JSON answer from nginx, all on one laptop (Intel i7-7820HQ, 8 threads, Linux). `bench/run.mjs` reproduces them.

10,000 requests per second offered for 5 seconds:

| | Served per second | p50 | p99 | Peak memory | Exchanges kept | Bytes per exchange |
| --- | --- | --- | --- | --- | --- | --- |
| No recorder | 9,994 | 0.26 ms | 0.81 ms | | | |
| Hemostat | 9,994 | 0.51 ms | 2.06 ms | 28 MB | 100% | 515 |
| GoReplay 1.3.3 | 9,996 | 0.29 ms | 1.11 ms | 31 MB | 99.88% | 1,432 |
| mitmproxy 12.3.2 | 713 | overloaded | overloaded | 88 MB | 100% of those served | 2,929 |

500 requests per second for 3 seconds, which every tool can carry:

| | p50 | p99 | Peak memory | Exchanges kept |
| --- | --- | --- | --- | --- |
| No recorder | 0.16 ms | 0.51 ms | | |
| Hemostat | 0.27 ms | 0.82 ms | 10 MB | 100% |
| GoReplay 1.3.3 | 0.16 ms | 0.58 ms | 29 MB | 97.00% |
| mitmproxy 12.3.2 | 1.75 ms | 50.65 ms | 86 MB | 100% |

- GoReplay copies packets off the network interface instead of standing in the path, so it adds almost no latency. If you only need to copy traffic, that is the better design.
- GoReplay missed about 50 exchanges per run at the lower rate, as many as there were connections. They are probably the last one on each, still held when it was stopped.
- mitmproxy does much more than record, TLS interception and scripting among it.
- One of Hemostat's three runs at 10,000 had a p99 of 11.4 ms.
- zstd makes headers and bodies 3.0 times smaller (1,838,813 to 616,969 bytes for 1,501 exchanges). Each is packed alone, so that one request can be read without the rest.
- Replaying 1,501 requests and comparing every answer took 0.18 s. mitmproxy's client replay sent the same number in 4.32 s, without comparing and without its start-up time.
- Shrinking the demo's 500 requests to 3 takes 11 runs and about 0.2 s.

## Limits

- Blood itself is pre-alpha. Use Hemostat for testing and staging, and think twice before you put it in front of production.
- HTTP/1.1 only, without TLS on either side. Put Hemostat behind whatever ends TLS. HTTP/2 and WebSocket traffic passes through unrecorded.
- It reads PostgreSQL and Redis over unencrypted connections only. It declines TLS on a PostgreSQL client's behalf. Redis connections that subscribe are relayed and not recorded.
- SQLite statements are recorded only if the server reports them.
- `--overlap` repeats the recorded timing as closely as the network allows and cannot steer threads inside the server. A race with a window of microseconds may need many attempts or not come back at all. It cannot be combined with chaos faults.
- With several requests in flight, a statement goes to the request with the same `traceparent`, which sqlcommenter can add. Without one, Hemostat guesses. Redis has no place for a `traceparent`.
- Bodies over 8 MB (`--max-body`) and bodies in a coding it cannot open, such as brotli, are left out and marked. Requests without their body are skipped in a replay.
- JSON key names written with `\u` escapes are not recognised as sensitive.

## Develop

`demo/run.sh ./hemostat` runs every command against a small shop with a planted bug, `demo/bookings/run.sh` a race and SQLite, and `demo/blog/run.sh` PostgreSQL and Redis. [`AGENTS.md`](AGENTS.md) describes the packages and the checks to run.

A `.trace` file is a SQLite database. Any SQLite tool can open it, and its blobs are plain zstd.

[MIT](LICENSE)

Created in [T3 Code](https://t3.codes).
