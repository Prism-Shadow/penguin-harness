# Project 配置文件不是合法的 TOML 时，会指出文件和行号

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `core`, `project`, `plugin`, `session`, `web`, `docs`

[English](2026-12-22-project-config-unreadable.md)

Project 的 `.project_config.toml` 里只要有一处语法错误，整个 Web App 就无法使用：所有页面一直停在灰色占位，其他 Project 也一样，CLI 则打印“Internal server error”。现在 Web App 可以打开，在页面顶部写明文件和行号，并提供“重试”。CLI 也会打印同样的位置。

## 细节

- `GET /api/projects` 列出这样的 Project 时带有 `configFault`，其他 Project 照常列出。
- 需要其中设置的请求返回 `500` `project_config_unreadable`，`details` 中有文件、行、列和原因。
- 点“重试”后如果文件已改好，打开着的页面会重新读取数据；打开着的对话、运行中的应用，以及有未保存修改的页面都保持原样。在文件损坏期间启动的服务器跳过了这个 Project 的插件，下次启动时才加载。
- 错误不再打印出错位置前后的几行，因为其中可能有 API key。`penguin config` 和服务器日志也是如此。
