# Recorded runs

One file per case and language, `<case>.<lang>.json`, played by the home page (`src/sections/evolution-cases.tsx`). They come from real runs through `scripts/record-evolution.ts` and are never edited by hand. A run that did not improve belongs here as much as one that did; a run whose final answer was not checked does not. A refund bot has no single right answer: its first finished run is shown, with the number of hidden conversations the delivered bot passed, and only when `scripts/measure-program.ts` finds it really better than the run's first one. The conversations and the fixed trials stay out of this repository.

The RSI Loop section (`src/sections/rsi-loop.tsx`) shows what a run came to at each step, from the recording's `steps`: the first case, in the page's order, whose recording has them. The recordings of 2026-12-23 do not, so the section stands without a run until they are made again.
