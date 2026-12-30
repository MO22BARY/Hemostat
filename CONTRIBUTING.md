# Contributing

## Report a bug

Open an [issue](https://github.com/MO22BARY/hemostat/issues/new/choose) with the command, what it printed, and what you expected. Do not attach a trace of real traffic. If a secret got through, follow [`SECURITY.md`](SECURITY.md) instead.

## Send a change

1. Install [Blood](https://github.com/anomalyco/blood) 0.0.26 and Clang 16 or newer. On Ubuntu 24.04, [`ci/setup-linux.sh`](ci/setup-linux.sh) does it.
2. Read [`AGENTS.md`](AGENTS.md). It lists the packages, what each may do, and the rules that are easy to break. It is written for people as well as for AI agents.
3. Make the change with a test that fails without it.
4. Run the checks:

   ```sh
   blood check --all-errors && blood test && blood lint
   (cd cli && blood build --release -o ../hemostat)
   demo/run.sh ./hemostat
   ```

5. Open a pull request. CI runs the same checks and the other two demos.

For a new command or option, open an issue first, so that we agree on it before you write it.
