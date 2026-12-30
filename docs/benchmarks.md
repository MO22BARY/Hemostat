# Benchmarks

Median of 3 runs with 50 connections and a 1 KB JSON answer from nginx, all on one laptop (Intel i7-7820HQ, 8 threads, Linux). [`bench/run.mjs`](../bench/run.mjs) reproduces them.

## 10,000 requests per second for 5 seconds

| | Served per second | p50 | p99 | Peak memory | Exchanges kept | Bytes per exchange |
| --- | --- | --- | --- | --- | --- | --- |
| No recorder | 9,994 | 0.25 ms | 0.62 ms | | | |
| Hemostat | 9,996 | 0.50 ms | 1.36 ms | 28 MB | 100% | 515 |
| GoReplay 1.3.3 | 9,996 | 0.27 ms | 0.72 ms | 31 MB | 99.90% | 1,432 |
| mitmproxy 12.3.2 | 652 | overloaded | overloaded | 88 MB | 100% of those served | 2,929 |

## 500 requests per second for 3 seconds

Every tool can carry this one.

| | p50 | p99 | Peak memory | Exchanges kept |
| --- | --- | --- | --- | --- |
| No recorder | 0.17 ms | 0.44 ms | | |
| Hemostat | 0.28 ms | 0.63 ms | 10 MB | 100% |
| GoReplay 1.3.3 | 0.17 ms | 0.42 ms | 29 MB | 97.13% |
| mitmproxy 12.3.2 | 3.01 ms | 100.84 ms | 86 MB | 100% |

## Reading the numbers

- GoReplay copies packets off the network interface instead of standing in the path, so it adds almost no latency. If you only need to copy traffic, that is the better design.
- GoReplay missed 41 to 53 exchanges per run at the lower rate, about as many as there were connections. They are probably the last one on each, still held when it was stopped.
- mitmproxy does much more than record, TLS interception and scripting among it.
- mitmproxy's latency at the lower rate varied a lot: its three runs had a p50 of 2.5, 3.0 and 118 ms.
- zstd makes headers and bodies 3.0 times smaller (1,838,813 to 616,969 bytes for 1,501 exchanges). Each is packed alone, so that one request can be read without the rest.
- Replaying 1,501 requests and comparing every answer took 0.19 s. mitmproxy's client replay sent the same number in 4.14 s, without comparing and without its start-up time.
- Shrinking the demo's 500 requests to 3 takes 11 runs and about 0.2 s.
