# The home page explains RSI Loop

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `landing`
- **PR:** [#2516](https://github.com/Prism-Shadow/penguin-harness/pull/2516)

[中文版](2026-12-25-landing-rsi-loop.zh.md)

A section directly below the hero says what RSI Loop is: first try, score, improve, retest, upgrade. The five steps stand on one line, and a dashed line leads back to the first, because the next loop starts only when the person sends the next task.

## Details

- Beside each step there is room for what one recorded run came to there. The page takes the first case, in its order of cases, that has such a recording in the page's language. There is none yet, so the steps stand alone.
- `packages/landing/scripts/record-evolution.ts` writes those figures into a recording, as `steps`, from the run's own `EVOLVE.json`.
- The accent walks from the first step to the last once, when the section comes into view. Reduced motion shows the finished picture.
- The section links to the docs page of Self-Evolution Mode, and to the recorded runs once a run stands beside the steps.
