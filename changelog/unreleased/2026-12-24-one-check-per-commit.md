# Kit Checks repeats less: one full check per commit, and the longest part only for a final one

- **Date:** 2026-12-24
- **Type:** process
- **Scope:** `scripts`, `web`

[中文版](2026-12-24-one-check-per-commit.zh.md)

Kit Checks ran in full for every branch a commit was pushed to. On `ui-rewrite` and `kit/next` it now first asks whether another run has checked the same commit: a green one counts, an unfinished earlier one is waited for, and after a red or cancelled one, or without an answer, everything runs. The pictures are drawn again unless that run kept its set.

"What the owner sees" takes half of a run's minutes. On a topic branch it now runs only for the commit its author names final, with `Final: yes` in that commit's message or by starting the workflow by hand on the branch. Every other run says in its summary that this part did not run, and such a run never counts as a full check. `ui-rewrite` and `kit/next` always run it.

## Details

- A topic branch that changes only browser specs runs the type checks and, once final, those specs; the other suites say that they were left out.
- The two jobs "What the owner sees" share their specs by the times measured on GitHub, so they end at about the same time.
- Three browser tests failed their first try on many runs though the app was right. Two pressed too early; the third read the page before the frame was painted.
