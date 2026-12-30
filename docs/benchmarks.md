# Benchmarks

Median of 3 runs with 50 connections and a 1 KB JSON answer from nginx, all on one laptop (Intel i7-7820HQ, 8 threads, Linux). [`bench/run.mjs`](../bench/run.mjs) reproduces them.

## 10,000 requests per second for 5 seconds

| | Served per second | p50 | p99 | Peak memory | Exchanges kept | Bytes per exchange |
| --- | --- | --- | --- | --- | --- | --- |
| No recorder | 9,994 | 0.26 ms | 0.81 ms | | | |
| Hemostat | 9,994 | 0.51 ms | 2.06 ms | 28 MB | 100% | 515 |
| GoReplay 1.3.3 | 9,996 | 0.29 ms | 1.11 ms | 31 MB | 99.88% | 1,432 |
| mitmproxy 12.3.2 | 713 | overloaded | overloaded | 88 MB | 100% of those served | 2,927 |

## 500 requests per second for 3 seconds

Every tool can carry this one.

| | p50 | p99 | Peak memory | Exchanges kept |
| --- | --- | --- | --- | --- |
| No recorder | 0.16 ms | 0.51 ms | | |
| Hemostat | 0.27 ms | 0.82 ms | 10 MB | 100% |
| GoReplay 1.3.3 | 0.16 ms | 0.58 ms | 29 MB | 97.00% |
| mitmproxy 12.3.2 | 1.75 ms | 50.65 ms | 86 MB | 100% |

## Reading the numbers

- GoReplay copies packets off the network interface instead of standing in the path, so it adds almost no latency. If you only need to copy traffic, that is the better design.
- GoReplay missed about 50 exchanges per run at the lower rate, as many as there were connections. They are probably the last one on each, still held when it was stopped.
- mitmproxy does much more than record, TLS interception and scripting among it.
- One of Hemostat's three runs at 10,000 had a p99 of 11.4 ms.
- zstd makes headers and bodies 3.0 times smaller (1,838,813 to 616,969 bytes for 1,501 exchanges). Each is packed alone, so that one request can be read without the rest.
- Replaying 1,501 requests and comparing every answer took 0.18 s. mitmproxy's client replay sent the same number in 4.32 s, without comparing and without its start-up time.
- Shrinking the demo's 500 requests to 3 takes 11 runs and about 0.2 s.
