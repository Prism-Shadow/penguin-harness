# Starting several subagents at once no longer drops one

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `core`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-12-24-parallel-subagent-start.zh.md)

- A conversation has room for eight background subagents. When several were started in one go and the room ran out, one that had been registered but did not run yet was taken for an idle one and removed. Its call failed with `subagent session disposed`, and its work was never done. A subagent is now registered in the same step in which its run starts, so it keeps its place.
