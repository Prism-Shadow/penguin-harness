# 文件路由不再跟随链接走出所属目录

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `server`, `organization`, `workbench`
- **PR:** [#2223](https://github.com/Prism-Shadow/penguin-harness/pull/2223)

[English](2026-12-11-file-routes-no-links.md)

四个按客户端给出的路径读写文件的路由，现在在磁盘上解析路径并将其限定在所属目录内：不跟随目录里的符号链接。

- **组织手册**（`…/organizations/:orgId/handbook` 与 `…/handbook/files/*path`）：文档必须是 `handbook/` 内、不经任何链接到达的普通文件。链接按文档不存在处理（404），不会被删除，也不会被写穿：路径途经链接的写入或删除以 `400 invalid_path` 拒绝。`handbook/` 目录本身仍可以是链接，有意放在别处的知识库照常可用。
- **Workbench 页面**（`…/workbenches/:id/ui/*`）：`ui/` 下的文件以及 TSX 页面编译出的代码，只有是不经链接到达的普通文件才会返回，否则为 404。
- **Session scratchpad 文件**（`GET /api/sessions/:sessionId/scratchpad/:fileName`）：scratchpad 里的链接返回 404。
- **撤回带附件的排队消息**：被替换成链接的附件不再随撤回返回。

检查统一由 `@prismshadow/penguin-library-http/contained-file` 中的共享函数完成，插件页面此前用的也是它（`containedFile`，仍从 `@prismshadow/penguin-server/plugin` 再导出）。
