# A commit pushed to two branches of the UI line is checked once

- **Date:** 2026-12-24
- **Type:** process
- **Scope:** `scripts`, `web`

[中文版](2026-12-24-one-check-per-commit.zh.md)

Kit Checks ran in full for every branch a commit was pushed to. On `ui-rewrite` and `kit/next` it now first asks whether another run has checked the same commit: a green one counts, an unfinished earlier one is waited for, and after a red or cancelled one, or without an answer, everything runs. The pictures are drawn again unless that run kept its set.

## Details

- The two jobs "What the owner sees" share their specs by the times measured on GitHub, so they end at about the same time.
- Three browser tests failed their first try on many runs though the app was right. Two pressed too early; the third read the page before the frame was painted.
