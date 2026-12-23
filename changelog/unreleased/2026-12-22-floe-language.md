# Floe: native UI in a reply

- **Date:** 2026-12-22
- **Type:** feat
- **Scope:** `floe`, `cli`, `messaging`
- **PR:** [#2351](https://github.com/Prism-Shadow/penguin-harness/pull/2351)

[中文版](2026-12-22-floe-language.zh.md)

A reply can carry native UI: figures with their change and source, charts, steps, timelines, choices, forms, and small calculators whose figures follow a slider. The agent writes them as tags in ordinary Markdown. No code from the model runs.

## Details

- `@prismshadow/floe` is the language: a parser that has a tree for any part of a reply that has arrived, expressions with a fixed set of functions and a step limit, checked props for each component, a text form, and the texts an answer puts in the message box. A mistake costs one attribute, never the reply.
- `@penguinharness/floe` is a built-in plugin, preinstalled in every Project and pre-selected for new agents. Its `floe` Skill teaches the language. An agent that also has the A2UI Skill uses Floe; A2UI blocks still work.
- The CLI and the messaging channels show the blocks as text: a figure with its change and source, a chart as its table, a question as numbered options. While a reply streams in a terminal, text prints at once and a block prints when it closes.
- `Evolution` is the report of a self-evolution run as a block: scores before and after, the check on another task, the outcome and what was learned. Scores are listed under the Agent's own versions (`v4`, `v5`); a version that was not adopted is `Attempt 1`, with the reason when the report gives one. A run in rounds keeps its own names (`Round 2`), names its best result, says in words what is better, and names the harder task when the scores are not about the reader's own. A better result is said apart from a version that stays, and a run may report the two one after the other. A result that can be run also shows how many of its trials each version passed. Points that no trial measured are named as the judges' opinion. The check on another task says whether the new version did better, no worse or worse there.
- A text of a component can be written once per language (`label={{en: "Undo", zh: "撤销"}}`), so that a script's button follows the reader's interface.
