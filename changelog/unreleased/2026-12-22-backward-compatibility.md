# Backward compatibility

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `amsp`, `library/trace`, `web`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-12-22-backward-compatibility.zh.md)

## Traces written while an approval still held up the reply

Until this change the engine stopped reading a reply while one of its calls waited for approval, so a Trace from then holds the wait inside its request. `packages/amsp/src/records/reply-timing.ts` recognises such a request by its records, nothing of the reply having come during the wait, and takes the wait off its generation time as before. Requests whose reply went on keep their whole time. The Trace format is unchanged, no file is rewritten, and nobody needs to act; the cached window figures of a Session are computed anew once, on its next read.

`heldBackMs` in that file, and the `waits` and `produced` it reads, can go at the next major version, when Traces from before 2026-12-22 no longer need right output speeds.
