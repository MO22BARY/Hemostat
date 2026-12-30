# Guide

Every command in detail. `hemostat COMMAND --help` lists all options.

[Record](#record) · [Replay](#replay) · [Shrink](#shrink) · [Chaos](#chaos) · [Pull requests](#on-every-pull-request) · [AI agents](#for-ai-agents) · [Viewer](#viewer) · [Exit codes](#exit-codes) · [Trace files](#trace-files) · [Limits](#limits)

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

SQLite runs inside the server, so there is no connection to stand in. Add `--sqlite-listen :5480` and a hook in the server that reports each statement: [`report.mjs`](../examples/sqlite/report.mjs) for Node, [`report.py`](../examples/sqlite/report.py) for Python. For any other language or embedded database, send one JSON object per line to that port, before you answer the request:

```json
{"sql": "SELECT name FROM seats WHERE id = ?", "us": 40, "rows": 1}
```

Only `sql` is required. `replay` takes the same database options.

### Secrets

Passwords, tokens, cookies, API keys and similar values are replaced with `[REDACTED]` before anything is written. Hemostat finds them by field name, by header, and by known shapes such as `sk-…` or a JWT. A test [proves](redactor-proof.md) that how the network splits the data cannot let one through.

It cannot recognise a secret in a field with an ordinary name. Name such fields with `--redact-keys internal_ref,legacy_code`. Look through a trace before you share it.

Some fields only sound like secrets. An API that calls its documents sessions has a plain id in `sessionId`, and with that masked no later request finds its document. Keep it with `--keep-keys sessionId`. The name has to match exactly, and a value with the shape of a known token is masked anyway.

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

Ids, cookies and tokens the new build hands out replace the recorded ones in later requests, also inside JSON in a query string, so a login or a created cart keeps working.

When something had to be sent as `[REDACTED]`, the report ends with the names, because the server may have refused it for that reason. It also lists the fields that held nothing but new times and random ids, ready to paste after `--ignore-fields`.

### When the login is somewhere else

With Supabase, Auth0 or Keycloak the token comes from another server, so the recording holds only its mask. Pass a fresh one:

```sh
hemostat replay session.trace --target http://127.0.0.1:3001 --header "Authorization: Bearer $TOKEN"
```

That one token goes out with every request. To replay several users, use test accounts and record with `--no-redact`: the trace then holds their tokens as they are, so treat it like a password and never commit it.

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

## On every pull request

This repository is also a GitHub Action. It replays a committed trace against the pull request's build and writes the differences to the job summary:

```yaml
- uses: MO22BARY/hemostat@v0.1.1
  with:
    trace: tests/session.trace
    target: http://127.0.0.1:3000
    ignore-fields: id,created_at
```

[`examples/hemostat-replay.yml`](../examples/hemostat-replay.yml) is a whole workflow to copy.

## For AI agents

`hemostat mcp` serves four tools over stdio: `list_traces`, `replay_trace`, `shrink_failure` and `inspect_diff`. An agent gets the three requests that break the server instead of a log to guess from. [`demo/agent.mjs`](../demo/agent.mjs) lets Claude Code find and fix the demo shop's bug this way, and then checks the fix itself.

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

![The viewer: a list of requests on the left, and on the right the recorded and the live answer side by side with a renamed field marked](../assets/viewer.png)

The viewer is a separate program, `hemostat-ui`, which must sit next to `hemostat` or on the `PATH`. On Linux it needs a Vulkan driver and [wgpu-native](https://github.com/gfx-rs/wgpu-native/releases) v29 in `/usr/local/lib`.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | No differences |
| 1 | Differences, or a failure was found |
| 2 | The run itself failed, for example because nothing listens at the target |

## Trace files

A `.trace` file is a SQLite database with one session. Any SQLite tool can open it: `http_events` holds the exchanges and `sql_events` the statements, with the request that ran each one. Headers and bodies are plain zstd blobs.

## Limits

- Blood itself is pre-alpha. Use Hemostat for testing and staging, and think twice before you put it in front of production.
- HTTP/1.1 only, without TLS on either side. Put Hemostat behind whatever ends TLS. HTTP/2 and WebSocket traffic passes through unrecorded.
- It reads PostgreSQL and Redis over unencrypted connections only. It declines TLS on a PostgreSQL client's behalf. Redis connections that subscribe are relayed and not recorded.
- SQLite statements are recorded only if the server reports them.
- `--overlap` repeats the recorded timing as closely as the network allows and cannot steer threads inside the server. A race with a window of microseconds may need many attempts or not come back at all. It cannot be combined with chaos faults.
- With several requests in flight, a statement goes to the request with the same `traceparent`, which sqlcommenter can add. Without one, Hemostat guesses. A request that overlapped another is then reported for a repeated query only if it runs it more often than any recorded request to that endpoint. Redis has no place for a `traceparent`.
- p95 is compared from 20 requests to an endpoint on, and p50 from 5.
- Bodies over 8 MB (`--max-body`) and bodies in a coding it cannot open, such as brotli, are left out and marked. Requests without their body are skipped in a replay.
- JSON key names written with `\u` escapes are not recognised as sensitive.
