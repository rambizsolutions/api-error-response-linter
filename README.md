# Error Response Contract Checker

Level 21 of the portfolio. Paste a set of sample error responses (one JSON per block) and
check them against an editable rule set. Everything runs offline in the browser; there is
no build step and no network access.

## What it does

- Splits pasted text into samples on lines containing only `---`.
- Parses each block as JSON and reports parse failures per sample.
- Runs these checks (each can be toggled, and path-based rules are editable):
  - **Consistent top-level keys** — every sample must expose the same set of top-level keys.
  - **Machine-readable code** — a non-empty string at a configurable dotted path (default `error.code`).
  - **Human message** — a non-empty string at a configurable dotted path (default `error.message`).
  - **HTTP status hint** — an integer in 400–599 at a configurable dotted path (default `error.status`).
  - **No leaks** — rejects stack-trace frames, exception text, absolute filesystem paths
    (POSIX and Windows), internal hosts (localhost, 127.0.0.1, 10.x, 192.168.x), and source
    locations like `file.js:10:2`.
  - **Stable field naming** — all object keys must be camelCase.
- Reports per-sample PASS/FAIL with the exact offending path for each failing check.
- Suggests a normalized error shape derived from the configured rule paths.
- Exports a markdown report (per-sample results, rule list, suggested shape) you can paste
  into a PR or spec.

### Capability not present in earlier portfolio projects

This tool performs **contract conformance checking with leak detection**: it validates that
untrusted error payloads conform to a schema *and* scans every string leaf for leaked
implementation details (stack frames, absolute paths, internal hosts, source locations),
reporting the exact offending path. The earlier JSON tools diff or size payloads; none of
them enforce a contract or scan for information leaks.

## How to run

Open `index.html` directly from the file system in any modern browser. No server, no build,
no dependencies. The example samples load automatically; click **Run checks** after editing.

## How to test

```
node tests/logic.test.js
```

Uses only Node's built-in `assert`. Prints `ok - N checks passed` on success and exits
non-zero on failure. The test requires `../assets/logic.js`, which exports the same pure
functions the browser uses via `window.ErrorContractLogic`.

## Limits

- Leak detection is pattern-based; it catches common shapes but is not exhaustive and can
  produce false positives on legitimate text that resembles a path or host.
- The camelCase naming rule is a convention check, not a schema; it does not validate types
  beyond the presence/status checks.
- Consistent-keys compares only top-level keys, not nested structure.
- Samples must be separated by a line containing only `---`; a single JSON document with
  multiple top-level values is not supported.
- No persistence: rules and samples reset on reload.
