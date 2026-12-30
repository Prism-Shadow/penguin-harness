# The approval card asks a plain question and shows an edit as one change

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `web`, `kit`

[中文版](2026-12-25-approval-card.zh.md)

The card of a waiting tool call now stands under the steps and asks in words: “Edit release-plan.md?”, “Run this command?”. An edit is shown once, as what goes and what comes. What you have to know first, such as a path outside the workspace, stands right under the question, and arguments have readable names. Deny and Allow once are the loudest things on the card; their keys are in the tooltips.

- A command that ended with an error code no longer has a tick.
- A request that is tried again is one line with its countdown, no longer three.
- A run you stopped says so once.
- A subagent's row is named by its task instead of its session id.
- A screen reader hears the question of every call that waits.
