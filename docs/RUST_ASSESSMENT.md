# Rust assessment — TaskForge

Standing law: assess Rust first; use it where it clearly improves speed,
security, memory, or reliability, with measured benefit and safe fallback.

## Candidate assessed (2026-12-16)

Recurrence expansion and scheduling over many tasks (agenda building,
reminder scans, filter/sort) — the only computation-heavy paths.
Everything else is DOM rendering and storage, which Rust/WASM cannot
accelerate.

## Measurement

`node tests/bench.mjs`, 5,000 tasks (an extreme list; typical use is
tens to hundreds), mixed daily/weekly/monthly recurrence:

| Path | Time |
| --- | --- |
| Expand 5,000 recurring tasks over 14-day agenda | ~34 ms total (~0.007 ms/task) |
| Expand 5,000 recurring tasks over 366 days (376,750 occurrences) | ~360–410 ms (output-bound) |
| Filter + smart-sort 5,000 tasks | ~1.5–2 ms |
| Reminder scheduling scan, 5,000 tasks | ~4–8 ms |
| Hostile-state sanitization, 5,000 tasks | ~7–20 ms |

At a realistic 200 tasks, agenda expansion is ~1.4 ms — far inside a
16 ms frame budget. The 366-day figure is dominated by allocating
376,750 date strings, which a WASM core would also have to return across
the boundary (string marshalling), erasing most of any compute win.
Two JavaScript optimizations were applied instead: arithmetic skip-ahead
so old daily series do not iterate day by day, and single-pass agenda
bucketing (each task expanded once per window, not once per day).

## Decision: defer Rust, JavaScript stays authoritative

- No measured user-visible benefit at realistic scale; the hot paths are
  already sub-frame.
- WASM in an Android WebView needs CSP `wasm-unsafe-eval` (weakening the
  current strict policy), a larger APK, and a second implementation to
  keep in parity — cost and security surface without measured gain.
- No Rust toolchain is installed in the build environment, so a Rust
  core could not be built or verified here today; shipping unverified
  native code would violate the testing rules.

Revisit if TaskForge gains heavy local work (for example natural-language
parsing over large corpora, or multi-year planning over tens of
thousands of tasks), then benchmark a like-for-like Rust core with the
JavaScript path kept as fallback.
