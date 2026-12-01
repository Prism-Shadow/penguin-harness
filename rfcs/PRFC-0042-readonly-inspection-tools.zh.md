# PRFC-0042 内置只读工作区检索工具

[English](PRFC-0042-readonly-inspection-tools.md)

- Feature Name: `readonly-inspection-tools`
- Start Date: 2026-11-30

## Summary
[summary]: #summary

本 RFC 向默认内置工具目录新增两个标为 `permission: "r"` 的精简工具：`list_files` 与 `search_files`。

目前内置工作区工具中只有 `read_file` 标为只读。在 `read-only` 审批模式下，列举目录或搜索代码迫使 Agent 调用权限为 `permission: "rw"` 的 `exec_command`。

`list_files` 提供有界的目录列举与路径通配，`search_files` 提供有界的字面量与正则文本搜索。

两个工具均严格经由会话文件系统边界与生效的 [沙盒策略](./PRFC-0009-sandbox.zh.md#guide-level-explanation) 执行，对 `.vault.toml` 与 `.project_config.toml` 实施敏感存储保护，且绝不启动 Shell。

同一模型上下文内切换审批模式时工具定义保持不变，显式声明了 `tools.builtin` 的存量 Agent 通过 `kernel_version` 智能合并流程按需接入这两个工具。

## Motivation
[motivation]: #motivation

### 仅靠 `read_file` 缺乏有界的目录与内容发现能力

系统默认提供七个内置工具：`read_file`、`edit_file`、`write_file`、`exec_command`、`input_command`、`run_subagent` 与 `input_subagent`。

其中只有 `read_file` 标为 `permission: "r"`，其余六个内置工具均为 `permission: "rw"`。

`read_file` 要求事先给定目标文件路径（仅在路径不存在时给出最近邻目录提示）。缺少内置的只读目录列举、路径通配与文本搜索时，默认 Agent 没有专用的代码发现原语。

### `read-only` 审批模式下默认发现操作会阻塞或失败

用户开启 `Approve read-only`（`approvalMode: "read-only"`），让 Agent 先审阅代码再执行修改，未启用系统沙盒后端的机器也常使用该模式。

由于默认内置工具目录中没有只读发现工具，未接入外部搜索插件的 Agent 只能退而经 `exec_command` 执行 `ls`、`find` 或 `rg`。

但 `exec_command` 的权限为 `permission: "rw"`，每次 Shell 搜索都会暂停交互会话等待人工确认。

组织的工位与工单等无人值守 `read-only` 会话没有人工审批者，会立即拒绝 `exec_command`，无法仅凭内置工具列举目录或搜索文件。

### 系统沙盒与外部插件无法覆盖默认场景

启用 [PRFC-0009](./PRFC-0009-sandbox.zh.md#guide-level-explanation) 系统沙盒后端时，`Read Only` 预设将只读隔离与 `allow-all` 审批搭配，使受限 Shell 搜索无需人工确认。

但新装环境默认关闭沙盒开关，受限容器或部分 Windows 宿主也可能缺少可强制执行系统级只读 Shell 隔离的沙盒后端；而把工作区检索交给外部 MCP 服务器或插件，则需逐个 Agent 额外配置并引入冗长的 Schema。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **只读检索工具**：标为 `permission: "r"` 的内置工作区工具组合，即 `list_files`、`search_files` 与 `read_file`，在不启动 Shell 的前提下覆盖路径发现、内容搜索与分段读取。

- **检索根**：单次 `list_files` 或 `search_files` 检查的目标目录或文件，省略时默认为 `workspaceDir`。检索根本身是否可读由会话生效的 [沙盒策略](./PRFC-0009-sandbox.zh.md#guide-level-explanation)（及敏感存储保护）决定，而目录遍历绝不跟随符号链接越出该次调用的规范检索根。

- **符号链接处理**：本地文件系统后端（仅在会话生效策略完全不设沙盒限制时使用）与受限文件系统工作进程在各自执行命名空间内遵循同一套链接解析规则。

  遍历会无错跳过失效或成环链接、越出规范检索根的目标与已访问过的规范目录，同时遵守 [PRFC-0009](./PRFC-0009-sandbox.zh.md#guide-level-explanation) 的屏蔽路径规则。

- **只读审批模式**：会话设置 `approvalMode: "read-only"`；在默认工具权限下自动放行 `permission: "r"` 调用，并将 `permission: "rw"` 调用（及未知权限）转交人工确认或无人值守拒绝。

- **会话工具前缀**：模型上下文打开时组装的有序工具定义列表；在同一上下文内切换 `approvalMode` 时保持字节级不变，保留上游提示词缓存的复用条件。

### 在 `read-only` 模式下浏览代码库

假设用户在未启用系统沙盒的默认 Agent 会话中选择 `Approve read-only`，要求梳理顶层包并检查 `TODO` 注释。

1. Agent 在工作区根目录调用 `list_files` 并传入 `depth: 2`。因 `list_files` 具有 `permission: "r"`，系统自动放行并返回排序后的路径。

2. Agent 调用 `search_files`，传入 `pattern: "TODO"` 与 `glob: "packages/**/*.ts"`，在不启动 Shell 或弹窗确认的情况下拿到确定性的 `path:line: text` 命中行。

3. Agent 接着对命中文件调用带 `offset` 与 `limit` 的 `read_file`，读取上下文并撰写审查结论。

4. 当用户将同一会话切为 `allow-all` 以执行 `edit_file` 时，当前开启上下文的会话工具前缀不变，切换前后保持提示词缓存复用条件。

### 新建与存量 Agent 的生效方式

新建 Agent 初始化生成的 `system_config.yaml` 在 `tools.builtin` 中默认包含 `list_files` 与 `search_files`；完全省略 `tools.builtin` 的精简配置照常继承默认内置工具表。

显式保存了 `tools.builtin` 的存量 Agent 升级后，磁盘上的 `system_config.yaml` 保持原样；启动过程绝不会在后台静默改写用户持有的 Agent 配置。

这类存量 Agent 在所有者对未手改过的 `tools.builtin` 列表执行**更新内核**（保留 `tools.mcpServers` 与其他标签页）、手动添加工具项或执行**恢复默认配置**（将整份 Agent 配置重置为默认值）时接入新工具。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 内置工具面与 Schema 精简原则

内置工具目录中的每个词都位于每次模型请求前缀的前部。本 RFC 只新增两个职责聚焦的工具而非三个，且两者的参数 Schema 均不声明由模型填写的 `description` 字段。

与 `read_file`、`edit_file`、`write_file` 一样，两者直接暴露明确的 `path`、`glob` 与 `pattern` 目标字段，前端工具卡片与审批预览可直接展示有效目标（包括 `path` 省略时的默认工作区）。

两个工具均不设置 `forModel`，使视觉模型与纯文本模型组装完全相同的 Schema；两者默认均设 `permission: "r"`。

### `list_files` 参数与行为

`list_files` 在检索根下列举目录条目，或按通配符匹配文件路径。

- `path`，可选 `string`：目标目录路径，可相对 `workspaceDir` 或使用绝对路径，省略时默认为 `workspaceDir`。

- `glob`，可选 `string`：相对 `path` 匹配的斜杠归一化通配模式，如 `**/*.test.ts` 或 `src/**`。

- `depth`，可选 `number`：限制 `path` 以下递归深度的正整数；无 `glob` 时默认为 `1`，带 `glob` 时默认遍历整棵子树。

- `limit`，可选 `number`：返回的最大条目数正整数，限制在有界范围内。

`list_files` 的执行规则如下：

- 非对象 JSON 参数或非法参数类型在触碰文件系统前直接返回校验失败。`path` 目标不存在时以 `fatal` 状态结束并给出受限于会话可读边界且过滤敏感存储名的最近邻目录路径提示；传入普通文件路径时提示模型改调 `read_file`。

- 条目每行输出一项，相对 `path` 以正斜杠表示，目录末尾带 `/`。

- 结果在当前观测快照上确定性排序，使相同的目录状态产出一致的输出顺序。

- 遍历默认跳过 `.git` 目录/工作树指针并遵守遍历根内的 `.gitignore` 规则；在 `path` 中直接指定被忽略目录时仍检查该目录，使构建产物保持可达。

- 遍历在 `limit` 之外同时限制累计检查条目数、已访问规范目录数与输出长度；触达任一上限即干净停止，并在末尾附注不完整覆盖原因及缩小 `path` 或 `glob` 的建议。

### `search_files` 参数与行为

`search_files` 在目录或单个普通文本文件内执行正则表达式或纯文本匹配检索。

- `pattern`，必填 `string`：非空正则表达式；`literal` 为 `true` 时按字面量字串匹配。

- `path`，可选 `string`：待搜索的目录或单个普通文件路径，相对 `workspaceDir` 或使用绝对路径，省略时默认为 `workspaceDir`。

- `glob`，可选 `string`：目录搜索时按相对 `path` 的路径筛选候选文件的通配模式。

- `literal`，可选 `boolean`：为 `true` 时将 `pattern` 按纯文本字面量匹配而非正则表达式，默认为 `false`。

- `limit`，可选 `number`：返回的最大匹配行数正整数，限制在有界范围内。

`search_files` 的执行规则如下：

- 非对象 JSON 参数、非法参数类型或不安全/非法正则表达式在触碰文件系统前立即返回纠错提示；正则匹配对每行/分块执行有界时间求值，防止病态表达式阻塞宿主事件循环而越过取消或超时守卫。

- 候选文件按确定性顺序遍历，仅读取普通文件（跳过命名管道、套接字与设备节点），并在未通过 `path` 直接指定被忽略文件或目录时跳过 `.git` 与 `.gitignore` 匹配项。

- 每个候选普通文件按逻辑 UTF-8 行增量扫描（跨分块拼接后再匹配、匹配完成后再做展示截断，1 基行号与 `read_file` 对齐），同时检查单次调用级 `AbortSignal`，使中断搜索能立即停止而不会误杀共享工作进程上的其他并发操作。

- 若文件首段探测包含 `NUL` 字节，目录遍历将其视作二进制文件跳过；单文件调用则拒绝并返回说明。

- 单文件字节上限、累计检查条目上限与跨文件累计扫描字节上限共同防止超大仓库或海量空文件目录卡住单轮执行。

- 目录搜索命中行渲染为 `relative/path:line: content`，单文件搜索渲染为 `line: content`，自动剥离 CRLF 行尾的 `\r` 并截断超长展示行，避免压缩产物耗尽输出预算。

- 输出在有效 `maxOutputLength` 内自裁剪并保留末尾覆盖说明。仅当目标范围完整扫描完毕且未触发条目、单文件大小或总字节上限时，零命中才返回状态为 `completed` 的裸 `[no matches]`；只要任一上限提前终止了扫描（即便当前零命中），输出都显式标明不完整覆盖及所触达的上限。

### 遍历、符号链接与敏感文件保护

两个工具均严格通过 [PRFC-0009](./PRFC-0009-sandbox.zh.md#guide-level-explanation) 建立的会话文件系统边界执行。

仅当会话生效的沙盒策略完全不设隔离限制时，才使用进程内本地后端执行；只要会话需要沙盒约束（含屏蔽路径、文件系统写隔离或受限外壳/WSL2 后端），操作均在受限文件系统工作子进程内执行；若会话要求的隔离策略或路径转换无法由可用后端强制执行，调用将与 `read_file` 和 `exec_command` 一样失败关闭（fail closed）。

在受限工作进程内部直接执行有界遍历与搜索，既避免了跨进程 `O(文件数)` 次 RPC 往返，又确保所有路径解析、忽略规则读取与内容读取都留在受限命名空间之内。

本地后端与受限工作进程强制执行一致的遍历、`.gitignore`、仅限普通文件、二进制跳过、单次调用级 `AbortSignal` 取消、有界路径提示、符号链接与敏感存储保护规则：

- 遍历开始前，后端先在执行命名空间内解析规范检索根，并按规范身份（`realpath`）记录已访问目录；触发 `ENOENT` 或 `ELOOP` 的失效或成环链接、越出本次规范检索根的目标以及指向已访问目录的符号链接别名均被无错跳过，同时在受限工作进程内继续强制执行系统沙盒屏蔽路径规则。

- 在执行命名空间内，两个后端按路径字面名与 `realpath` 对 `.vault.toml` 与 `.project_config.toml` 执行大小写不敏感的敏感存储保护：直接读取予以拒绝，遍历与路径提示静默跳过。

### 提示词缓存前缀稳定性

上游提供商仅在请求从首字节起逐字节重复前序前缀时才命中缓存（前缀依次为模型 ID、工具列表、快速模式参数、系统提示词、影响提示词的参数与消息历史）。

`list_files` 与 `search_files` 从三方面保持同一上下文内的缓存复用条件：

- 在已开启的模型上下文内，工具组装不读取 `approvalMode`，因此中途切换 `read-only`、`allow-all`、`always-ask` 与 `deny-all` 绝不改动面向模型的工具定义（配置中重复的同名内置项确定性去重，确保 Schema 暴露、权限查询与执行分发对每个工具名使用同一定义）。

- 两者均不使用按模型能力过滤（`forModel`）或条件裁剪参数，在视觉模型与纯文本模型间保持一致的 Schema。

- 在未变动的工作区快照上，确定性排序保证相同查询产出可复现的输出顺序。

### Agent State 升级策略、压缩门控、HMR 与 AMSP 协议

`system_config.yaml` 中的 `tools.builtin` 仍是决定 Agent 暴露哪些内置工具 Schema 的事实来源（仅在省略 `tools.builtin` 时回退至默认内置列表）。

- 新建 Agent 默认配置包含 `list_files` 与 `search_files`；执行**更新内核**会推进未手改的 `tools.builtin` 列表，同时保留 `tools.mcpServers`、其他已定制标签页及手改过的 `tools.builtin` 列表；默认系统提示词按已启用工具条件引导或平顺降级。

- 跨 Agent 派生的子会话继承根会话的沙盒策略与审批模式，同时按实际执行的子 Agent 有效工具定义判定工具权限。

- 上下文压缩在首版保持既有的摘要工具门控（放行 `read_file` 以及限定于当前会话 scratchpad 目录内的绝对路径 `write_file` 与 `edit_file`），同时在压缩期间保持当前上下文已暴露的工具 Schema 不变以维系提示词缓存前缀。

- [PRFC-0015](./PRFC-0015-agent-state.zh.md#reference-level-explanation) 下的热更新保持 `AgentState` 兼容：执行中的任务在既有会话上完成，在更新后的 `AgentState` 实例上新组装的上下文在 `tools.builtin` 包含对应条目时挂载新工具。

- 现行 AMSP 与 Trace 记录信封（`tool_call`、仅实时流式的 `partial_tool_call_output`、`tool_call_output` 与 `approval_decision`）保持不变，不新增任何记录类型或字段。

## Invariants
[invariants]: #invariants

### 只读检索工具不改状态且遵守会话策略

> 无论检索何处，`list_files` 与 `search_files` 都不修改工作区或宿主文件、不发起网络请求、不启动外壳，且始终遵守会话生效的 [沙盒策略](./PRFC-0009-sandbox.zh.md#guide-level-explanation)、敏感存储保护与单次调用的 [检索根](./PRFC-0042-readonly-inspection-tools.zh.md#guide-level-explanation)。

工作区发现工具的只读自动放行建立在两条承诺之上：调用不改变被检状态或执行工作区代码，且每次文件系统读取都经过会话隔离层（所需隔离不可用时失败关闭），同时将目录遍历限制在规范检索根内并跳过 `.vault.toml` 与 `.project_config.toml`。

一旦破坏该性质，只读发现就会变成写盘或敏感存储暴露通道。

### 只读审批足以完成代码库浏览

> 对于以默认 `"r"` 权限启用默认 [只读检索工具](./PRFC-0042-readonly-inspection-tools.zh.md#guide-level-explanation) 的 Agent，常规会话在 [只读审批模式](./PRFC-0042-readonly-inspection-tools.zh.md#guide-level-explanation) 下无需调用任何读写工具即可列目录、配路径、搜文本与读文件。

列目录、配路径、搜内容与读源码，是摸清陌生代码库所需的四类基础操作。若代码发现仍依赖读写 Shell 工具，交互只读会话就会弹出审批确认，无人值守会话则直接被拒。

四项原语全部纳入默认只读层，本 RFC 的目标才得以成立。

### 切换审批模式不改变当前上下文工具前缀

> 在同一已开启的模型上下文内，切换会话审批模式绝不改变暴露给模型的 [会话工具前缀](./PRFC-0042-readonly-inspection-tools.zh.md#guide-level-explanation)。

用户常先在只读模式下审阅方案，确认后再将同一会话切到允许修改。审批模式只决定调用是自动放行、等待人工确认还是在无人值守时拒绝，而不改变当前开启上下文拥有哪些工具。

切换审批模式一旦改动工具列表，当前上下文剩余轮次的上游提示词缓存就会失效。

## Drawbacks
[drawbacks]: #drawbacks

- **静态工具前缀增长**：启用这两个内置条目的 Agent 会增加静态工具定义前缀，提高新开上下文首轮请求的前缀 Token 开销。

- **`allow-all` 模式下的工具选择重叠**：当 `exec_command` 自动放行时，模型既可调用 `search_files` 也可运行 Shell `rg`；系统提示词需引导常规查找使用专用工具，将 `exec_command` 留给构建与管道。

- **核心层维护遍历逻辑**：运行时需跨所有宿主平台维护 `.gitignore` 过滤、符号链接防环、二进制检测与有界时间正则扫描。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **合并为两个工具而非三个**：列举目录与通配查找都返回根路径下的路径列表。

  将两者合入带可选 `glob` 与 `depth` 的 `list_files`，可省掉一整个工具 Schema 及重复的 `path` 与 `limit` 字段；文本搜索因正则输入与行级命中结构不同，独立为 `search_files`。

- **专用工具优于 Shell 白名单**：在 `bash` 与 `pwsh` 下把 `ls`、`find` 或 `rg` 等 `exec_command` 调用静态归类为只读并不安全。

  命令替换、重定向、`find -exec`、`rg --pre` 与工作区同名可执行文件都会突破静态命令解析。

- **原子内置工具与系统沙盒、外部插件及 CodeMode 互补**：系统沙盒（[PRFC-0009](./PRFC-0009-sandbox.zh.md#motivation)）在新装环境默认关闭且在部分宿主无法挂载；外部 MCP 服务器需按 Agent 逐一配置且 Schema 冗长。

  编程式工具编排（[PRFC-0044](./PRFC-0044-codemode.zh.md)）通过 JavaScript 批量组合多步工作流，而 `list_files` 与 `search_files` 以精简 Schema（两个工具、无 `description` 参数）提供原子级 `permission: "r"` 检索原语，无需编排开销即可服务单步代码浏览、无沙盒 `read-only` 会话与零 Shell 调研型子 Agent；在启用 CodeMode 的会话中，编排脚本也可在同一会话沙盒策略、资源边界与归属规则下直接调用这两个只读原语。

- **`kernel_version` 智能合并优于静默改写配置**：启动时改写存量 `system_config.yaml` 会覆盖用户显式持有的 `tools.builtin` 列表。

  推进 `kernel_version` 可在用户请求升级时更新未手改的 `tools.builtin` 列表，同时尊重精简过工具表的 Agent。

- **维持现状**：无系统沙盒或外部插件时，`Approve read-only` 在代码发现环节仍受阻；交互用户在每次 Shell 搜索时遇到确认弹窗，无人值守 `read-only` 会话则无法靠内置工具探索代码仓库。

## Prior art
[prior-art]: #prior-art

- **`pi-mono`（`@mariozechner/pi-coding-agent`）**：默认保持 `read`、`bash`、`edit` 与 `write` 四个编码工具，并内置只读的 `grep`、`find` 与 `ls` 工具供只读模式与无 `bash` 子 Agent 使用。

  PenguinHarness 补齐同一缺口，并将 `ls` 与 `find` 合为 `list_files` 以节省 Schema Token。

- **Gemini CLI 与 OpenCode**：两者都将只读目录、通配与内容搜索工具从 Shell 执行中拆出，消除重复的 Shell 审批弹窗并避免 Windows 与 macOS 间的 `find` 或 `grep` 参数差异。

- **Codex CLI**：主要依赖 `Seatbelt` 与 `Landlock` 系统级只读沙盒在 Shell 内直接运行 `rg` 与 `ls`。PenguinHarness 已通过 [PRFC-0009](./PRFC-0009-sandbox.zh.md#guide-level-explanation) 的 `Read Only` 预设支持该路径。

  内置只读工具则覆盖未启用沙盒的 `read-only` 审批会话及无法挂载系统沙盒后端的宿主环境。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **忽略文件的精确范围**：实现评审将确认除 `.gitignore` 与 `.git/info/exclude` 外是否一并读取 `.ignore` 文件，同时保持通过 `path` 直接指定被忽略目录或文件而不额外引入 `include_ignored` 参数。

## Future possibilities
[future-possibilities]: #future-possibilities

- **零 Shell 调研型 Agent**：Agent 配置可将 `tools.builtin` 限定为 `read_file`、`list_files` 与 `search_files`，同时不挂载 `mcpServers` 或命令型 Hook，让父 Agent 把代码调研委托给不具备命令执行或文件写入工具的子 Agent。

- **轻量级符号大纲模式**：若后续 Trace 审查显示模型在 `search_files` 后仍频繁通读整份大文件，可权衡可选符号或标题大纲模式的收益与其前缀 Token 成本。

---

## Changes

### v1.0.0

- 初始版本（草案，原生于此仓库）。
