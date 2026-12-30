# Security

Recordings can hold real traffic, so a secret that reaches a `.trace` file is the most serious bug Hemostat can have.

## Report a problem

Use [private vulnerability reporting](https://github.com/MO22BARY/hemostat/security/advisories/new). Please do not open a public issue for:

- a password, token, cookie or key that is stored although nobody asked for `--no-redact` or `--keep-keys`
- a request or an answer that crashes Hemostat or makes it write outside its output file
- a way for the recorded server or a trace file to run code on the machine that opens it

Say which version you use (`hemostat --version`) and give the smallest request that shows it, with a made-up secret in place of the real one.

Only the latest release gets fixes. Hemostat is pre-1.0 and one person maintains it, so there is no promised response time.

## What is a known limit

These are described in the [guide](docs/guide.md#limits) and are no vulnerabilities:

- a secret in a field with an ordinary name, which `--redact-keys` is for
- JSON key names written with `\u` escapes
- traces made with `--no-redact`
