# Backward compatibility

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `amsp`, `library/trace`, `web`
- **PR:** [#2368](https://github.com/Prism-Shadow/penguin-harness/pull/2368)

[中文版](2026-12-22-backward-compatibility.zh.md)

## Traces written while an approval still held up the reply

Until this change the engine stopped reading a reply while one of its calls waited for approval, so a Trace from then holds the wait inside its request. `packages/amsp/src/records/reply-timing.ts` recognises such a request by its records, nothing of the reply having been written during the wait, and takes the wait off its generation time as before. Requests whose reply went on keep their whole time. One old case is no longer told apart: a reply with text after the call that waited is now timed with the wait, so its output speed reads too low. The Trace format is unchanged, no file is rewritten, and nobody needs to act; the cached window figures of a Session are computed anew once, on its next read.

`heldBackMs` in that file, and the `waits` and `produced` it reads, can go at the next major version, when Traces from before 2026-12-22 no longer need right output speeds.
