# The cards in a reply match the rest of the app

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `web`, `kit`

[中文版](2026-12-25-cards-in-replies.zh.md)

The cards an agent puts into a reply (questions, forms, steps, notices, weather, clocks, countdowns, readings, charts, machine states) are drawn anew with the app's own components. The answers of a question are full rows with a mark, a form says under each field what is missing, a reading past its limit says so in a word, and a chart names its unit once and keeps readable figures. A card that can't be drawn is one line; what the agent wrote opens under it. Replies you already have show the new cards too.

The component kit gains Option List, Sparkline and Clock Face, and Progress takes a `variant`.
