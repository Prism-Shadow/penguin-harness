# Rounds that begin alike are told apart in a Trace

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `trace`

[中文版](2026-12-29-equal-rounds-told-apart.zh.md)

When several rounds of a Trace begin with the same line, each is now named after the first line in which they differ. An evaluator's rounds, for example, show their `case_id`.

## Details

- A round that the server's stop cut off ends with its last message. The time until the next start is no longer counted as time it ran.
