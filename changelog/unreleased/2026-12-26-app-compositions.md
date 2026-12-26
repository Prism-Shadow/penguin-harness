# Ready-made pieces for the apps Agents write

- **Date:** 2026-12-26
- **Type:** feature
- **Scope:** `agent-development`, `kit-site`

[中文版](2026-12-26-app-compositions.zh.md)

An Agent that builds an app for you now has ten pieces of a page to begin with, besides the whole pages and the single parts: a list with search, filter and actions on several rows, figures with a chart, the head of one thing's page, settings with save and undo, a dialog to create or edit, a form in steps, a list beside the chosen thing, uploads with progress, a question to an Agent, and a first-use checklist. It copies one and changes it to your task. Each works in Chinese and English, light and dark, on a phone and with the keyboard, and covers loading, empty and failed.

## Details

- The pieces are in `skills/penguin-plugin/compositions/`; `ask-agent-handler.ts` holds the server part of `ask-agent.tsx`.
- The index in the Skill names a composition before the parts, and the generator stops when a name and a file don't match.
- A test compiles each piece as the server does, holds it to the UI rules and draws all its states.
- The Skill gives the command that copies a piece, and each piece says that its margin comes from the `PageFrame` around it.
- `look.mjs --design` has a new rule, `against-the-edge`: words less than 12 px from the side of the page, or a control less than 8.
