# PRFC-0017 Session Hooks

[English](PRFC-0017-session-hooks.md)

- Feature Name: `session-hooks`
- Start Date: 2026-12-18
- Category: Harness / Agent

## Summary
[summary]: #summary

本 RFC 采用 Codex Hooks 作为 PenguinHarness 唯一的公开 hook 契约，并补充上下文、批次与代理生命周期四个 Penguin 扩展点。既有 Agent State 脚本包与 SDK 回调在同一引擎上继续工作，可执行 hook 须经显式授权，原始 Trace 与已记录的投影保持分离。

## Motivation
[motivation]: #motivation

现有三个 hook 点（`user_prompt`、`pre_tool_use`、`stop`）仅覆盖 `agent_state/hooks/` 与 SDK 回调，无法整理工具输出、做批次反馈、介入权限与压缩、观测模型尝试，也无法加载 Codex 配置。

失败测试常刷出冗长进度日志，浪费上下文与缓存。Agent 可基于开发期 Trace 在 `agent_state/hooks/` 提出 `ToolResultTransform` hook 滤除进度行、保留诊断。经审查后，独立评测在未触碰的留出任务集检验成功率与 token/缓存开销，保留改动或回滚 Agent State 快照，且不增加权限。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

同一引擎直接运行 Codex Hooks、四个 Penguin 扩展点、既有 Agent State 脚本包与 SDK 回调，无需适配层。Hook 只在明确的 Session 边界触发并返回类型化决策。遥测、界面与评测由只读 AMSP 观察者消费单一记录流，不引入第二套事件总线、逐 token hook 或历史改写。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 发现、授权与执行

`system_config.yaml` 中的 `hooks.enabled` 与 Project 策略共同控制发现范围，涵盖自仓库根目录至 `cwd` 的 `.codex/hooks.json` 与 `config.toml`、显式绑定执行用户时的 `$CODEX_HOME`（默认 `~/.codex`）、已安装的 `agent_state/hooks/<name>/hooks.json`，以及 SDK 回调。托管、多用户、无人值守或未绑定用户的 Session 绝不读取服务端主目录或环境变量中的 `CODEX_HOME`。

项目脚本绝不隐式执行。可执行 hook 须获得按身份、宿主机、检出目录与内容限定的显式授权，每次执行前重新核验，并在包新增、修改或权限变更时失效（含 Agent 编写的 hook）。对包的编辑在下一次模型上下文生效。

处理器支持 `command` 子进程与经由 Session Environment 调用的 `mcp_tool`。同一事件匹配到的命令型 hook 默认并发执行（无 `parallel` 键）并按确定性规则合并，阻断或 `deny` 覆盖 `allow` 并取消参数改写。`async` hook 在主路径外运行且不参与决策。子进程启用净化环境变量、超时、中止即停、失败即拒的沙箱约束、递归与续跑上限以及输出和事件体积上限。Project `[command_policy]`、沙箱约束与用户取消始终优先。

### Codex 兼容性与工具边界

支持的 Codex 事件包括 `SessionStart`、`SessionEnd`、`UserPromptSubmit`、`PreToolUse`、`PermissionRequest`（仅在实际询问用户时触发）、`PostToolUse`、`Stop`、`Interrupt`（只读清理，绝不重启已取消任务）、`SubagentStart`、`SubagentStop`、`PreCompact`（`continue: false` 阻止压缩）、`PostCompact`（仅压缩成功时触发）、`PreModelRequest` 与 `PostModelRequest`。旧版 `user_prompt`、`pre_tool_use` 与 `stop` 脚本仅作用于根 Session。

命令型 hook 保留 Codex JSON 输入输出、matcher（原生工具名、规范 MCP 名、`apply_patch` 别名）、退出码 `0`/`2` 规则（含 `UserPromptSubmit` 纯文本），并对错误或不支持的事件与字段输出非致命诊断（绝不伪造载荷），由同脚本行为测试验证。

长时 shell 调用对应唯一逻辑 `Bash` `tool_use_id`：`PreToolUse` 仅在 `exec_command` 启动时触发一次，后续轮询与 stdin 写入（`input_command`）不触发 `PreToolUse`，`PostToolUse` 仅在命令最终退出时（含非零退出）触发一次，忽略中途返回（yield）。凡是 `PreToolUse` 改写了参数，改写后的调用在执行前都须重新通过 schema 校验及完整的 `[command_policy]` 与审批授权。

