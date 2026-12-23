# The home page can replay recorded runs of Self-Evolution Mode

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`
- **PR:** [#2357](https://github.com/Prism-Shadow/penguin-harness/pull/2357)

[中文版](2026-12-22-landing-evolution-replays.zh.md)

A section after “RSI” on the home page replays real runs of Self-Evolution Mode: the message that was sent, the agent's progress lines, the answer, and the evolution card drawn by the app's own renderer. A visitor picks one of four everyday tasks. The section shows only cases that have a recording in the page's language, and stays hidden while there is none.

## Details

- Seven runs are recorded, all with DeepSeek Flash on 2026-12-23. The two refund bots ended with an upgraded agent; the other five lost no points in the review and changed nothing. The day trip has no English recording, because the test machine cannot open the railway's site.
- A replay plays once while it is on screen. It can be paused, replayed and scrolled; reduced motion shows the finished conversation.
- The renderer and the recordings load when the section comes near. The replay window has a fixed size, so the page does not move.
- `packages/landing/scripts/record-evolution.ts` makes a recording from a run's `EVOLVE.json` and its Trace. It leaves out tool calls and waiting time and changes no text or figure. It stops when the text holds a home folder, an e-mail address or a key, or when the report's scores are not the run's.
- Writing a recording onto the page needs `--checked`, a note on how its final answer was compared with the known one. The refund bot has no single right answer, so its replay states how many check conversations the delivered bot passed (`--acceptance`).
