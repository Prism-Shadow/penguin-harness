# Coding agents find the interface rules before they change a screen

- **Date:** 2026-12-23
- **Type:** process
- **Scope:** `kit`, `web`, `agents`

[中文版](2026-12-23-agents-read-the-ui-rules.zh.md)

An `AGENTS.md` at the root of the repository now says what to read before which change, and `CLAUDE.md` brings it in for Claude Code. The component kit's guide stands with the repository's other skills, so an agent that changes a screen finds it, and what was out of date in the two interface guides is corrected.

## Details

- `/AGENTS.md` and `/CLAUDE.md` are ordinary files now and no longer ignored. In a checkout where they were private links, taking this change replaces the two links without a word; what they pointed to stays as it was. To have a private file read all the same, keep it at `design/AGENTS.md`: `AGENTS.md` asks an agent to read it where it exists. Don't commit a link in their place.
- `.agents/skills/penguin-kit` is a link to `packages/kit/skills/penguin-kit`: one source, nothing to keep in step. The guide lists the full-page blocks, and each pattern is a file of its own, so an agent reads one flow instead of all of them.
- `penguin-harness-frontend` is about how the Web App behaves. What it said about the docs, landing and gallery sites and about `packages/ui` is in its `reference/penguin-ui.md`.
- `node scripts/check-agent-guides.mjs` fails when `AGENTS.md` or one of the two guides names a file, a script, a command or a heading that isn't there, or when a page has nothing left to look up. The kit site's tests run it.
- The Markdown pages of the kit's docs keep a component's tag where a sentence names one: before, `<Toaster />` came out as two empty backticks.
