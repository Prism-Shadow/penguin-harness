# The context panel tells its parts apart by color

- **Date:** 2026-12-23
- **Type:** feature
- **Scope:** `library/session`, `kit`, `library/observability`, `library/trace`, `plugins/storage`, `web`, `docs`

[中文版](2026-12-23-context-colours.zh.md)

The context panel gives each kind of content its own color, where it used to show six strengths of one blue. Its bar covers the room up to where compaction starts, and every percentage counts against that room, so the parts add up to the figure at the top and a new row says how much space is free. The compaction threshold is now a row with a menu, which replaces the dashed marker on the bar; choosing a size still asks before it changes the agent.

The Cost Center, the Trace timeline, the storage settings and pie charts in Mermaid diagrams use the same set of colors for kinds.
