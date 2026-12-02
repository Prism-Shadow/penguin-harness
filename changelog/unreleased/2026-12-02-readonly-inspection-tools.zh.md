# 内置只读工作区检视工具（`list_files` 与 `search_files`）

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `server`, `library/session`, `web`, `cli`, `docs`
- **PR:** [#2024](https://github.com/Prism-Shadow/penguin-harness/pull/2024)
- **Issue:** [#1961](https://github.com/Prism-Shadow/penguin-harness/issues/1961)

[English](2026-12-02-readonly-inspection-tools.md)

新增两个默认标记为 `permission: "r"` 的内置只读工作区检视工具 `list_files` 与 `search_files`（[PRFC-0042](https://github.com/Prism-Shadow/penguin-harness/pull/1982)），使处于 `read-only` 审批模式的会话无需调用 Shell 即可列举目录、按通配符匹配路径并搜索文件内容。

## 细节

- 新增 `list_files`（`path`、`glob`、`depth`、`limit`），提供受界目录列举与路径通配：输出正斜杠相对路径并为目录附加尾部 `/`，采用线性时间动态规划通配匹配（支持 `*`、`?`、`[...]`、POSIX 字符类、`{a,b}`、`**`）与确定性排序，默认遵循 `.gitignore` 与 `.git/info/exclude`，同时允许通过 `path` 直接检视被忽略的目录。
- 新增 `search_files`（`pattern`、`path`、`glob`、`literal`、`limit`），提供受界常规文件正则与字面量内容搜索：结合前置静态 ReDoS 校验与每批 50ms `node:vm` 执行超时、NUL 字节二进制检测、跨 256 KiB 分块的 UTF-8 逻辑行拼接、与 `read_file` 一致的 1 起始行号以及 500 字符命中居中裁剪。
- 当 `limit`、检视条目数、访问目录数、单文件字节数、累计扫描字节数、不可读条目或 `maxOutputLength` 上限提前终止扫描时，始终附加明确的部分覆盖说明；仅在完整穷尽目标范围时才返回 `[no matches]`、`[no matching files]` 或 `[empty directory]`。
- 在进程内（`localFsPort`）与受限沙箱辅助进程（`fs-worker.ts`，经 `stdin` 引导加载）间共享同一检视运行时，执行 `O_NOFOLLOW | O_NONBLOCK` 与 `(dev, ino)` 描述符校验、单次调用规范检视根目录符号链接收敛、按调用协作取消（`__cancel`），以及覆盖 `read_file`、`list_files`、`search_files` 与缺失路径提示的不区分大小写多跳 `.vault.toml` 和 `.project_config.toml` 防护。
- 由实际执行的 `Session` 在内存审批上下文中标记 `toolPermission`，使跨 Agent 子智能体在 `read-only` 模式下按子 Agent 自身的工具权限判定自动放行，同时保持 AMSP 协议记录零变更。
- 将 `KERNEL_VERSION` 推进至 `2026-12-02` 以支持 Agent State 按需智能合并，并在 Web、Session、CLI 与双语文档中补齐工具别名、目标摘要、审批详情与使用说明。
