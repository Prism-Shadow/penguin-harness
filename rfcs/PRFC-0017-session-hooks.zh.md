# PRFC-0017 Session Hooks

[English](PRFC-0017-session-hooks.md)

- Feature Name: `session-hooks`
- Start Date: 2026-12-18
- Category: Harness / Agent

## Summary
[summary]: #summary

核心在单一工具/审批路径与单一 AMSP Trace 流上拥有类型化的 Session 生命周期 hook 点，通过 `SessionHooks` 与 `AgentAssembly` 组合 SDK 回调、Agent 已安装 hook 包与显式 `.codex` 来源。契约覆盖 12 个 Codex 兼容事件与 6 个 Penguin 扩展点（`PreModelRequest`、`PostModelRequest`、`ContextPrepare`、`PostToolBatch`、`ToolResultTransform`、`AgentSettled`）；`PluginLibraryModule.hooks` 向既有 hook 包补充嵌套的 `hooks` 映射，Goal 与 Plan 保留旧版宿主触发行为。工作区 `.codex` 与新版契约的可执行 hook 须经对已审查文件的显式授权，原始 Trace 与已记录投影保持不可变分离。

## Motivation
[motivation]: #motivation

现有三个 hook 点（`user_prompt`、`pre_tool_use`、`stop`）仅覆盖 `agent_state/hooks/` 与进程内回调，无法加载 `.codex` 配置、介入模型请求或压缩、在工具批次后反馈，也无法在模型读取前精简冗长输出。

例如，Agent 反复遇到刷屏的失败测试日志时，可在 `agent_state/hooks/` 写一个简短的 `ToolResultTransform` 脚本，滤除进度行、保留失败断言。经用户审查授权后，下一次模型上下文将精简输出传给模型，原始日志仍完整保留在 Trace 中。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

核心在明确的 Session 边界运行 hook，全部工具与审批校验共用同一路径和同一 AMSP Trace 流——不引入独立插件加载器、hook 运行时包或第二套事件总线。`AgentAssembly` 与 `SessionHooks` 按模型上下文组合三类来源：SDK 回调、已安装的 `agent_state/hooks/<name>/hooks.json` 包与显式 `.codex` 来源。

`PluginLibraryModule.hooks` 在既有 hook 包中补充可选的嵌套 `hooks` 映射，与旧版 `stop`、`pre_tool_use`、`user_prompt` 并存；Goal 与 Plan 保留旧版 `trigger: "host"` 的 `user_prompt` 行为。遥测、界面与审计尽量直接订阅 AMSP 流，不新增纯观测 hook、逐 token hook 或历史改写。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 组合、授权与执行

`Agent` 在模型上下文开启或轮换时组装 `SessionHooks`，组合 SDK 回调（`AgentAssembly` 与 `SessionHooks`）、已安装的 `agent_state/hooks/<name>/hooks.json` 包与显式 `.codex` 来源。对配置或包的编辑在下一次上下文生效。

`system_config.yaml` 中的 `hooks.enabled` 与 Project 策略控制发现范围。仓库根目录至 `cwd` 的 `.codex/hooks.json` 与 `.codex/config.toml` 仅在启用时加载；用户级 Codex hook 仅从显式传入的 `codexHome` 加载（绝不读取环境变量 `CODEX_HOME`、`~/.codex` 或服务端主目录）。`PluginLibraryModule.hooks` 将可选的嵌套 `hooks` 映射写入同一份 `hooks.json`，与旧版 `stop`、`pre_tool_use`、`user_prompt` 列表并存（旧版仅作用于根 Session）。Goal 与 Plan 保留旧版 `trigger: "host"` 调用。

工作区 `.codex` 脚本绝不隐式执行。来自 `.codex` 来源或嵌套 `hooks` 契约的可执行 hook 须经按身份、宿主机、检出目录与内容摘要限定的显式授权，执行前复核，并在编辑或权限变更时失效（含 Agent 编写的 hook）。审查与摘要仅覆盖 hook 配置（`hooks.json`、`config.toml`）、直接引用的脚本与包内文件，不覆盖传递性 shell 依赖、`PATH` 二进制或运行时加载的文件，后者仍由沙箱约束与 Project 策略限制。旧版 `stop`、`pre_tool_use`、`user_prompt` 沿用既有的 `hooks.enabled` 与沙箱路径，不经由这套新授权门控；SDK 回调属于宿主代码。

处理器为 `command` 子进程或经由同一工具/策略路径的 Session `Environment` `mcp_tool` 调用。匹配同一事件的命令型 hook 并发执行并确定性合并（`deny`/阻断覆盖 `allow` 并取消改写）；`async` hook 在主路径外运行且不参与决策。默认行为：净化环境变量、单命令 `60s` 超时（可覆写）、中止即停、失败即拒的沙箱、命令输出上限（stdout `256 KiB`、stderr `64 KiB`）、合并 `additionalContext` 上限 `65536` 字符、变换后输出上限 `262144` 字符、限制 hook 递归深度，以及 Codex `Stop` 连续续跑上限 `5` 次（携带 `stop_hook_active: true`；旧版 `stop` 保持既有行为）。Project `[command_policy]`、沙箱约束与用户取消始终优先。

### Codex 兼容性与工具边界

支持的 Codex 事件（12 个）：`SessionStart`、`SessionEnd`、`UserPromptSubmit`、`PreToolUse`、`PermissionRequest`（仅实际询问用户时触发）、`PostToolUse`、`Stop`、`Interrupt`（仅清理，绝不重启已取消任务）、`SubagentStart`、`SubagentStop`、`PreCompact`（`continue: false` 阻止压缩）与 `PostCompact`（仅压缩成功时触发）。

