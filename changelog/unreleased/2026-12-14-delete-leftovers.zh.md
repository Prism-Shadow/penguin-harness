# Server、Web App：删除对话或 Project 不再因服务端无权删除的文件而失败

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `server`, `web`, `session`, `project`, `trace`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)
- **Issue:** [#2196](https://github.com/Prism-Shadow/penguin-harness/issues/2196)

[English](2026-12-14-delete-leftovers.md)

删除对话会连带删除其子会话及它们的 scratchpad。scratchpad 里若有服务端用户无权写入的目录（例如以 root 运行的命令建的目录），清理会在第一个文件上因 `EACCES` 中止：请求返回 500「服务器内部错误」，什么都没删，每次尝试还会在 `error_records` 里多一条 `internal`。

- `library/http` 新增 `remove-tree`，在操作系统允许的范围内删除整棵目录树：因 `EACCES`、`EPERM` 或 `EBUSY` 删不掉的条目跳过，连同错误码一并返回；其他错误照常抛出。
- 删除对话的顺序改为 scratchpad、Trace 文件、索引行及其附属，子会话先于父会话。中途因意外错误停下时，对话仍在列表中且能打开，再删一次即可完成。
- `DELETE /api/sessions/:sessionId` 无残留时仍返回 204；有残留时返回 200 与 `{ skipped: [{ path, code }], skippedTotal }`，路径最多列 50 条，另附总数。归档页批量删除在 `{ done, missing }` 之外附带同样两个字段。`DELETE /api/projects/:projectId` 同理。
- 每次这样的删除记一条异常：错误码 `permission_denied`（只剩被占用的文件时为 `file_busy`），分类 `unexpected`。删除对话的记录归属该对话；删除 Project 的记录不归属任何 Project，只有管理员可见。
- Web App 的侧栏、已归档对话页、归档页批量删除与 Project 设置，在删除留下文件时弹出对话框：说明几个文件未能删除及原因，在可选中的区块里列出路径，并提供「复制路径」。
