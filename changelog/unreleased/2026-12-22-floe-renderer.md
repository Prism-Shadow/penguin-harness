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
- The self-evolution report is one card: the outcome in a sentence, the score, the trials, the Agent's version, the chart and what it learned. The points, the check and the causes open under "Details"; why nothing was adopted stays in the open. "Rolled back" is shown as plainly as "Upgraded", and a criterion nobody could verify says so. Its columns are the Agent's own versions ("v4", "v5"), and an attempt that was not adopted says so, with the reason when the run gives one. The chart draws the version in use strongest and holds each such attempt, thin and muted, against its level. Where the result could be run, it shows how many trials each version passed, apart from the criteria judges scored. Where nothing was measured, the card says that every point is the judges' opinion. The chart draws the total, every score at its real height, and one criterion at a time, picked from a menu, can be held against it. The buttons "Add to the standard" and "Undo this upgrade" stand in the card. Once the conversation shows that the upgrade was undone, the card says so and that button closes; the report itself stays as it was written.
- Copying a reply or having it read aloud gives what its blocks say, not the tags. With the Floe plugin turned off, the reply itself shows that text.
- For plugin authors: the slot `ChatModule.replyBlocks` lets a plugin draw its own blocks in replies, and `@prismshadow/penguin-ui/floe` exports the renderer for pages outside the Web App.
- The bar, line and scatter charts of `@prismshadow/penguin-ui` take a larger axis size and can be read without a mouse; the slider takes a formatter for its value.
