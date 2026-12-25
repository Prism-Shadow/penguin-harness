# The home page explains RSI Loop

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `landing`
- **PR:** [#2516](https://github.com/Prism-Shadow/penguin-harness/pull/2516)

[中文版](2026-12-25-landing-rsi-loop.zh.md)

A section directly below the hero says what RSI Loop is: first try, score, improve, retest, upgrade. On a wide screen the five steps stand on a closed track. It is solid from the first to the last and dashed on the way back, because the next loop starts only when the person sends the next task. In the middle, the last step has two ways out: the agent's next version, or the version it had. A phone shows the same steps one under the other.

## Details

- At each step there is room for what one recorded run came to there. The page takes the first case, in its order of cases, that has such a recording in the page's language. There is none yet, so the steps stand alone.
- `packages/landing/scripts/record-evolution.ts` writes those figures into a recording, as `steps`, from the run's own `EVOLVE.json`.
- The accent walks from the first step to the last once, when the section comes into view. Reduced motion shows the finished picture.
- The section links to the docs page of Self-Evolution Mode, and to the recorded runs once a run stands at the steps.
