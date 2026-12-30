# Coding agents find the interface rules before they change a screen

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `kit`, `web`, `agents`

[中文版](2026-12-23-agents-read-the-ui-rules.zh.md)

The component kit's guide stands with the repository's other skills, so an agent that changes a screen finds it, and what was out of date in the two interface guides is corrected.

## Details

- `.agents/skills/penguin-kit` is a link to `packages/kit/skills/penguin-kit`: one source, nothing to keep in step. Each pattern is a file of its own, so an agent reads one flow instead of all of them.
- `penguin-harness-frontend` is about how the Web App behaves. What it said about the docs, landing and gallery sites and about `packages/ui` is in its `reference/penguin-ui.md`.
- `node scripts/check-agent-guides.mjs` fails when one of the two guides names a file, a script, a command or a heading that isn't there, or when a page has nothing left to look up. CI runs it.
