# PRFC-0042 内置只读工作区检索工具

[English](PRFC-0042-readonly-inspection-tools.md)

- Feature Name: `readonly-inspection-tools`
- Start Date: 2026-11-30
- PRFC PR: none yet (native to this repository)
- Design Issue: [Prism-Shadow/penguin-harness#1961](https://github.com/Prism-Shadow/penguin-harness/issues/1961)
- Implementation PR: —（本 RFC 落地后由它自己的实现 PR 承载）

## Summary
[summary]: #summary

本 RFC 向 [`default-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/default-config.ts) 新增两个内置只读工具。两个工具名为 `list_files` 与 `search_files`。

它们均标为 `permission: "r"`。目前内置工作区工具中只有 `read_file` 标为只读。

在 `read-only` 模式下，列目录或搜代码只能调 `exec_command`。而 `exec_command` 的权限是 `permission: "rw"`。

`list_files` 提供有界的目录列举与路径通配。`search_files` 提供有界的字面量与正则文本搜索。

两个工具均经由 [`fs-port.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-port.ts) 与会话 [沙盒策略](./PRFC-0009-sandbox.zh.md#reference-level-explanation) 执行。两者都拦截敏感配置文件，且绝不启动 Shell。

会话中途切换审批模式时，工具定义保持不变。存量 Agent 通过 [`kernel-update.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/kernel-update.ts) 按需升级，沿用 `kernel_version` 智能合并机制。

## Motivation
[motivation]: #motivation

### 仅靠 `read_file` 无法浏览陌生代码库

[`default-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/default-config.ts) 目前默认提供 7 个内置工具。文件与命令工具含 `read_file`、`edit_file`、`write_file` 与 `exec_command`。

其余三个为 `input_command`、`run_subagent` 与 `input_subagent`。其中只有 `read_file` 标为 `permission: "r"`，其余 6 个均为 `permission: "rw"`。

`read_file` 要求事先给定确切文件路径。缺少只读列目录、通配与搜索时，Agent 无法独自探索陌生仓库。

### `read-only` 审批模式下每一步检索都会阻塞或失败

用户开启 `Approve read-only` 会进入只读审批，即 `approvalMode: "read-only"`。这能让 Agent 先安全读代码，确认方案后再改文件。

许多未挂载系统沙盒后端的机器也会使用该模式。由于没有只读检索工具，Agent 只能经 `exec_command` 跑 `ls`、`find` 或 `rg`。

但 `exec_command` 的权限为 `permission: "rw"`。每次调用都会暂停交互会话等待确认，见 [#1961](https://github.com/Prism-Shadow/penguin-harness/issues/1961)。

组织的工位与工单等无人值守只读会话没有人工响应者。[`approvals.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/runtime/approvals.ts) 会立即拒绝 `exec_command`。

除非提示词已写出完整路径，否则这类会话无法找代码。

### 系统沙盒与外部插件无法覆盖默认场景

启用 [PRFC-0009](./PRFC-0009-sandbox.zh.md#reference-level-explanation) 沙盒后端时，可选 `Read Only` 预设。该预设搭配 `allow-all` 审批，受限 Shell 搜索无需人工确认。

但新装环境默认关闭沙盒开关。受限容器常拦截 [`sandbox-bwrap`](https://github.com/Prism-Shadow/penguin-harness/tree/main/plugins/sandbox-bwrap) 所用的 [bubblewrap](https://github.com/containers/bubblewrap)。

未配 WSL2 或 PowerShell 外壳的 Windows 也没有沙盒后端。把检索交给外部 MCP 服务器或插件，需逐个配置并额外拉起子进程。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **只读检索工具**：标为 `permission: "r"` 的内置工作区工具组合。

  它包含 `list_files`、`search_files` 与 `read_file`，覆盖找路径、搜文本与分页读取。

- **检索根**：单次 `list_files` 或 `search_files` 检查的目标目录或文件。它默认为会话工作区目录，并遵守会话 [沙盒策略](./PRFC-0009-sandbox.zh.md#reference-level-explanation)。

- **符号链接处理**：[`fs-port.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-port.ts) 的 `localFsPort` 与受限 [`fs-worker.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-worker.ts) 统一经 `ctx.fs` 解析链接。

  遍历会跳过失效或成环链接、越界目标与祖先回指，并遵守 [PRFC-0009](./PRFC-0009-sandbox.zh.md#reference-level-explanation) 路径掩码。

- **只读审批模式**：[`approvals.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/server/src/runtime/approvals.ts) 中的只读会话设置，即 `approvalMode: "read-only"`。

  它自动放行 `permission: "r"` 调用，并将 `permission: "rw"` 调用转交确认或无人值守拒绝。

- **会话工具前缀**：上下文打开时由 [`environment.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/environment.ts) 组装的有序工具列表。它在多轮对话与切换审批模式期间保持字节级不变，确保缓存持续命中。

### 在 `read-only` 模式下浏览代码库

假设用户在未开系统沙盒的会话中选择 `Approve read-only`。用户要求 Agent 梳理顶层包并检查 `TODO` 注释。

1. Agent 在工作区根目录调用 `list_files`，传入 `depth: 2`。因权限为 `permission: "r"`，系统自动放行并返回排序后的路径。

2. Agent 调用 `search_files`，传入 `pattern: "TODO"` 与 `glob: "packages/**/*.ts"`。

   工具返回确定性的 `path:line: text` 行，不起 Shell 也不弹窗。

3. Agent 接着对命中文件调用 `read_file`。它传入 `offset` 与 `limit` 读取上下文，整理出审查结论。

4. 用户切回 `allow-all` 执行 `edit_file` 时，会话工具前缀不变。下一轮模型请求继续复用已有缓存前缀。

### 新建与存量 Agent 的生效方式

新建 Agent 初始化配置时读取 [`default-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/default-config.ts)。生成的 `system_config.yaml` 自动包含 `list_files` 与 `search_files`。

存量 Agent 升级后，磁盘上的配置文件保持原样。启动过程绝不会在后台静默改写用户的 `system_config.yaml`。

若存量 Agent 的 `tools` 标签页未改过，可点击 **更新内核**。[`kernel-update.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/kernel-update.ts) 会平滑引入新工具。

点击 **恢复默认配置** 同样会写入最新默认工具表。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 内置工具面与 Schema 精简原则

[`default-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/default-config.ts) 中 `defaultBuiltinTools` 位于每次请求前缀前部。本 RFC 只新增两个正交工具而非三个，且均不开启 `call_description`。

与现有文件工具一样，两者直接暴露 `path`、`glob` 与 `pattern`。前端直接展示这些字段，无需模型额外生成 `description` 短句。

两个工具均不设 `forModel`，视觉与纯文本模型拿到相同 Schema。两者权限均为 `permission: "r"`，超时 `timeoutMs` 均为 `30000`。

输出上限 `maxOutputLength` 统一设为 `16000`。

### `list_files` 参数与行为

`list_files` 在检索根下按层级列举目录项，或按通配符匹配路径。

- `path`，可选 `string`：目标目录路径，可相对 `workspaceDir` 或用绝对路径。省略时默认为 `workspaceDir`。

- `glob`，可选 `string`：相对 `path` 匹配的斜杠通配模式。常见写法如 `**/*.test.ts` 或 `src/**`。

- `depth`，可选 `number`：向下递归的最大正整数深度。无 `glob` 默认 `1`，有 `glob` 默认扫全树。

- `limit`，可选 `number`：返回的最大条目数。默认为 `200`，限制在 `1` 到 `1000` 之间。

`list_files` 的执行规则如下：

- `path` 不存在时，调用以 `fatal` 状态结束。

  错误消息复用 [`path-hint.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/path-hint.ts) 与 [`read-file.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/read-file.ts) 提示；普通文件则引导改调 `read_file`。

- 条目每行输出一项，相对 `path` 表示。路径采用 [`model-visible-path.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/internal/model-visible-path.ts) 正斜杠格式，目录末尾加 `/`。

- 结果按字节字典序稳定排序，相同查询多次执行输出一致。

- 遍历始终跳过 `.git/`，默认遵守根目录内的 `.gitignore` 规则。通过 `path` 直指被忽略子目录时仍列出内容，便于检查构建产物。

- 遍历同时统计已扫目录数与返回条目数。触达上限即干净停止，末尾提示已展示数量并建议缩小 `path` 或 `glob`。

### `search_files` 参数与行为

`search_files` 在目录或单个文本文件中执行正则或字面量检索。

- `pattern`，必填 `string`：非空 JavaScript `RegExp` 表达式；`literal` 为真时按纯文本匹配。

- `path`，可选 `string`：待搜目录或单文件路径，相对 `workspaceDir` 或用绝对路径。省略时默认为 `workspaceDir`。

- `glob`，可选 `string`：搜索目录时按相对路径筛选候选文件的通配模式。

- `literal`，可选 `boolean`：设为 `true` 时按纯文本字面量匹配 `pattern`，默认为 `false`。

- `limit`，可选 `number`：返回的最大匹配行数。默认为 `100`，限制在 `1` 到 `500` 之间。

`search_files` 的执行规则如下：

- 正则语法非法或参数类型不对时立即返回纠错说明，不读取任何文件。

- 候选文件按字节字典序遍历，默认跳过 `.git/` 与 `.gitignore` 命中项。当 `path` 直指单个文件时，不做忽略过滤。

- 文件通过 [`fs-port.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-port.ts) 的 `readRange` 分块增量读取。每块之间检查 `ctx.signal`，用户中断时立即退出。

- 若文件首块含有 `NUL` 字节，目录遍历将其视为二进制文件跳过。单文件调用则返回明确的拒绝提示。

- 单文件扫描上限为 8 MiB，与 [`read-file.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/read-file.ts) 的 `READ_FILE_SCAN_CAP_BYTES` 一致。

  单次调用另有跨文件总扫描字节上限，防止大仓库卡住单轮执行。

- 目录搜索输出格式为 `relative/path:line: content`。单文件输出 `line: content`，CRLF 行尾的 `\r` 会自动剥离。

- 单行超过 500 字符时截断，末尾加 `... [line truncated]`。压缩产物的超长单行不会撑满 `maxOutputLength`。

- 输出在 [`environment.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/environment.ts) 截断前预留尾部空间自裁剪，保留末尾计数提示。零命中返回 `[no matches]`，状态为 `completed`。

### 遍历、符号链接与敏感文件保护

两个工具的所有读取均通过 [`fs-port.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-port.ts) 定义的 `ToolFs` 执行。该端口由 [`environment.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/environment.ts) 按会话配置注入为 `ctx.fs`。

宿主 Node 进程本身不受沙盒约束。在未受限会话中，`confineSpawn` 缺席或不改写 `argv`，`ctx.fs` 走进程内 `localFsPort`。

只要会话启用了 [PRFC-0009](./PRFC-0009-sandbox.zh.md#reference-level-explanation) 系统沙盒，`confineSpawn` 就会改写辅助进程 `argv`。[`environment.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/environment.ts) 随即把 `ctx.fs` 路由到受限 [`fs-worker.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-worker.ts) 子进程。

`sandbox-bwrap`、`sandbox-seatbelt`、`sandbox-wsl` 与 `sandbox-dsh` 四类后端均走该隔离通道。路径掩码、WSL 盘符转换与 [`fs-port.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-port.ts) 的 `describeFsError` 诊断因此完全一致。

`localFsPort` 与 `fs-worker.ts` 共享同一套符号链接与敏感文件规则：

- [`fs-port.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-port.ts) 与 [`fs-worker.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-worker.ts) 在 `FsDirent` 上新增 `isSymbolicLink?: boolean`。普通文件与目录无需额外跨进程查询。

- 遍历前先经 `ctx.fs.realpath` 解析检索根的规范路径。任一后端在 `readdir` 遇到符号链接时，统一调 `ctx.fs.realpath` 与 `ctx.fs.stat` 解析。

- 触发 `ENOENT` 或 `ELOOP` 的失效或成环链接、越出规范根的目标与祖先回指均被安全跳过。`fs-worker.ts` 下系统沙盒路径掩码继续拦截被掩码路径。

- 两个工具复用 [`read-file.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/read-file.ts) 的 `SECRET_BASENAMES`。

  它们按路径名与 `realpath` 拦截 `.vault.toml` 与 `.project_config.toml`；直读拒绝，遍历静默跳过。

### 提示词缓存前缀稳定性

上游提供商要求后续请求从首字节起逐字节重复前序请求，才能命中缓存前缀。前缀顺序为模型 ID、工具列表、快速参数、系统提示词、其余参数与消息历史。

`list_files` 与 `search_files` 从三方面保持会话内缓存连续：

- [`environment.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/environment.ts) 的 `listTools` 仅读取 `ToolConfig`，不看 `approvalMode`。

  中途切换 `read-only`、`allow-all`、`always-ask` 或 `deny-all` 绝不改动工具表。

- 两者均不用 [`agent-state.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/agent-state.ts) 的 `forModel` 过滤。它们也不动态删减参数，各类模型拿到恒定 Schema。

- 字典序稳定输出保证相同目录状态下的重复查询返回一致文本。

新内核 Agent 每次新开上下文，约增加 300 至 450 Token 静态前缀。实现 PR 须运行 [`prompt-cache-invariants.test.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/test/prompt-cache-invariants.test.ts) 与 [`prompt-cache-lifecycle.test.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/test/prompt-cache-lifecycle.test.ts) 报告实测增量。

### Agent State 升级策略、HMR 兼容与 AMSP 协议

[`agent-state.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/agent-state.ts) 读取的 `system_config.yaml` 中，`tools.builtin` 是工具 Schema 的唯一来源。

- [`registry.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/registry.ts) 在 `BUILTIN_TOOL_FACTORIES` 中注册 `list_files` 与 `search_files`。

  仅当 `tools.builtin` 含对应项时，`Environment` 才向模型暴露该工具。

- [`default-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/default-config.ts) 的 `defaultBuiltinTools` 写入新项，[`kernel-history.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/kernel-history.ts) 推进 `KERNEL_VERSION`。

  旧 `tools` 哈希追加进 `KERNEL_SUPERSEDED_TAB_HASHES`；若系统提示词同步调整，则一并推进 `prompt` 哈希。

- [`kernel-update.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/kernel-update.ts) 的 `applyKernelUpdate` 在 `tools` 匹配历史默认哈希时写入新工具表。

  它保留 `tools.mcpServers` 与已定制页，手改过 `tools` 的 Agent 配置保持不动。

- [PRFC-0015](./PRFC-0015-agent-state.zh.md#reference-level-explanation) 定义的热更新与状态交接无需改动 `AgentState`。运行中任务在原会话对象上结束，新开上下文从新注册表组装工具。

- [PRFC-0018](./PRFC-0018-amsp.zh.md#reference-level-explanation) 定义的 AMSP 与 Trace 记录保持不变。

  调用与流式增量复用 `tool_call` 与 `partial_tool_call_output`；结果与审批复用 `tool_call_output` 与 `approval_decision`。

## Invariants
[invariants]: #invariants

### 只读检索无副作用且受沙盒约束

> 无论检索何处，[只读检索工具](./PRFC-0042-readonly-inspection-tools.zh.md#guide-level-explanation) 都不改状态或起外壳，且遵守 [沙盒策略](./PRFC-0009-sandbox.zh.md#reference-level-explanation) 与 [检索根](./PRFC-0042-readonly-inspection-tools.zh.md#guide-level-explanation)。

只读自动放行基于两条承诺：调用不改动机器状态，也不越出会话边界。每次读取都经过会话隔离层，并跳过越界符号链接与敏感凭据文件。

一旦破坏该性质，只读自动放行就会变成写盘或凭据泄漏通道。

### 只读审批足以完成代码库浏览

> 在 [只读审批模式](./PRFC-0042-readonly-inspection-tools.zh.md#guide-level-explanation) 下，Agent 无需读写工具即可列目录、配路径、搜文本与读文件。

列目录、配路径、搜内容与读源码，是摸清陌生代码库缺一不可的四步。只要任一步仍需读写工具，交互只读会话就会步步弹窗，无人值守会话则直接被拒。

四步全部归入只读层，本 RFC 的目标才得以成立。

### 切换审批模式不改变会话工具前缀

> 会话中途切换审批模式，绝不改变暴露给模型的 [会话工具前缀](./PRFC-0042-readonly-inspection-tools.zh.md#guide-level-explanation)。

用户常先在只读模式下审阅方案，确认后再将同一会话切到允许修改。审批模式只决定调用是否自动放行，不决定上下文拥有哪些工具。

切换审批模式一旦改动工具列表，整段对话的上游提示词缓存就会失效。

## Drawbacks
[drawbacks]: #drawbacks

- **静态工具前缀增长**：新内核 Agent 新开上下文约增 300 至 450 Token 前缀。即便后续轮次命中缓存，首轮请求仍需支付缓存写入或未命中成本。

- **全放行模式下的工具重叠**：放行 `exec_command` 时，模型既可调新工具，也可跑 `rg`。系统提示词需引导常规查找走专用工具，将 `exec_command` 留给构建与管道。

- **核心层维护遍历逻辑**：核心库需跨平台维护 `.gitignore` 过滤、链接防环、二进制识别与分块扫描。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **合并为两个工具而非三个**：[#1961](https://github.com/Prism-Shadow/penguin-harness/issues/1961) 曾讨论拆成三个工具。列目录与通配查找都返回相对路径。

  合入 `list_files` 并搭配 `glob` 与 `depth`，可省掉一项工具 Schema。文本搜索因正则输入与行级输出结构不同，独立为 `search_files` 更正交。

- **专用工具优于命令白名单**：静态解析 `bash` 或 `pwsh` 放行 `ls`、`find`、`rg` 极脆弱。

  命令替换、重定向、`find -exec`、`rg --pre` 与同名程序都会绕过白名单。

- **内置工具优于仅靠沙盒或插件**：[PRFC-0009](./PRFC-0009-sandbox.zh.md#motivation) 所述沙盒在部分宿主不可用，且新装默认关闭。

  外部 MCP 插件需逐个配置并起子进程，冗长 Schema 还会拉大前缀开销。

- **智能合并优于静默改写配置**：[`agent-state.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/agent-state.ts) 中的 `tools.builtin` 归用户显式持有。

  推进 [`kernel-history.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/kernel-history.ts) 的 `KERNEL_VERSION` 可平滑升级默认表，定制过的配置则原样保留。

- **维持现状的代价**：无系统沙盒时，`Approve read-only` 无法顺畅调研代码。交互会话每次搜索都弹窗，无人值守只读会话彻底无法浏览仓库。

## Prior art
[prior-art]: #prior-art

- **[pi-mono](https://github.com/badlogic/pi-mono)**：其编码包默认保持 `read`、`bash`、`edit` 与 `write` 四工具。它另内置只读 `grep`、`find` 与 `ls`，供无 `bash` 模式与子会话使用。

  本方案补齐同一缺口，并将 `ls` 与 `find` 合为 `list_files` 省前缀。

- **[Gemini CLI](https://github.com/google-gemini/gemini-cli) 与 [OpenCode](https://github.com/sst/opencode)**：两者都将只读列目录、通配与搜索从 Shell 工具拆出。结构化工具消除了高频审批弹窗，也避开了跨平台 `find` 与 `grep` 差异。

- **[Codex CLI](https://github.com/openai/codex)**：主要靠 `Seatbelt` 与 `Landlock` 沙盒免弹窗跑 `rg` 与 `ls`。本项目的 `Read Only` 预设已支持该路径，见 [PRFC-0009](./PRFC-0009-sandbox.zh.md#reference-level-explanation)。

  内置只读工具则兜底无法挂载系统沙盒的宿主环境。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **忽略文件的精确范围**：首版需敲定仅读 `.gitignore` 与 `.git/info/exclude`，或兼顾 `.ignore`。因 `path` 可直指被忽略目录，首版应确认省略 `include_ignored`。

- **辅助进程批处理粒度**：[`fs-port.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-port.ts) 增加 `isSymbolicLink` 后，普通条目无需额外调 [`fs-worker.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/environment/tools/fs-worker.ts)。

  实现时将验证现有 `readdir` 与 `readRange` 在大型 WSL2 目录树上是否足够快，或需合入单次批量只读操作。

- **压缩阶段工具门控**：[`compaction-tool-gate.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/internal/compaction-tool-gate.ts) 目前在压缩时仅放行 `read_file`。

  实现时需决定 `compactionToolGate` 首版保持不变，还是同步放行 `list_files` 与 `search_files`。

- **缓存增量与提示词措辞**：实现 PR 将敲定 [`default-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/default-config.ts) 引导用新工具的单行提示词。同时基于 [`prompt-cache-lifecycle.test.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/test/prompt-cache-lifecycle.test.ts) 报告 Token 增量。

## Future possibilities
[future-possibilities]: #future-possibilities

- **零 Shell 调研型子 Agent**：可在 `tools.builtin` 仅保留三个只读工具。父 Agent 即可把代码调研交给在任何模式下都无法跑命令或改文件的子会话。

- **轻量级符号大纲模式**：若后续 Trace 显示模型在搜索后仍频繁通读大文件，可评估符号大纲。该能力同样须满足前缀 Token 预算要求。

---

## Changes

### v1.0.0

- 初始版本（草案，原生于此仓库）。
