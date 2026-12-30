# Working on Hemostat

Hemostat is written in [Blood](https://github.com/anomalyco/blood), a language younger than most training data. Do not guess at its syntax: run `blood guide`, `blood map --sig 'std.sync.*'` and `blood show --docs NAME`.

## After every edit

```sh
blood check --all-errors   # types, effects and capabilities, all packages
blood test                 # includes the proofs
blood lint                 # must report 0 findings
```

All three must pass before a change is done. After a change to `cli/`, `wire/` or `store/`, also run the real thing:

```sh
(cd cli && blood build --release -o ../hemostat)
demo/run.sh ./hemostat        # needs node; every command against a real server
demo/bookings/run.sh ./hemostat   # needs node 22.13; a race under --overlap, and SQLite reports
demo/blog/run.sh ./hemostat   # needs node and docker; N+1 detection on a real PostgreSQL and Redis
```

## Packages

| Package | Holds | May do |
| --- | --- | --- |
| `core/` | redactor, diff, shrinker, chaos plan, SQL and Redis normalisers, trace encoding | Nothing. `caps: []`, and no function has a `needs` clause |
| `wire/` | HTTP/1.1, PostgreSQL v3 and Redis parsers, SQLite reports, the relay, the recorder | Sockets and the clock |
| `store/` | `.trace` files (SQLite with zstd blobs) | The file system |
| `cli/` | commands, reports, the MCP server | Everything the commands need |
| `gui/` | the viewer | Files and a window |

`core/` never does I/O. If a function there seems to need the time, a file or a random number, take the value as a parameter. The compiler refuses the alternative, so do not widen `caps` to get past it.

## Rules that are easy to break

- **No secret reaches the disk.** `Recorder` holds `RawEvent`s, and `store` accepts only `HttpEvent`s. `wire.clean` is the one way from the first to the second. A body that cannot be decoded cannot be redacted, so it is dropped and marked with `X-Hemostat-Elided`.
- **`Redactor.step` sees one byte and its own state.** The chunking proof depends on that. No look-ahead into the chunk, and no state outside the struct. If you add a phase, add a document that reaches it to `stream_docs()` in `core/redactor_model_tests.blood`.
- **A mutation gate that stops failing is a broken test.** `verify.assert_all_break` plants known bugs. If one is no longer caught, fix the model; do not remove the bug.
- **Forward first, parse second.** The relay sends bytes on before a tap reads them, and never waits for one connection to serve another. Serialising traffic would hide the races Hemostat exists to record.
- **The relay thread only forwards and parses.** Redaction, compression and SQLite run in `write_batches` on the writer thread. The queue between them is bounded on purpose.
- **Feeds before answers.** `Relay.turn` reads SQLite reports before anything else, because a report has to find its request still open.
- **An overlapping replay keeps the order of ends and starts.** `send_overlapping` may send a request only when every request that had ended before it began has been answered. Breaking that makes a replay fail in ways the recording never could.
- **Chaos is a function of `(seed, seq)`.** Do not draw from a shared random stream: removing one request would change the faults of all the others, and shrinking would chase a moving target.
- **Exit codes are an interface**: 0 identical, 1 difference or failure found, 2 the run itself failed. CI depends on them.
- Bump `TRACE_FORMAT` in `core/cassette.blood` when a stored column changes meaning.

## Numbers

Performance claims in `README.md` and `docs/benchmarks.md` come from `bench/run.mjs`. After a change to the record path, run it again and replace the tables; do not edit figures by hand.

The logo and diagrams come from `assets/build.py`. Change the script, not the SVG files. The film, the poster and the social preview come from `assets/film/`: `build.sh` renders them with Bloodshot, which brings its own older Blood, so `blood check` here does not cover those two sources.