命令型 hook 支持 Codex JSON 输入输出、matcher（原生工具名、规范 MCP 名、`apply_patch`）与退出码 `0`/`2` 规则（含 `UserPromptSubmit` 纯文本）。本设计面向实用兼容，不承诺与上游 Codex 逐项完全一致；错误或不支持的事件与字段输出非致命诊断，绝不伪造载荷。

长时 shell 调用保留唯一逻辑 `Bash` `tool_use_id`：`PreToolUse` 仅在 `exec_command` 启动时触发一次，轮询与 `input_command` 不再触发，`PostToolUse` 仅在最终退出时（含非零退出）触发一次，忽略中途返回（yield）。`PreToolUse` 参数改写须在单一审批路径上重新通过 schema 校验与完整的 `[command_policy]` 及审批授权。

### Penguin 扩展与回放

- `PreModelRequest` / `PostModelRequest`：在模型尝试前后触发，用于事后 AMSP 观测无法满足的请求边界需求。
- `ContextPrepare`：在上下文开启或轮换时追加有界上下文，保持系统前缀可缓存。
- `PostToolBatch`：在工具批次完成后按调用顺序触发一次。
- `ToolResultTransform`：为模型整理已完成的工具输出，保持 Trace 中原始 `tool_call_output` 与状态不可变。
- `AgentSettled`：在 `Stop`、插话与后台通知排空、循环回到空闲时触发，与 `Stop` 和 `SessionEnd` 区分。

已记录投影按常规脱敏、保留策略与体积上限存放在 Trace 中，与原始输出及供应商 fidelity 载荷并存，并标注来源与版本或摘要。恢复时回放依据已提交的 AMSP 记录复用已记录投影，不重跑历史 hook。

## Invariants
[invariants]: #invariants

### 原始结果不可变且与投影记录分离

> 无论 hook 如何变换输出或准备上下文，Trace 始终原样保留原始工具结果及其不可变状态，并与有界的已记录投影、来源信息及供应商 fidelity 载荷分别存放。

改写原始输出或丢弃投影记录会破坏回放、供应商 fidelity 记录与问题排查。

### 可执行 hook 须经限定范围的显式授权

> 无论 Session 从 `.codex` 来源还是新版嵌套 hook 契约加载可执行 hook，它们都只能在按身份、宿主机、检出目录与审查内容（hook 配置、直接引用脚本及包内文件）限定的显式授权下运行，并在执行前复核、在编辑或权限变更时失效。

审查摘要仅覆盖配置、直接引用的脚本与包内文件，不覆盖传递性 shell 依赖，后者仍由沙箱约束与 Project 策略限制。旧版 `stop`、`pre_tool_use` 与 `user_prompt` 脚本包沿用 `hooks.enabled` 路径，不经由这套授权门控。若不对 `.codex` 与新版 hook 要求显式授权，打开仓库或 Agent 编辑就可能运行未经审查的代码。

### 策略、沙箱约束与用户取消始终优先

> 无论 hook 返回何种结果，Project `[command_policy]`、已配置沙箱约束与用户取消始终优先。

违背该优先级会让 hook 绕过审批、逃逸沙箱或阻挠中止。

### 参数改写须重新校验并重新授权

> 每当 `PreToolUse` 改写参数时，改写后的调用在执行前仍须在 Session 单一审批路径上重新通过 schema 校验与完整授权。

跳过任一环节都会让禁用命令或非法参数绕过审批。

### 恢复复用已记录投影且不重跑历史 hook

> 每当 Session 从 Trace 恢复时，回放依据已提交的 AMSP 记录直接复用已记录投影，不重新调用历史 hook。

重跑历史 hook 会重复产生副作用，并偏离原始模型输入。

## Drawbacks
[drawbacks]: #drawbacks

十二个 Codex 事件加六个 Penguin 扩展点会扩宽 Session 循环并引入同步子进程延迟。显式授权增加审查成本且传递性 shell 依赖仍依赖沙箱与策略，旧版脚本包保持独立信任路径，记录投影也会增加 Trace 存储。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

在 `SessionHooks` 与 `AgentAssembly` 中组合 SDK 回调、既有 hook 包（经 `PluginLibraryModule.hooks` 的嵌套 `hooks` 映射扩展）与显式 `.codex` 来源，可避免另建插件加载器、独立 hook 运行时包或第二套事件总线。私有格式会重复配置与合并规则；读取环境变量 `CODEX_HOME` 或隐式执行仓库脚本会打开代码执行漏洞；改写历史或引入第二套总线会破坏缓存与回放。

## Prior art
[prior-art]: #prior-art

Codex Hooks 与 Claude Code hooks 确立了 JSON 命令 hook、matcher、退出码与异步处理模式。Git hooks 与编辑器任务运行器证明仓库脚本需要显式授权。既有的 `SessionHooks` 与 hook 包验证了在 Project 策略优先下的核心隔离执行。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- 面向自定义 schema 工具的 `mcp_tool` 参数映射。
- `ToolResultTransform` 是否支持变换图片等非文本输出。
- 非目标：与上游 Codex 逐项完全一致、自动 hook 合成或评测框架、远程 webhook、跨 Session 编排。

## Future possibilities
[future-possibilities]: #future-possibilities

Trace 视图可并排展示原始输出与已记录投影，轻量辅助流程可让 Agent 起草并对比 `ToolResultTransform` 或 `ContextPrepare` hook 供审查。

---

## Changes

### v1.0.0

- 初始版本，定义由核心组合的 Session Hooks（`SessionHooks` / `AgentAssembly`、嵌套 `PluginLibraryModule.hooks`）、12 个 Codex 兼容事件、6 个 Penguin 扩展点、显式 `codexHome` 与限定范围授权、投影记录及核心不变量。
