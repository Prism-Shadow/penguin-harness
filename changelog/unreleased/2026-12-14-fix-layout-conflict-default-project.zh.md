# Core、服务端：服务端新建的 Project 在原位置留链接，旧版本不再为它另建目录

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `core`, `server`
- **PR:** [#2202](https://github.com/Prism-Shadow/penguin-harness/pull/2202)
- **Issue:** [#2192](https://github.com/Prism-Shadow/penguin-harness/issues/2192)

[English](2026-12-14-fix-layout-conflict-default-project.md)

不认识 `projects/` 层的旧版本（0.2.18 及更早）总在 `<root>/<id>` 打开 Project。数据根上由新版本在 `projects/` 下建出的 Project（最常见的是全新数据根初始供给的 `default_project`）原位置什么都没有，旧版本第一次写它（改名、保存模型、新建 Agent）就会在顶层另建一个含 `.project_config.toml` 的真实目录。新版本下次启动随即以 `LayoutMigrationError`（`project_folder_conflict`）停止，桌面端无法启动。

## 细节

- 新建 Project，以及在全新数据根上供给 `default_project` 时，在 `<root>/<id>` 留下与布局迁移移动 Project 时相同的链接：POSIX 为相对符号链接，Windows 为目录联接。旧版本写到这里的内容落在该 Project 的目录里。该名字已有任何条目时保持原样，不留链接。
- 删除 Project 时，原位置指向该 Project 的链接一并删除。
- 兼容什么、保留多久：见 [2026-12-14 向后兼容](2026-12-14-backward-compatibility.zh.md)。
