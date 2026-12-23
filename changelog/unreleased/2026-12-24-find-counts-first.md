# The find bar says "No results" only when it has searched everything

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`, `kit`

[中文版](2026-12-24-find-counts-first.zh.md)

In a long conversation, the find bar could show "No results" in red for a moment before it had looked at every message, even for a word that is there hundreds of times. It now stays empty until it has a match or has searched everything, and the full count comes sooner. In the kit, `FindBar` takes `searching` for a count that isn't final yet.
