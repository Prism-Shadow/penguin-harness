# A benchmark of the agent runtime

- **Date:** 2026-12-22
- **Type:** process
- **Scope:** `core`, `tooling`, `skills`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-12-22-runtime-benchmark.zh.md)

Added a benchmark that measures what the harness itself takes: time, CPU and memory with a scripted provider in place of the model, without a network or a key. It was made to compare two checkouts.

## Details

- `packages/core/bench/run.mjs` runs its scenes on the built packages of the checkouts it is given: the first request of a new and of a resumed Session, 500 turns, long streams of text and of tool arguments, 1, 8 and 32 tool calls in a turn, an approval that is waited for, subagents in the foreground and background, a command that prints 200 MB, a stop in five phases, and the same path through the server.
- The checkouts run in turn within each round. A difference is reported when the 99 % interval of the round-by-round differences leaves zero out.
- `packages/core/bench/same-requests.mjs` runs one scripted Task through every built-in tool on two checkouts and compares the provider requests byte for byte.
- `packages/core/test/runtime-footprint.test.ts` counts provider connections, processes, stop-signal listeners and Trace records over a Session of twelve turns and over four subagents.
- The development skill's verification reference describes both commands.
