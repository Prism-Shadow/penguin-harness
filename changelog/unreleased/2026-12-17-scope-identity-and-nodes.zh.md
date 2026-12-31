# 在共享数据库中持久化服务器身份与 Scope 节点

- **Date:** 2026-12-17
- **Type:** refactor
- **Scope:** `library/scope`, `library/db`, `library/project`, `server`
- **PR:** [#2005](https://github.com/Prism-Shadow/penguin-harness/pull/2005)

[English](2026-12-17-scope-identity-and-nodes.md)

新增 `@prismshadow/penguin-library-scope`，以 `<root>/server-id` 作为权威服务器身份，并在共享的 `web.db` 中存储层级 Scope 节点以及仅用于恢复检测的最近观测服务器身份标记，同时保持 `Db` 接口不变。

## 细节

- 将 Project 的创建与删除通过共享 SQLite 保存点绑定到 `/projects`：移除最后一条活跃项时会将其转入逻辑回收站而不删除物理项目目录，重用同名会分配新的节点 ID。
- 启动时为早期 0.2.x 既有项目补建 Scope 绑定，若 `/projects` 已被分离则跳过回填（见[向后兼容](2026-12-17-backward-compatibility.zh.md)）。
- 将领域事件类型从 `library/project` 迁回各自所属库，协议载荷保持不变。
