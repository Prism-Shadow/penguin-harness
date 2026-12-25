# The RSI Loop card says what a run does

- **Date:** 2026-12-26
- **Type:** feature
- **Scope:** `packages/ui`, `packages/floe`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-12-26-rsi-loop-card-words.zh.md)

## What changed

- The card of a run is called **RSI Loop**, and its steps are first try, score, improve, retest and upgrade. The last one is what the outcome decides.
- A run that changed nothing reads "No upgrade" or "Nothing to improve", in the same plain look, and no longer "Rolled back": there was nothing to go back from. Cards of earlier runs show the new words too.
- When the way of working helped a little on another task, but not enough to be kept, the card says so.
- The plain text of the card, for copying and reading aloud, uses the same words.