### Penguin 扩展点与回放

- `ContextPrepare`：在上下文开启或轮换时追加有界上下文，维持前缀稳定与提示词缓存。
- `PostToolBatch`：在当前批次全部工具按调用顺序完成后触发一次，提供批次反馈。
- `ToolResultTransform`：为模型可见上下文整理已完成的工具输出，保持 Trace 中原始 `tool_call_output` 与结果状态不可变。
- `AgentSettled`：在 `Stop` 续跑、插话与后台通知全部排空、循环回到空闲时触发，与 `Stop` 和 `SessionEnd` 保持区分。

上下文或工具输出投影按常规脱敏与保留策略记录在 Trace 中，与原始输出及供应商 `fidelity` 载荷并存，并标注来源与 hook 版本或内容摘要。恢复时回放依据已提交的 AMSP 记录重建状态并直接复用已记录投影，不重新调用历史 hook。

## Invariants
[invariants]: #invariants

### 原始结果不可变且与投影记录分离

> 无论 hook 如何变换输出或准备上下文，Trace 始终原样保留原始工具结果及其不可变状态，并与有界的已记录投影、来源信息及供应商 fidelity 载荷分别存放。

破坏这一分离会损坏回放、fidelity 字节与评测基线。

### 可执行 hook 须经限定范围的显式授权

> 无论 Session 发现了哪些 hook 定义，可执行代码始终只能在按身份、宿主机、检出目录与内容限定的显式授权下运行，并在执行前复核、在包或权限变更时重新授权。

隐式执行会让打开仓库或修改 Agent hook 触发未受信任代码。

### 策略、沙箱约束与用户取消始终优先

> 无论 hook 返回何种结果，Project `[command_policy]`、已配置沙箱约束与用户取消始终优先。

违背该优先级会让 hook 绕过审批、逃逸沙箱或阻挠中止。

### 参数改写须重新校验并重新授权

> 每当 `PreToolUse` 改写参数时，改写后的调用在执行前仍须通过 schema 校验与完整重新授权。

跳过任一环节都会让禁用命令或非法参数绕过审批。

### 恢复复用已记录投影且不重跑历史 hook

> 每当 Session 从 Trace 恢复时，回放依据已提交的 AMSP 记录直接复用已记录投影，不重新调用历史 hook。

重跑历史 hook 会重复产生副作用，并偏离原始模型输入。

## Drawbacks
[drawbacks]: #drawbacks

十四个 Codex 事件加四个 Penguin 扩展点会扩宽 Session 循环并引入同步子进程延迟。显式授权增加审查成本，行为一致需要跟进上游 Codex，记录投影也会带来额外存储开销。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

直接采用 Codex Hooks 可避免并行格式与适配层。将既有三个 hook 扩成自定义格式会重复配置与合并规则。允许隐式执行项目脚本会打开仓库即执行漏洞，允许历史改写或第二套事件总线会破坏缓存与无损回放。

## Prior art
[prior-art]: #prior-art

Codex Hooks 与 Claude Code hooks 确立了 JSON 命令 hook、matcher、退出码与异步执行模式。Git hooks 与编辑器任务运行器证明仓库脚本需要显式授权。PenguinHarness 既有的脚本包与 SDK 回调验证了在 Project 策略优先下的隔离执行。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- 面向自定义 schema 的 `mcp_tool` 参数映射。
- 输出变换、已记录投影与多 hook 上下文的默认字节上限。
- `ToolResultTransform` 是否支持变换工具图片。
- 非目标：自动 RSI hook 合成、远程 webhook 与跨 Session 编排。

## Future possibilities
[future-possibilities]: #future-possibilities

RSI 工具箱可自动化提出由 Agent 持有的 `ToolResultTransform` 或 `ContextPrepare` hook，经审查在留出任务集评测并通过 Agent State 快照保留或回滚。Trace 视图可并排展示原始输出与已记录投影。

---

## Changes

### v1.0.0

- 初始版本，定义兼容 Codex 的 Session Hooks、四个 Penguin 扩展点、显式执行授权、投影记录与核心不变量。
