# Chat lists only the memories relevant to the Session

- **Date:** 2026-12-12
- **Type:** fix
- **Scope:** `packages/core`, `library/agent`, `library/session`, `packages/web`, `packages/ui`
- **PR:** [#2144](https://github.com/Prism-Shadow/penguin-harness/pull/2144)

[中文版](2026-12-12-session-memory.zh.md)

The Memory panel in a conversation now lists the User memory, the memory of the Session's own Workspace, and any other scope the conversation changed, and it loads them in one request. The Agent settings Memory tab still lists every scope. An edit draft names the topic's file when it differs from the title.

An import checks that `MEMORY.md` is a readable file before it writes any topic, and an index it creates leaves out the memories it skipped. Memory views drop the quotes around a quoted title and no longer repeat the frontmatter in the body, and the change card recognizes a Windows path whatever its capitalization.

A directory in a linked Git worktree now shares memory with the same directory in the main checkout. Memory saved in the worktree before this change stays in its own scope. To carry it over, export that scope in Agent settings and import it into the main checkout's scope.
