# 一个 Project 的配置文件不是合法的 TOML 时，不再让所有 Project 都消失

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `http`, `observability`, `platform`, `project`, `plugin`, `session`, `docs`
- **PR:** [#2584](https://github.com/Prism-Shadow/penguin-harness/pull/2584)

[English](2026-12-22-project-config-unreadable.md)

一个 Project 的 `.project_config.toml` 里只要有一处语法错误，整个 Project 列表就会失败，返回“Internal server error”，其他 Project 也看不到。现在列表会照常列出所有 Project；需要这个文件中设置的操作，会在 Web App 和 CLI 中指出要改的文件和行号。

## 细节

- `GET /api/projects` 列出这样的 Project 时带有 `configFault`，其他 Project 照常列出。
- 需要其中设置的请求返回 `500` `project_config_unreadable`，`details` 中有文件、行、列和原因。
- 错误不再打印出错位置前后的几行，因为其中可能有 API key。`penguin config` 也是如此。插件加载器写进服务器日志的那一行仍会打印。
