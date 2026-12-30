# The home page can replay recorded runs of Self-Evolution Mode

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`
- **PR:** [#2357](https://github.com/Prism-Shadow/penguin-harness/pull/2357)

[中文版](2026-12-22-landing-evolution-replays.zh.md)

A section after “RSI” on the home page replays real runs of Self-Evolution Mode: the message that was sent, the first answer, the rounds of improvement with their scores, the better answer with its card, and what became of the agent's version. The app's own renderer draws it. A visitor picks one of four everyday tasks. The section shows only cases that have a recording in the page's language, and stays hidden while there is none.

## Details

- Seven runs are recorded, all with DeepSeek Flash on 2026-12-23. The two refund bots ended with an upgraded agent; the other five lost no points in the review and changed nothing. The day trip has no English recording, because the test machine cannot open the railway's site.
- The answer stays pinned at the top, folded to its beginning, while the rest goes by below it: first the first answer, then the final one. So a replay ends with the answer and the card in view, and either can be opened in full.
- The pinned answer's line gives its points, from the first score to the better one, and the agent's version, as soon as the run had told them. A run without a gain shows one score.
- Waits are shortened, and the window's title bar states how long the run really took.
- A replay plays once while it is on screen. It can be paused, replayed and scrolled; reduced motion shows the finished conversation.
- The renderer and the recordings load when the section comes near. The replay window has a fixed size, so the page does not move.
- `packages/landing/scripts/record-evolution.ts` makes a recording from a run's `EVOLVE.json` and its Trace. It leaves out tool calls and waiting time and changes no text or figure. It stops when the text holds a home folder, an e-mail address or a key, or when the report's scores, outcome or version, or the answers shown, are not the run's.
- Writing a recording onto the page needs `--checked`, a note on how its final answer was compared with the known one. The refund bot has no single right answer, so its replay states how many hidden conversations the delivered bot passed. A new recording has to be made with the case's present text; the two refund bots on the page were still asked for 100 lines or fewer.
- `packages/landing/scripts/measure-program.ts` decides whether a program is really better, from what the programs print on frozen trials the run neither wrote nor saw. The final program has to pass at least 8 of 100 more of them than the run's first one, at least as many as programs made with the mode off pass on average (with or without the case's request for short code, whichever is more), and no fewer hidden conversations. A number counts as printed only where it neither numbers an item ("Ticket 72") nor is the figure of one item beside another total (`answer-rule.ts`). `record-evolution.ts` does not put a run on the page that falls short of this, or in which the mode's own scripts failed.
