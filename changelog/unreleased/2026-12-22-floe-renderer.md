# Replies in Floe are drawn as solid blocks

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `packages/ui`, `packages/web-plugin`, `library/session`, `plugins/floe`, `packages/ui-gallery`
- **PR:** [#2349](https://github.com/Prism-Shadow/penguin-harness/pull/2349)

[中文版](2026-12-22-floe-renderer.zh.md)

## What changed

- A reply written in Floe shows its blocks as solid cards among the prose, in all four themes, light and dark: figures, charts, tabs, steps, timelines, notes, progress, controls and forms. Text, tables, code and diagrams in the same reply read as before, and older `a2ui` replies are unchanged.
- Figures can show what they were and by how much they changed, with their source and date. Every chart opens into a table of its numbers and can be read by pointing, by touch or with the arrow keys.
- Controls outside a form work in any reply, old ones included. Forms and buttons that write to the message box are open while the reply waits for an answer; a button that is marked to stay open, such as undoing one named upgrade, works in an older reply too. Nothing is ever sent for the reader. Unsent answers survive a reload.
- The self-evolution report is one card, the gain first: the outcome in a sentence, the score before and after, the Agent's version, and what is better in plain words. Then the chart by round and what the Agent learned. The points of every round, why a round was not adopted, the check on another task and the causes open under "Details". "Rolled back" is shown as plainly as "Upgraded".
- A better result and a new version are said apart. When the lesson did not help on another task, the card says that you have the better result and that the Agent stays on its version. When the scores are about a harder task than your own, the headline, the score and the chart say so.
- Once a gain is confirmed, the better result comes at once in a card of its own, which names what is checked next. A short second card later says only whether the Agent was upgraded, what it learned and how the check on another task went. If the run stops in between, the first card is complete as it stands.
- The chart's line is the best total so far and never falls. Every round keeps its point at its real height, the weaker ones small and muted. One criterion at a time can be held against the total. Six and more rounds stay readable on a phone, where the table keeps the first result, the one in use and the change. Reports from before the rounds are drawn the same way, with the Agent's versions ("v4", "v5") as columns.
- Where the result could be run, the card shows how many trials each version passed, apart from the criteria judges scored. Where nothing was measured, it says that every point is the judges' opinion, and a criterion nobody could verify says so.
- The buttons "Add to the standard" and "Undo this upgrade" stand in the card. Once the conversation shows that the upgrade was undone, the card says so and that button closes; the report itself stays as it was written.
- A self-evolution report is shown only when the run itself handed it over in the same turn, in the mode's own message or as the output of its `take` command, and what is shown is the run's copy. A report that only the agent wrote is left out, and the text around it stays. The CLI and the messaging channels follow the same rule. A report that is still being written holds its place without figures.
- Copying a reply or having it read aloud gives what its blocks say, not the tags. With the Floe plugin turned off, the reply itself shows that text.
- For plugin authors: the slot `ChatModule.replyBlocks` lets a plugin draw its own blocks in replies, with what the harness said and what tools returned earlier in the turn at hand, and `@prismshadow/penguin-ui/floe` exports the renderer for pages outside the Web App.
- The bar, line and scatter charts of `@prismshadow/penguin-ui` take a larger axis size and can be read without a mouse; the slider takes a formatter for its value.
