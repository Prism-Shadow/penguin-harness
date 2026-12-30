# 打开页面时，服务器不再因为检查插件库而停顿

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `plugin`, `agent`, `server`
- **PR:** [#2382](https://github.com/Prism-Shadow/penguin-harness/pull/2382)

[English](2026-12-23-plugin-list-in-slices.md)

凡是要列出插件的页面，包括对话里的输入框，此前都会让服务器一口气查看约 2,500 个插件文件，而且查两遍。这段时间里的其他请求，包括这个对话自己的消息，都得等它结束。现在服务器只检查其中三分之一的文件，每个页面只检查一遍，每次只做几毫秒，中间会先回应其他请求。

## 细节

- `GET /api/plugins` 和 Agent 列表在每次请求时都会检查文件，改动仍会立即显示。`GET /api/projects/:projectId/agents/:agentId/plugins` 可沿用两秒内的检查结果。
- 插件顶层目录中插件库用不到的部分，例如附带的数据和源码，不再检查。
- `PluginLibrary` 与 `AgentPluginLibrary` 新增方法 `current()`，`@prismshadow/penguin-core` 导出 `currentLibraryPlugins()`。
