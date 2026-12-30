# Proving that a proxy does not leak passwords

Hemostat records HTTP traffic to a file. People attach such files to bug reports and commit them for CI, so a password in one is a leak. The recorder masks secrets before it writes, and this page is about how we know that the masking holds when the network cuts the data in awkward places.

## Where redactors fail

Masking `"password":"hunter2"` in a complete string is a regular expression. Streams are harder, because a read can end anywhere:

```
{"passw            the end of one read
ord":"hun          the next
ter2"}             the last
```

No single piece contains both the name and the value. A redactor that looks at one piece at a time writes the password to disk. A test that feeds it the whole string passes.

The usual fixes have the same weakness in smaller form. Keep the last few bytes, and the name is found, but an escaped quote `\"` that is split after its backslash now ends the string early. Everything after it is written in the clear.

## A redactor that cannot see the cut

Hemostat's redactor is a state machine that reads one byte. Everything it knows is in one struct, and `feed` is a loop:

```rust
pub fn Redactor.feed(mut r: Redactor, chunk: [u8], mut out: Vec<u8>) {
    for i in 0..chunk.len() { step(mut r, chunk[i], mut out) }
}
```

`step` receives a byte and the state. It is never told where the chunk ends, so its output cannot depend on that. Blood adds a second guarantee: the package that holds this code has `caps: []` and none of its functions declare an effect, so the compiler rejects a clock, a file or a global that could carry information around the struct.

A design argument is not a test, and one careless line in `feed` would break it.

## Trying every cut

A document of *n* bytes can be cut in 2ⁿ⁻¹ ways. For a 36-byte JSON object that is 34 billion. Running them all is out of reach, but most of them meet: after ten bytes, however they arrived, a correct redactor is in the same state and has written the same output.

`pkg/verify`, the model checker in Blood's own repository, uses that. We describe the system as states and moves:

- **State:** which document, how many bytes were read, the redactor itself, and the output so far.
- **Moves:** feed the next 1, 2, 3 … bytes, or finish at the end.

It explores every reachable state once and checks two things in each:

1. The output so far contains no three consecutive bytes of the secret. This holds *during* the stream, not only at the end, because a crash can leave a half-written file.
2. A finished document equals its expected output exactly. A redactor that deletes everything would satisfy the first rule.

Fourteen documents cover the shapes secrets come in: JSON strings, numbers and nested objects, JSON inside a JSON string, tokens known by their prefix, `Bearer`, plain headers, passwords in URLs, XML, multipart and percent-encoded forms. The search is exhaustive over the cuts of these fourteen. It runs with the ordinary tests, and CI fails without it.

## Does the proof prove anything?

A model checker reports success just as happily when its rules are too weak to fail. So the same file contains four streaming bugs that people really write:

| Planted bug | What it does |
| --- | --- |
| Flush at cut | Writes held-back bytes when a chunk ends |
| Forget at cut | Resets the state for each chunk |
| Fresh per chunk | Creates a new redactor for each chunk |
| Lose escape at cut | Forgets a backslash at the end of a chunk |

```rust
test "mutation gate: every planted streaming bug is caught" {
    verify.assert_all_break([
        verify.breaks("flush at cut", explore_stream(.FlushAtCut), .{}),
        ...
    ])
}
```

The test passes only if the checker finds a leak or a wrong output for every one of them. If someone weakens a rule, this is what fails.

## What it does not prove

- **It covers cuts, not every document.** Two property tests go further with random input: random mixtures of quotes, brackets and key names must come out the same however they are cut, and random secrets in nine known shapes must never appear. That is evidence, not proof.
- **It covers the shapes we thought of.** The proof passed while Hemostat wrote secrets to disk. The tRPC client sends its input as percent-encoded JSON in the URL, and there `pin` arrives as `%22pin`, which no rule knew. We found it by recording a real service and not by proving. Query and form values are now decoded first, and two more documents are in the model.
- **It cannot know that a value is secret.** `{"ref":"hunter2"}` passes through. `--redact-keys ref` tells it.
- **It does not decode `\u` escapes in key names.** `"pass\u0077ord"` is not recognised.
- **It says nothing about the code around it.** For that, the types help: the storage package accepts only `HttpEvent`, raw traffic is a `RawEvent`, and one function turns one into the other. A body that cannot be decompressed cannot be inspected, so it is not stored.

We also check the finished files. After a recording was killed in mid-traffic with secrets in the URL, headers, cookies and bodies of every request, we decompressed all 3,656 stored exchanges and searched them. None of the secrets was there.

## What it costs

Reading byte by byte is the most expensive thing the recorder does. At first it ran on the thread that forwards traffic, and that thread could carry about 9,100 requests per second. Now a second thread redacts, compresses and stores, and the first only forwards. At 10,000 requests per second, Hemostat adds 0.25 ms to the median request and peaks at 28 MB of memory. The queue between the threads is bounded, so a slow disk slows the traffic and does not fill the memory.

The model is in [`core/redactor_model_tests.blood`](../core/redactor_model_tests.blood) and the redactor in [`core/redactor.blood`](../core/redactor.blood). `blood test` runs both.
