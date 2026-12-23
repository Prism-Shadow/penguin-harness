# Long runs of steps open at once

- **Date:** 2026-12-23
- **Type:** perf
- **Scope:** `session`, `web`, `kit`

[中文版](2026-12-23-long-runs-open-at-once.zh.md)

A run of a hundred steps answers the click in under half the time. Its heaviest frame takes half as long as before when it opens and a third when it closes. The animation and the finished list are unchanged.

## Details

- The steps you can see are drawn at once. Those below the window follow after the opening, a few at a time, each in the line it already had. Scrolling towards them brings them faster.
- Opening or closing a run no longer renders the steps in it again.
- Long lists of steps are measured in one pass, not one row at a time.
- Anything added to a conversation used to restyle every part of it. Now only what is touched is restyled, which also helps thoughts to open and close.
