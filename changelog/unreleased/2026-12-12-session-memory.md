# Chat loaded only the memories relevant to the session

- **Date:** 2026-12-12
- **Type:** fix
- **Scope:** `packages/core`, `library/agent`, `library/session`, `packages/web`, `packages/ui`
- **PR:** [#2144](https://github.com/Prism-Shadow/penguin-harness/pull/2144)

[中文版](2026-12-12-session-memory.zh.md)

Chat listed user memory, the current workspace and other scopes changed in the conversation in one request. Agent settings kept the full list. Edit drafts included the file name when it differed from the title.

Imports checked that `MEMORY.md` was readable before writing topics and excluded skipped entries from new indexes. Memory views removed stray quotes from titles and repeated frontmatter from the body. Change cards recognized Windows paths with different capitalization.

Linked Git worktrees began sharing memory with the corresponding directory in the main checkout. Existing worktree notes stayed in their original scopes. To carry them over, export them in Agent settings and import them into the main checkout’s scope.
