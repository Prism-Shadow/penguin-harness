# The Agents panel lists a Task's subagents as a tree

- **Date:** 2026-12-25
- **Type:** improvement
- **Scope:** `web`, `session`, `kit`

[中文版](2026-12-25-subagents-as-tree.zh.md)

The Agents panel shows who started whom as a list of rows at normal text size, instead of a drawing that shrank until it fitted. With ten subagents you can read every task, time and status without zooming.

## Details

- Subagents of the same Agent are named by their task.
- The list scrolls when it is long, and the arrow keys move through it. Enter opens the one you are on.
- The zoom buttons are gone, since nothing shrinks any more.
- The kit's `SubagentTreeRow` takes a `SubagentChipDescription`, which is cut before the name is.
- The kit's `Tree` takes `foldable={false}` for a tree that is always open, and typing a letter moves through a `SubagentTree`.
