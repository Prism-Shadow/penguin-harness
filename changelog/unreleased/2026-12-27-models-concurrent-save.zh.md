# 保存模型时保留其他页面和命令行的改动

- **Date:** 2026-12-27
- **Type:** fix
- **Scope:** `core`, `library/model`, `library/project`, `server`, `web`
- **PR:** [#2543](https://github.com/Prism-Shadow/penguin-harness/pull/2543)

[English](2026-12-27-models-concurrent-save.md)

修复了在模型页保存时可能删掉另一页或 CLI 刚新增的模型的问题。只改模型名称时，同一模型刚调整的上下文窗口和项目新选的默认模型都会保留。

## 细节

- 编辑框只提交改过的字段。如果另一处已改了同一个名称、删除了模型或改了模型 ID，服务端会拒绝过期的保存请求，编辑框保留草稿。
- CLI、SDK 和服务端依次更新同一个项目配置文件，修改模型时保留无关的工具绑定和扩展字段。
