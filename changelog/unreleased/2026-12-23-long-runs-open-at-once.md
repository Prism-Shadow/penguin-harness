# Long runs of steps open at once

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `session`, `web`, `kit`

[中文版](2026-12-23-long-runs-open-at-once.zh.md)

A long run of steps answers the click that opens it in about half the time. Its heaviest frame is about a fifth shorter as it opens, and less than half as long as it closes. The animation and the finished list are unchanged.

## Details

- The steps you can see are drawn at once. Those below the window follow after the opening, a few at a time, each in the line it already had. When you scroll there sooner, they are drawn as you go.
- Opening or closing a run no longer renders the steps in it again.
- Long lists of steps are measured in one pass, not one row at a time.
