# Server, Web App: deleting a chat or a Project no longer fails on files the server may not remove

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `server`, `web`, `session`, `project`, `trace`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)
- **Issue:** [#2196](https://github.com/Prism-Shadow/penguin-harness/issues/2196)

[中文版](2026-12-14-delete-leftovers.zh.md)

Deleting a chat removes its subagent chats and their scratchpads. When a scratchpad held a folder the server's user could not write, for example one a command running as root had created, the removal stopped at the first file with `EACCES`. The request answered 500 「服务器内部错误」, nothing was deleted, and `error_records` gained an `internal` row on every attempt.

- A new helper in `library/http` (`remove-tree`) removes a tree as far as the operating system allows. Entries refused with `EACCES`, `EPERM` or `EBUSY` are skipped and returned with their code; any other error still throws.
- A chat's deletion removes its scratchpad, then its Trace files, then its index row and everything attached to it, children before their parent. If it stops on an unexpected error, the chat still lists and opens, and deleting it again completes the job.
- `DELETE /api/sessions/:sessionId` still answers 204 when nothing is left. When files stay, it answers 200 with `{ skipped: [{ path, code }], skippedTotal }`: at most 50 paths, plus the total. The archive page's batch delete adds the same two fields to `{ done, missing }`. `DELETE /api/projects/:projectId` behaves the same way.
- Each such deletion records one error: `permission_denied`, or `file_busy` when only busy files stayed, with kind `unexpected`. A chat deletion's record belongs to the chat; a Project deletion's record belongs to no Project, so only an admin sees it.
- In the Web App, the sidebar, the archived-chat page, the archive page's batch delete and Project settings open a dialog when a deletion leaves files behind. It says how many files stayed and why, lists their paths in a selectable block, and offers **Copy paths**.
