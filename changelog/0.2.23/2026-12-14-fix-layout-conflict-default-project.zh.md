# Core、服务端：旧版本为 Project 另建的目录不再使服务端无法启动

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `core`, `server`
- **PR:** [#2202](https://github.com/Prism-Shadow/penguin-harness/pull/2202)
- **Issue:** [#2192](https://github.com/Prism-Shadow/penguin-harness/issues/2192)

[English](2026-12-14-fix-layout-conflict-default-project.md)

不认识 `projects/` 层的旧版本（0.2.18 及更早）总在 `<root>/<id>` 打开 Project。数据根上由新版本在 `projects/` 下建出的 Project（最常见的是全新数据根初始供给的 `default_project`）原位置什么都没有，旧版本第一次写它（改名、保存模型、新建 Agent）就会在顶层另建一个含 `.project_config.toml` 的真实目录。新版本下次启动随即以 `LayoutMigrationError`（`project_folder_conflict`）停止，桌面端无法启动。

## 细节

- **两个目录中有一个未被使用时，照常启动。** 未被使用指只有内置 Agent，没有对话、Workspace、草稿、记忆或组织。启动时把未被使用的目录移到 `<root>/.layout-conflicts/<id>-<UTC 时间>/`，并使用另一个。两个都未被使用时，移走顶层那个。两个都有内容时仍停止启动，不移动任何东西；提示写明各目录有什么、为什么会有两个，以及不保留的那个该移到哪里。任何内容都不会被删除。
- **新建的 Project 在原位置留链接。** 新建 Project，以及在全新数据根上供给 `default_project` 时，在 `<root>/<id>` 留下与布局迁移移动 Project 时相同的链接：POSIX 为相对符号链接，Windows 为目录联接。旧版本写到这里的内容落在该 Project 的目录里。
- **每次启动为还没有链接的 Project 补上链接。** 这包括 0.2.19 至 0.2.22 新建的 Project。
- **链接的限制：** 只在该名字下没有任何条目时创建，且只为含下划线的 id 创建。服务端与插件按需在顶层建自己的目录，名字为单个单词或 kebab-case，因此链接不会占用它们。旧版本写入没有链接的 Project 时，由第一条处理。
- 删除 Project 时，原位置指向该 Project 的链接一并删除。
- 兼容什么、保留多久：见 [2026-12-14 向后兼容](2026-12-14-backward-compatibility.zh.md)。
