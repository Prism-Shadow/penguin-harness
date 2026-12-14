# 本批次的向后兼容

- **Date:** 2026-12-14
- **Type:** process
- **Scope:** `core`, `server`
- **PR:** [#2202](https://github.com/Prism-Shadow/penguin-harness/pull/2202)
- **Issue:** [#2192](https://github.com/Prism-Shadow/penguin-harness/issues/2192)

[English](2026-12-14-backward-compatibility.md)

本批次的兼容决定集中记录于此，功能条目只引用本文件，不重复叙述。

## 旧版本打开新版本建出的 Project

[服务端新建的 Project 在原位置留链接](2026-12-14-fix-layout-conflict-default-project.zh.md)。仍支持的旧形态：0.2.18 及更早、在 `<root>/<id>` 打开 Project 的版本。它经链接到达该 Project 在 `projects/` 下的目录，与它打开 [2026-11-20 迁移](../0.2.19/2026-11-20-backward-compatibility.zh.md)移入的 Project 时相同。

### 生效范围

本版本起新建的 Project，以及全新数据根上供给的 `default_project`。0.2.19 至 0.2.22 新建的 Project 没有链接；已同时有 `<root>/<id>` 与 `<root>/projects/<id>` 的数据根启动时仍会停止。

### 用户需要做什么

不需要。

### 何时移除

保留到 1.0，由 core 的 `state/layout-migration/` 所有者随布局迁移一并删除，其清理步骤连同迁移留下的链接一起删除这些链接。
