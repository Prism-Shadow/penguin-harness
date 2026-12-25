# First steps with an app, its cost and its publishing

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `server`, `core`
- **PR:** [#2375](https://github.com/Prism-Shadow/penguin-harness/pull/2375)

[中文版](2026-12-22-first-steps.zh.md)

## Changes

- "Build New App" and the other prompts with a blank to fill in select that blank, so what you type takes its place. The caret used to be above the instructions, and the blank was sent as it was.
- "Publish App" offers an app the Agent built as a plugin and linked from its own folder. It used to say there were no apps right after "Build New App" had made one.
- The Cost Center names Agents by their display names, in the filter and in the chart. Two Agents of one name also show their ids, and a deleted Agent shows its id.
- A model without an API key, on its provider's default address, is refused with a message that names the model and says what to set. It used to read "has no API key for null".

## Tests

- Three browser specs walk the home page's examples against the scripted model: several apps at work at once, an Agent evaluated and optimized, and an app made from one sentence, changed while open and offered for publishing.
