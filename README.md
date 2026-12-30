<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
  <img src="assets/logo-light.svg" alt="Hemostat" width="270" height="64">
</picture>

**Record API traffic. Replay it on the next build. Shrink a failure to the requests that cause it.**

[![ci](https://github.com/MO22BARY/hemostat/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/MO22BARY/hemostat/actions/workflows/ci.yml)
[![written in Blood](https://img.shields.io/badge/written_in-Blood_0.0.26-e23a31)](https://github.com/anomalyco/blood)
[![platforms](https://img.shields.io/badge/platforms-Linux_%7C_macOS_%7C_Windows-15161a)](#install)
[![MIT license](https://img.shields.io/badge/license-MIT-15161a)](LICENSE)

[Install](#install) · [Quick start](#quick-start) · [Guide](docs/guide.md) · [Benchmarks](docs/benchmarks.md) · [Limits](#limits)

<br>

<a href="https://github.com/MO22BARY/hemostat/raw/main/assets/film.mp4"><img src="assets/film.gif" alt="A glowing red 500 bleeds. A drop falls, two jaws shut on it, and the mark becomes the word hemostat." width="900"></a>

[Download the film](https://github.com/MO22BARY/hemostat/raw/main/assets/film.mp4) (45 seconds, with sound)

</div>

Hemostat is a proxy that records the traffic of an HTTP service. It sends the recording to another build and reports what changed. When a recording ends in a failure, it finds the few requests that cause it.

- **Finds the cause.** 500 requests become the 3 that matter, in about 0.2 seconds in the demo. Races between overlapping requests shrink too.
- **Sees the queries.** It records PostgreSQL, Redis and SQLite next to HTTP, and catches an N+1 even when the JSON is identical.
- **Keeps secrets out.** Passwords, tokens and cookies are masked before anything is written, and a test [proves](docs/redactor-proof.md) that network chunking cannot let one through.
- **Fits where you work.** One 7 MB executable for the terminal, a GitHub Action, an MCP server for AI agents, and a desktop viewer.

## See it work

A shop answers 500 once in 500 requests. Hemostat finds the three that cause it, and then an AI agent uses the same tools to fix the bug. Every line is from a real run.

![A terminal session: hemostat records 500 requests, shrinks them to 3, replays those on a fixed build, and an agent fixes the bug through the same tools](assets/demo.gif)

## Install

Download the archive for your system from the [releases](https://github.com/MO22BARY/hemostat/releases), check it against `SHA256SUMS.txt`, and put `hemostat` on your `PATH`.

| System | Archive |
| --- | --- |
| Linux, x86-64 | `hemostat-linux-x86_64.tar.gz` |
| macOS, Apple silicon | `hemostat-macos-arm64.tar.gz` |
| Windows, x86-64 | `hemostat-windows-x86_64.zip` |

<details>
<summary>Build it from source</summary>

<br>

Install [Blood](https://github.com/anomalyco/blood) 0.0.26 and Clang 16 or newer, then:

```sh
git clone https://github.com/MO22BARY/hemostat && cd hemostat/cli
blood build --release -o ../hemostat
```

On Ubuntu 24.04, [`ci/setup-linux.sh`](ci/setup-linux.sh) installs everything, including what the viewer needs.

</details>

## Quick start

**1. Record.** Start Hemostat in front of your server, send it some traffic, and press Ctrl-C.

```sh
hemostat record --listen :8080 --target http://127.0.0.1:3000
```

**2. Replay** the recording on another build. The exit code is 1 when something changed.

```console
$ hemostat replay session.trace --target http://127.0.0.1:3001 --ignore-fields id --no-latency
GET /products/:id
  $.name removed (was "Product 1")  (289 times, first #3)
  $.title added: "Product 1"  (289 times, first #3)
```

**3. Shrink** a recording that contains a failure.

```console
$ hemostat shrink session.trace --target http://127.0.0.1:3000 \
    --reset-url http://127.0.0.1:3000/__reset
POST /carts/:id/pay answered 500
500 requests reduced to 3 in 11 runs, saved to minimal_repro.trace

  #152 POST /carts
  #302 DELETE /carts/60e1054a-c3f3-4ae2-a251-113f88371955
  #452 POST /carts/60e1054a-c3f3-4ae2-a251-113f88371955/pay
```

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/shrink-dark.svg">
  <img src="assets/shrink-light.svg" alt="A grid of 500 recorded requests with three marked. Hemostat keeps those three: create a cart, delete it, pay for it. The last one answers 500." width="900">
</picture>

> [!WARNING]
> A replay sends every recorded POST and DELETE again. Point it at a test copy, never at production.

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/flow-dark.svg">
  <img src="assets/flow-light.svg" alt="Clients talk to Hemostat, which forwards to your server. The server's database queries pass through Hemostat too. Everything lands in one trace file, which replay, shrink, chaos and mcp work from." width="900">
</picture>

| Command | What it does |
| --- | --- |
| [`record`](docs/guide.md#record) | Forwards traffic as it arrives and stores it in one file, with secrets masked |
| [`replay`](docs/guide.md#replay) | Sends it to another build and compares statuses, JSON fields, queries and latency. Ids and tokens that differ are swapped in |
| [`shrink`](docs/guide.md#shrink) | Cuts a failing recording down until no request can be left out |
| [`chaos`](docs/guide.md#chaos) | Replays with requests delayed, lost, repeated or reordered. A seed makes every run repeatable |
| [`mcp`](docs/guide.md#for-ai-agents) | Gives AI agents the same operations as tools |
| [`ui`](docs/guide.md#viewer) | Shows a recording and its differences side by side |

## On every pull request

Commit a recording, and the GitHub Action replays it against each pull request's build:

```yaml
- uses: MO22BARY/hemostat@v0.1.0
  with:
    trace: tests/session.trace
    target: http://127.0.0.1:3000
    ignore-fields: id,created_at
```

The differences appear in the job summary. [`examples/hemostat-replay.yml`](examples/hemostat-replay.yml) is a whole workflow to copy.

## For AI agents

An agent gets the three requests that break the server instead of a log to guess from.

```sh
claude mcp add hemostat -- hemostat mcp
```

Other clients take the same command in their [MCP settings](docs/guide.md#for-ai-agents). To watch an agent fix the demo bug, run [`demo/agent.mjs`](demo/agent.mjs).

## Viewer

`hemostat ui session.trace report.jsonl` opens the recording next to what the new build answered.

![The viewer: a list of requests on the left, and on the right the recorded and the live answer side by side with a renamed field marked](assets/viewer.png)

## Benchmarks

10,000 requests per second for 5 seconds on one laptop, median of 3 runs:

| | Served per second | p50 | p99 | Peak memory | Exchanges kept | Bytes per exchange |
| --- | --- | --- | --- | --- | --- | --- |
| No recorder | 9,994 | 0.25 ms | 0.62 ms | | | |
| **Hemostat** | 9,996 | 0.50 ms | 1.36 ms | 28 MB | 100% | 515 |
| GoReplay 1.3.3 | 9,996 | 0.27 ms | 0.72 ms | 31 MB | 99.90% | 1,432 |
| mitmproxy 12.3.2 | 652 | overloaded | overloaded | 88 MB | 100% of those served | 2,929 |

GoReplay copies packets instead of standing in the path, so it adds less latency. The tools do different jobs, and the [full results](docs/benchmarks.md) say where each one is better.

## Limits

- Blood itself is pre-alpha. Use Hemostat for testing and staging, and think twice before you put it in front of production.
- It speaks HTTP/1.1 without TLS, so put it behind whatever ends TLS. HTTP/2 and WebSocket traffic passes through unrecorded.
- It reads PostgreSQL and Redis over unencrypted connections only. SQLite needs a [small hook](docs/guide.md#record) in your server.
- It was developed on Linux. The macOS and Windows builds pass CI and have had far less use.

The guide has [the rest](docs/guide.md#limits).

## Development

```sh
blood check --all-errors && blood test && blood lint
demo/run.sh ./hemostat   # every command against a real server
```

[`CONTRIBUTING.md`](CONTRIBUTING.md) says how to report a bug or send a change, and [`AGENTS.md`](AGENTS.md) describes the packages and the rules that are easy to break. If a secret gets past the redactor, please [report it privately](SECURITY.md).

The film and the [poster](assets/poster.png) are Blood programs too, made with [Bloodshot](https://github.com/anomalyco/bloodshot). [`assets/film/build.sh`](assets/film/build.sh) renders them again.

## License

[MIT](LICENSE)

<sub>Created in [T3 Code](https://t3.codes).</sub>
