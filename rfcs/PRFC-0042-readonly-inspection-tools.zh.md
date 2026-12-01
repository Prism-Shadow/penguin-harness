# PRFC-0042 内置只读工作区检索工具

[English](PRFC-0042-readonly-inspection-tools.md)

- Feature Name: `readonly-inspection-tools`
- Start Date: 2026-11-30

## Summary
[summary]: #summary

本 RFC 向默认内置工具目录新增两个标为 `permission: "r"` 的精简工具：`list_files` 与 `search_files`。

目前内置工作区工具中只有 `read_file` 标为只读。在 `read-only` 审批模式下，列举目录或搜索代码迫使 Agent 调用权限为 `permission: "rw"` 的 `exec_command`。

`list_files` 提供有界的目录列举与路径通配，`search_files` 提供有界的字面量与正则文本搜索。

两个工具均严格经由会话文件系统边界与 [沙盒策略](./PRFC-0009-sandbox.zh.md#reference-level-explanation) 执行，拦截敏感凭据文件，且绝不启动 Shell。

会话中途切换审批模式时工具定义保持不变，存量 Agent 通过 `kernel_version` 智能合并流程按需接入这两个工具。

## Motivation
[motivation]: #motivation

### 仅靠 `read_file` 无法浏览陌生代码库

系统默认提供七个内置工具：`read_file`、`edit_file`、`write_file`、`exec_command`、`input_command`、`run_subagent` 与 `input_subagent`。

其中只有 `read_file` 标为 `permission: "r"`，其余六个内置工具均为 `permission: "rw"`。

`read_file` 要求事先给定确切文件路径。缺少只读目录列举、路径通配与文本搜索时，Agent 无法独自探索陌生仓库。

### `read-only` 审批模式下每一步检索都会阻塞或失败

用户开启 `Approve read-only`（`approvalMode: "read-only"`），让 Agent 先安全审阅代码再执行修改；许多未启用系统沙盒后端的机器也会使用该模式。

由于没有只读检索工具，Agent 只能退而经 `exec_command` 执行 `ls`、`find` 或 `rg`。

但 `exec_command` 的权限为 `permission: "rw"`，每次搜索都会暂停交互会话等待人工确认，见 [Prism-Shadow/penguin-harness#1961](https://github.com/Prism-Shadow/penguin-harness/issues/1961)。

组织的工位与工单等无人值守 `read-only` 会话没有人工审批者，会立即拒绝 `exec_command`；除非提示词已写出完整路径，否则无法发现文件。

### 系统沙盒与外部插件无法覆盖默认场景

启用 [PRFC-0009](./PRFC-0009-sandbox.zh.md#reference-level-explanation) 系统沙盒后端时，`Read Only` 预设将只读隔离与 `allow-all` 审批搭配，使受限 Shell 搜索无需人工确认。

但新装环境默认关闭沙盒开关，受限 Linux 容器也常拦截 [bubblewrap](https://github.com/containers/bubblewrap)。

未配 WSL2 或 PowerShell 会话外壳的 Windows 宿主同样没有沙盒后端；而把工作区检索交给外部 MCP 服务器或插件，则需要逐个 Agent 手工配置并额外拉起子进程。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **只读检索工具**：标为 `permission: "r"` 的内置工作区工具组合，即 `list_files`、`search_files` 与 `read_file`，在不启动 Shell 的前提下覆盖路径发现、内容搜索与分段读取。

- **检索根**：单次 `list_files` 或 `search_files` 检查的目标目录或文件，默认为会话工作区目录，并遵守会话 [沙盒策略](./PRFC-0009-sandbox.zh.md#reference-level-explanation)。

- **符号链接处理**：进程内本地文件系统后端与受限文件系统工作进程遵循同一套链接解析规则。

  遍历会无错跳过失效或成环链接、越界目标与祖先回指，同时遵守 [PRFC-0009](./PRFC-0009-sandbox.zh.md#reference-level-explanation) 只读掩码。

- **只读审批模式**：会话设置 `approvalMode: "read-only"`，自动放行 `permission: "r"` 调用，并将 `permission: "rw"` 调用转交人工确认或无人值守拒绝。

- **会话工具前缀**：模型上下文打开时组装的有序工具定义列表，在多轮对话与审批模式切换期间保持字节级不变，确保上游提示词缓存持续命中。

### 在 `read-only` 模式下浏览代码库

假设用户在未启用系统沙盒的会话中选择 `Approve read-only`，要求 Agent 梳理顶层包并检查 `TODO` 注释。

1. Agent 在工作区根目录调用 `list_files` 并传入 `depth: 2`。因 `list_files` 具有 `permission: "r"`，系统自动放行并返回排序后的路径。

2. Agent 调用 `search_files`，传入 `pattern: "TODO"` 与 `glob: "packages/**/*.ts"`，在不启动 Shell 或弹窗确认的情况下拿到确定性的 `path:line: text` 命中行。

3. Agent 接着对命中文件调用带 `offset` 与 `limit` 的 `read_file`，读取上下文并撰写审查结论。

4. 当用户将同一会话切为 `allow-all` 以执行 `edit_file` 时，会话工具前缀不变，下一轮模型请求继续复用前序轮次的缓存前缀。

### 新建与存量 Agent 的生效方式

新建 Agent 初始化生成的 `system_config.yaml` 默认包含 `list_files` 与 `search_files`。

存量 Agent 升级后，磁盘上的 `system_config.yaml` 保持原样；启动过程绝不会在后台静默改写用户持有的 Agent 配置。

当存量 Agent 的所有者在未手改过 `tools` 标签页的前提下执行**更新内核**，或执行**恢复默认配置**时，即会引入这两个新工具。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 内置工具面与 Schema 精简原则

内置工具目录中的每个词都位于每次模型请求前缀的前部。本 RFC 只新增两个职责聚焦的工具而非三个，且两者均不开启 `call_description`。

与 `read_file`、`edit_file`、`write_file` 一样，两者直接暴露清晰的 `path`、`glob` 与 `pattern` 目标字段，前端可直接展示而无需模型额外生成一句 `description`。

两个工具均不设置 `forModel`，使视觉模型与纯文本模型组装完全相同的 Schema；两者均设 `permission: "r"`、`timeoutMs: 30000` 与 `maxOutputLength: 16000`。

### `list_files` 参数与行为

`list_files` 在检索根下列举目录条目，或按通配符匹配文件路径。

- `path`，可选 `string`：目标目录路径，可相对 `workspaceDir` 或使用绝对路径，省略时默认为 `workspaceDir`。

- `glob`，可选 `string`：相对 `path` 匹配的斜杠归一化通配模式，如 `**/*.test.ts` 或 `src/**`。

- `depth`，可选 `number`：限制 `path` 以下递归深度的正整数；无 `glob` 时默认为 `1`，带 `glob` 时默认遍历整棵子树。

- `limit`，可选 `number`：返回的最大条目数，默认为 `200`，限制在 `1` 到 `1000` 之间。

`list_files` 的执行规则如下：

- `path` 目标不存在时以 `fatal` 状态结束并给出最近邻目录路径提示，与 `read_file` 保持一致；传入普通文件路径时提示模型改调 `read_file`。

- 条目每行输出一项，相对 `path` 以正斜杠表示，目录末尾带 `/`。

- 结果按字节字典序确定性排序，使重复调用产出完全一致的文本。

- 遍历默认跳过 `.git/` 并遵守遍历根内的 `.gitignore` 规则；在 `path` 中直接指定被忽略目录时仍检查该目录，使构建产物保持可达。

- 遍历同时追踪已访问目录数与 `limit`；触达任一上限即干净停止，并在末尾附注已返回数量及缩小 `path` 或 `glob` 的建议。

### `search_files` 参数与行为

`search_files` 在目录或单个文本文件内执行正则表达式或纯文本匹配检索。

- `pattern`，必填 `string`：非空 JavaScript `RegExp` 表达式；`literal` 为 `true` 时按字面量字串匹配。

- `path`，可选 `string`：待搜索的目录或单文件路径，相对 `workspaceDir` 或使用绝对路径，省略时默认为 `workspaceDir`。

- `glob`，可选 `string`：目录搜索时按相对 `path` 的路径筛选候选文件的通配模式。

- `literal`，可选 `boolean`：为 `true` 时将 `pattern` 按纯文本字面量匹配而非正则表达式，默认为 `false`。

- `limit`，可选 `number`：返回的最大匹配行数，默认为 `100`，限制在 `1` 到 `500` 之间。

`search_files` 的执行规则如下：

- 正则语法非法或参数类型错误时立即返回纠错提示，不触碰文件系统。

- 候选文件按字节字典序遍历，除非 `path` 直接指定单个文件，否则跳过 `.git/` 与 `.gitignore` 匹配项。

- 每个候选文件按固定字节分块增量扫描，并在分块之间检查调用的 `AbortSignal`，使用户中断能立即停止执行。

- 若文件首块包含 `NUL` 字节，目录遍历将其视作二进制文件跳过；单文件调用则拒绝并返回说明。

- 单文件扫描上限为 8 MiB（与 `read_file` 的扫描上限一致），同时对单次调用跨文件累计扫描字节数设上限，防止超大仓库卡住单轮执行。

- 目录搜索命中行渲染为 `relative/path:line: content`，单文件搜索渲染为 `line: content`，自动剥离 CRLF 行尾的 `\r`。

- 单行渲染超过 500 字符时截断并追加 `... [line truncated]` 标记，避免压缩产物的超长单行耗尽 `maxOutputLength`。

- 输出在外层工具输出截断之前预留尾部余量自裁剪，保留末尾命中计数提示；零命中返回 `[no matches]`，状态为 `completed`。

### 遍历、符号链接与敏感文件保护

两个工具均严格通过 [PRFC-0009](./PRFC-0009-sandbox.zh.md#reference-level-explanation) 建立的会话文件系统边界执行。

宿主进程本身不受沙盒约束。在未启用沙盒的会话中，有界遍历/通配与内容搜索直接在进程内本地文件系统后端上执行。

只要会话按 [PRFC-0009](./PRFC-0009-sandbox.zh.md#reference-level-explanation) 启用了系统沙盒（涵盖 Linux bubblewrap、macOS Seatbelt、Windows WSL2 与受限外壳后端），文件系统访问即路由至受限文件系统工作子进程。为避免在宿主侧遍历目录并跨进程发起 `O(文件数)` 次逐目录或逐分块 RPC 往返（这在大型单仓与 WSL2 上会造成明显卡顿），有界目录遍历/通配与内容搜索直接在受限工作进程内部执行。

进程内本地后端与受限工作进程强制执行完全一致的遍历、`.gitignore`、二进制跳过、`AbortSignal` 取消、错误诊断、符号链接与敏感凭据保护规则：

- 遍历开始前，后端先通过 `realpath` 解析检索根的规范路径；普通目录项无需额外系统调用，目录读取中报告为符号链接的条目则通过 `realpath` 与 `stat` 解析。

- 触发 `ENOENT` 或 `ELOOP` 的失效或成环链接、越出规范检索根的目标以及回指祖先目录的链接均被无错跳过；在受限工作进程内，系统沙盒只读掩码继续拦截被掩码路径。

- 两个后端按路径字面名与 `realpath` 对 `.vault.toml` 与 `.project_config.toml` 执行与 `read_file` 相同的敏感存储保护：直接读取予以拒绝，目录遍历静默跳过，杜绝凭据泄漏。

### 提示词缓存前缀稳定性

上游提供商仅在请求从首字节起逐字节重复前序前缀时才命中缓存（前缀依次为模型 ID、工具列表、快速模式参数、系统提示词、影响提示词的参数与消息历史）。

`list_files` 与 `search_files` 从三方面保持会话内缓存连续：

- 工具组装只读取 Agent 配置的工具列表而不读取 `approvalMode`，因此中途切换 `read-only`、`allow-all`、`always-ask` 与 `deny-all` 绝不改动工具定义。

- 两者均不使用按模型能力过滤（`forModel`）或条件裁剪参数，在视觉模型与纯文本模型间保持恒定 Schema。

- 确定性路径排序保证相同工作区查询在不同轮次产出一致输出。

在新内核代次的 Agent 上新增两个内置定义约增加 300 至 450 个静态前缀 Token，具体增量由实现阶段的提示词缓存测试套件校验。

### Agent State 升级策略、HMR 兼容与 AMSP 协议

`system_config.yaml` 中的 `tools.builtin` 仍是决定 Agent 暴露哪些内置工具 Schema 的唯一事实来源。

- 内置工具注册表注册 `list_files` 与 `search_files`，仅当 Agent 的 `tools.builtin` 列表包含对应条目时会话才暴露它们。

- 新建 Agent 默认配置包含这两项，同时推进 `kernel_version` 并记录被取代的默认 `tools` 标签页哈希（若默认系统提示词指引同步调整，则一并记录 `prompt` 哈希）。

- 执行**更新内核**时，若 Agent 的 `tools` 标签页仍匹配历史默认哈希，则更新 `tools.builtin` 并保留 `tools.mcpServers` 与其他已定制标签页；手改过 `tools` 标签页的 Agent 保持不动。

- [PRFC-0015](./PRFC-0015-agent-state.zh.md#reference-level-explanation) 下的热更新无需改动 `AgentState`：执行中的任务在既有会话上完成，新打开的上下文从更新后的注册表组装工具。

- [PRFC-0018](./PRFC-0018-amsp.zh.md#reference-level-explanation) 下的 AMSP 与 Trace 记录保持不变，继续复用 `tool_call`、`partial_tool_call_output`、`tool_call_output` 与 `approval_decision`。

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

- **静态工具前缀增长**：更新后的 Agent 每次新开上下文约增加 300 至 450 个前缀 Token；即便后续轮次命中提示词缓存，每个上下文的首轮请求仍需支付缓存写入或未缓存输入成本。

- **`allow-all` 模式下的工具选择重叠**：当 `exec_command` 自动放行时，模型既可调用 `search_files` 也可运行 Shell `rg`；系统提示词需引导常规查找使用专用工具，将 `exec_command` 留给构建与管道。

- **核心层维护遍历逻辑**：运行时需跨所有宿主平台维护 `.gitignore` 过滤、符号链接防环、二进制检测与分块正则扫描。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **合并为两个工具而非三个**：[Issue #1961](https://github.com/Prism-Shadow/penguin-harness/issues/1961) 曾讨论新增 `list_dir`、`glob` 与 `grep` 三个工具。列举目录与通配查找都返回根路径下的路径列表。

  将两者合入带可选 `glob` 与 `depth` 的 `list_files`，可省掉一整个工具 Schema 及重复的 `path` 与 `limit` 字段；文本搜索因正则输入与行级命中结构不同，独立为 `search_files`。

- **专用工具优于 Shell 白名单**：在 `bash` 与 `pwsh` 下把 `ls`、`find` 或 `rg` 等 `exec_command` 调用静态归类为只读并不安全。

  命令替换、重定向、`find -exec`、`rg --pre` 与工作区同名可执行文件都会突破静态命令解析。

- **原子内置工具与系统沙盒、外部插件及 CodeMode 互补**：系统沙盒（[PRFC-0009](./PRFC-0009-sandbox.zh.md#motivation)）在新装环境默认关闭且在部分宿主无法挂载；外部 MCP 服务器需按 Agent 逐一配置、增加子进程延迟且 Schema 冗长。

  编程式工具编排（[PRFC-0044](./PRFC-0044-codemode.zh.md)，[Prism-Shadow/penguin-harness#1987](https://github.com/Prism-Shadow/penguin-harness/pull/1987)）通过 JavaScript 组合多步调用，而 `list_files` 与 `search_files` 以极精简的 Schema（两个工具、无 `call_description`）提供原子级 `permission: "r"` 检索原语，无需承担 JavaScript 编排开销即可服务单步代码浏览、无沙盒 `read-only` 会话与零 Shell 调研型子 Agent，同时也作为 CodeMode 脚本可直接调用的只读检索原语。

- **`kernel_version` 智能合并优于静默改写配置**：启动时改写存量 `system_config.yaml` 会覆盖用户显式持有的 `tools.builtin` 列表。

  推进 `kernel_version` 可在用户请求升级时更新未手改的 `tools` 标签页，同时尊重精简过工具表的 Agent。

- **维持现状**：无系统沙盒时，`Approve read-only` 仍无法顺畅使用；交互用户在每次搜索时遇到确认弹窗，无人值守 `read-only` 会话则完全无法探索代码仓库。

## Prior art
[prior-art]: #prior-art

- **[pi-mono](https://github.com/badlogic/pi-mono)**：`@mariozechner/pi-coding-agent` 默认保持 `read`、`bash`、`edit` 与 `write` 四个编码工具，并另行内置只读的 `grep`、`find` 与 `ls` 工具供只读模式与无 `bash` 子 Agent 使用。

  PenguinHarness 补齐同一缺口，并将 `ls` 与 `find` 合为 `list_files` 以节省 Schema Token。

- **[Gemini CLI](https://github.com/google-gemini/gemini-cli) 与 [OpenCode](https://github.com/sst/opencode)**：两者都将只读目录、通配与内容搜索工具从 Shell 执行中拆出，消除重复的 Shell 审批弹窗并避免 Windows 与 macOS 间的 `find` 或 `grep` 参数差异。

- **[Codex CLI](https://github.com/openai/codex)**：主要依赖 `Seatbelt` 与 `Landlock` 系统级只读沙盒在 Shell 内直接运行 `rg` 与 `ls`。PenguinHarness 已通过 [PRFC-0009](./PRFC-0009-sandbox.zh.md#reference-level-explanation) 的 `Read Only` 预设支持该路径。

  内置只读工具则覆盖无法挂载系统沙盒后端的宿主环境。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **忽略文件的精确范围**：首版需敲定仅读取 `.gitignore` 与 `.git/info/exclude`，还是同时支持 `.ignore` 文件，并确认因 `path` 可直接指定被忽略目录而省略 `include_ignored`。

- **受限工作进程的流式输出与字节上限**：由于有界遍历与搜索直接在受限工作进程内部执行而非逐文件跨进程 RPC，实现阶段需决定工作进程调用是一次性返回完整批次还是同时流式推送 `partial_tool_call_output` 分片，并在 WSL2 `/mnt/*` 等慢速挂载点上调优总扫描字节上限。

- **压缩阶段工具门控**：上下文压缩在生成摘要期间目前只放行 `read_file`；实现阶段需决定首版压缩门控是继续仅限 `read_file`，还是同步放行 `list_files` 与 `search_files`。

- **系统提示词措辞**：实现 PR 将敲定引导常规路径与文本查找优先使用 `list_files` 与 `search_files` 的简短系统提示词指引，并实测静态前缀 Token 增量。

## Future possibilities
[future-possibilities]: #future-possibilities

- **零 Shell 调研型 Agent**：Agent 配置可将 `tools.builtin` 设为仅保留 `read_file`、`list_files` 与 `search_files`，让父 Agent 把代码调研委托给在任何审批模式下都无法运行命令或修改文件的子 Agent。

- **轻量级符号大纲模式**：若后续 Trace 审查显示模型在 `search_files` 后仍频繁通读整份大文件，可权衡可选符号或标题大纲模式的收益与其前缀 Token 成本。

---

## Changes

### v1.0.0

- 初始版本（草案，原生于此仓库）。
