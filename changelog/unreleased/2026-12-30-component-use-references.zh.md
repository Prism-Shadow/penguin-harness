# penguin-orchestration Skill 改为简短索引，每个组件一份参考

- **Date:** 2026-12-30
- **Type:** refactor
- **Scope:** `plugins/agent-development`, `plugins/browser-automation`, `plugins/multimodal-tools`, `plugins/storage`, `plugins/task-manager`
- **PR:** [#2602](https://github.com/Prism-Shadow/penguin-harness/pull/2602)

[English](2026-12-30-component-use-references.md)

`penguin-orchestration` 原来用一个 17.8 KB 的文件讲完 `penguin` CLI 的全部用法。现在这个文件是不到 5 KB 的索引：最常见任务的命令、缺省值、哪些事要用户同意，以及一张从用户需求指向对应参考的表，每次只读其中一份。

## 细节

- `reference/` 新增 16 份参考：chat、session、agent、project、workspace、mcp、memory、plugins、app-center、backup、cost、trigger、machines、file-browser、terminal 和 world（聊天软件）。每份写明任务所用的命令、怎样核对结果、限制，以及 Agent 做不到时用户该点哪里。
- Skill 的描述列出它覆盖的内容，包括微信等聊天软件，并要求在第一条 `penguin` 命令之前阅读。
- 顺带更正：`penguin agent create` 的参数是 `--plugins`，不是 `--skills`；`penguin run` 发起的对话一开始就是归档状态，`penguin session ls` 加 `-a` 才会列出；开始时间已过的重复任务会立即触发一次。
- `penguin-config` 写明怎样处理密钥保险柜里的密钥：同时指明 Project、Agent 和数据目录，值由用户自己填写。
- `penguin-sdk` 和 `unified-llm-api` 原来说新的密钥在下一个任务生效。实际上它在新对话中生效，或在上下文压缩之后生效。
- 对照代码检查了 `penguin-config`、`browser-automation`、`multimodal-tools`、`storage` 和 `task-manager`，并更正了其中的错误。
