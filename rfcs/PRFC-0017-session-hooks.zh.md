# PRFC-0017 Session Hooks

[English](PRFC-0017-session-hooks.md)

- Feature Name: `session-hooks`
- Start Date: 2026-12-18
- Category: Harness / Agent
- Related: [PRFC-0016 Workspace Resources](PRFC-0016-workspace-resources.zh.md)

## Summary
[summary]: #summary

本 RFC 采用 Codex Hooks 作为 PenguinHarness 的基础公开 hook 契约，并在明确的 Session 执行边界补充六个 Penguin 扩展点。Hook 只返回最小化的类型化决策，遥测与状态观测仍由只读 AMSP 观察者承担。可执行 hook 需要独立于声明式读取信任的执行授权；原始 Trace 与记录下来的模型可见投影保持分离；既有的 Agent State 脚本包与 SDK 回调继续可用。

## Motivation
[motivation]: #motivation

目前仅有的三个 hook 点（`user_prompt`、`pre_tool_use`、`stop`）只覆盖安装在 Agent State 中的脚本包（`agent_state/hooks/`）以及既有的 SDK 回调。它们无法整理工具输出、在并发工具全部完成后给出批次反馈、介入权限询问或上下文压缩、观测单次模型请求尝试，也无法加载工作区或用户级的 Codex hook 配置。

重复出现的失败测试日志直观暴露了这一缺口。测试命令常在多轮交互中刷出大量冗长的进度输出，仅靠固定的首尾截断仍会残留噪声。Agent 可以通过分析开发期 Trace 识别这些重复的失败测试日志，在 `agent_state/hooks/` 中提出一个归 Agent 所有的 `ToolResultTransform` hook，滤掉进度行并保留失败诊断信息；随后由独立评测在未触碰的留出任务集上检验任务成功率与 token/提示词缓存开销，再据此保留修改或恢复先前的 Agent State 快照，全程不增加任何权限。现有 RSI 工具箱尚未自动化这一流程，本 RFC 先提供这类工作流所需的有界、可快照的 hook 扩展接口。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

Session Hooks 只在明确的 Session 边界触发，并返回与该边界对应的最小化类型化决策。遥测、界面与评测继续作为只读 AMSP 观察者消费单一记录流与 Trace。Hook 不引入第二套事件总线，不允许任意改写历史，也不按 token 或流式分片执行。

原始 Trace 与提供给模型的上下文保持分离。Trace 原样保存原始工具结果（结果状态不可变）、hook 决策与供应商 `fidelity` 载荷，同时将有界的实际模型可见投影及来源信息记录在原始结果旁，使恢复回放与缓存开销度量保持一致。

Codex Hooks 直接作为统一引擎上的公开契约，六个 Penguin 扩展点直接叠加在同一套机制上，无需额外适配层。按 [PRFC-0016 Workspace Resources](PRFC-0016-workspace-resources.zh.md) 授予的声明式读取信任绝不等于允许执行代码，任何可执行 hook 定义都必须经过独立的执行授权边界。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 发现、执行授权与处理器

Hook 的发现与启用受 `system_config.yaml` 中的 `hooks.enabled` 与 Project 策略控制，来源包括：已信任仓库从根目录向下包含至 `cwd` 的 `.codex/hooks.json` 与 Codex `config.toml` 配置、显式绑定执行用户时的 `$CODEX_HOME`（未设置或为空时默认为 `~/.codex`）下的 `hooks.json` 与 `config.toml`、已安装的 Agent State 脚本包（`agent_state/hooks/<name>/hooks.json`），以及既有的 SDK 回调。托管、多用户、无人值守或未绑定执行用户的 Session 绝不隐式读取服务端主目录或环境中的默认 `CODEX_HOME`。

[PRFC-0016 Workspace Resources](PRFC-0016-workspace-resources.zh.md) 的声明式读取信任**绝不**授予 hook 执行权限。每份可执行 hook 定义都必须获得独立的显式执行授权，并按身份、宿主机、检出目录与内容加以限定。凡是新增或修改 hook 包，或权限要求发生变化，原有授权立即失效，必须在重新审查后才能执行——Agent 自行编写或修改的 hook 也不例外。对 hook 包的编辑在下一次开启模型上下文时重新解析，且每次执行前都会重新核验信任与授权状态。

处理器支持 `command` 子进程与经由 Session Environment 调用的 `mcp_tool`。配置中不存在 `parallel` 键：同一事件匹配到的多个命令型 hook 默认并发启动，并按确定性规则合并结果。只有同步处理器能参与决策；`async` 命令型 hook 在主路径之外非阻塞运行，不能改变当前操作。

命令型 hook 保留 Codex 的 stdin/stdout JSON 协议，以及随事件而定的 matcher 与退出码语义。退出码 `0` 时，结构化 stdout 按 JSON 解析（空输出表示无意见）；而对 `UserPromptSubmit`，退出码 `0` 时的纯文本 stdout 会直接补充为提示上下文。退出码 `2` 按各事件规则使用 stderr 进行阻断或给出反馈。其他非零退出、要求 JSON 却输出非法格式或超时，均记为非致命诊断。

命令脚本在独立子进程中运行，具备净化环境变量、超时限制与中止即停机制；在配置了 Session 沙箱时运行于沙箱约束之内（若已配置的沙箱约束无法落实则直接拒绝执行）。递归防护机制阻断自触发的 `mcp_tool` 循环，并限制续跑次数与子代理派生深度；hook 输出、投影结果、stderr 原因与 `hook` 事件字段均有体积上限。Project `[command_policy]`、已配置的沙箱约束与用户取消始终高于任何 hook。

### Codex 事件与兼容性

- **会话与提示**（`SessionStart`、`SessionEnd`、`UserPromptSubmit`）：覆盖启动或实时恢复时的初始化、正常关闭清理，以及首个请求前对用户提示补充上下文或阻断提交。
- **工具生命周期**（`PreToolUse`、`PermissionRequest`、`PostToolUse`）：覆盖执行前检查与参数改写、权限决策（`PermissionRequest` 仅在 harness 确实要向用户询问权限时触发），以及不改动 Trace 记录的调用后反馈。
- **任务与子代理**（`Stop`、`Interrupt`、`SubagentStart`、`SubagentStop`）：覆盖 Task 停止或续跑、绝不重启已取消任务的只读中断清理，以及子代理启停边界。既有的旧版 Penguin hook 脚本（`user_prompt`、`pre_tool_use`、`stop`）继续在该引擎上运行，但仅作用于根 Session，与子代理事件明确区分。
- **压缩与模型请求**（`PreCompact`、`PostCompact`、`PreModelRequest`、`PostModelRequest`）：覆盖压缩前处理（返回 `continue: false` 会在压缩前停止）、压缩后处理（`PostCompact` 仅在压缩成功时触发），以及每次上游模型请求尝试（含重试）前后的边界。

每次 shell 调用只对应唯一一个逻辑 `Bash` `tool_use_id`：`PreToolUse` 仅在命令启动时（`exec_command`）触发一次；后续的传输轮询或标准输入写入（`input_command`）绝不再触发 `Bash` `PreToolUse`；`PostToolUse` 仅在命令最终退出时（包括非零退出）触发一次，绝不在中途返回（yield）时触发。Matcher 同时支持原生工具名、MCP 规范工具名与 `apply_patch` 别名。

凡是 `PreToolUse` 改写了工具参数，改写后的调用在执行前都必须重新通过工具 schema 校验，并重新经过 Project `[command_policy]` 与审批授权。在确定性决策合并中，任何阻断或 `deny` 都覆盖 `allow` 并作废参数改写。

兼容性以同脚本行为测试为准，核对可观测的输入、决策、退出码与 Trace 记录。凡是不受支持的 Codex 事件或载荷字段，一律输出明确诊断，绝不伪造合成载荷。

### Penguin 扩展点与回放

- `ResourcesDiscover`：仅在既有 [PRFC-0016 Workspace Resources](PRFC-0016-workspace-resources.zh.md) 信任与路径授权范围内提供候选资源路径。
- `InstructionsLoaded`：只读观测点，在 `AGENTS.md`、工作区指令与 Skill 元数据解析完成后触发。
- `ContextPrepare`：在上下文开启或轮换时触发，以追加方式补充有界上下文，维持前缀稳定性与提示词缓存。
- `PostToolBatch`：在当前批次全部并发工具按调用顺序执行完毕后触发一次，在所有结果就绪后统一提供批次反馈，而非绑定在 `request_end`。
- `ToolResultTransform`：为模型可见的投影上下文整理已完成的工具输出，同时在 Trace 中原样保留原始 `tool_call_output` 及其不可变的结果状态。
- `AgentSettled`：仅在所有 `Stop` 续跑、插话消息与后台通知处理完毕、运行循环回到空闲时触发，与 `Stop`（运行中续跑）和 `SessionEnd`（会话关闭）保持区分。

当 `ToolResultTransform` 调整工具输出或上下文 hook 生成投影内容时，Trace 会在常规脱敏与保留策略下，将有界的实际模型可见投影与原始工具结果一并记录，并附带来源及 hook 版本或内容摘要。恢复会话时，回放依据 AMSP 记录重建已提交状态，并直接复用已记录的投影内容，绝不重新调用历史 hook。

## Invariants
[invariants]: #invariants

### 原始结果不可变且与投影记录分离

> 无论 hook 如何变换工具输出或准备上下文，只追加的 Trace 始终原样保留原始工具结果及其不可变的状态，并与有界的模型可见投影、来源信息及供应商 fidelity 载荷分别记录。

破坏这一分离会损坏回放、破坏供应商 fidelity 字节，并使评测失去可靠基线。

### 执行授权与读取信任严格分离

> 无论 Session 依据 PRFC-0016 信任了哪些声明式资源，可执行 hook 定义仍须获得按身份、宿主机、检出目录与内容限定的独立显式授权——执行前重新核验，并在新增、修改 hook 包或变更权限时重新审查（含 Agent 编写的 hook）——且未绑定执行用户的 Session 绝不隐式读取服务端主目录。

混淆读取信任与执行授权，或跳过执行前复核，会让宿主机面临运行未授权或被静默篡改代码的风险。

### Project 策略、已配置沙箱与用户取消始终优先

> 无论 hook 返回何种决策或续跑请求，Project 命令策略、已配置的沙箱约束与用户取消始终优先。

违背这一优先级会让仓库或 Agent 编写的 hook 绕过审批、逃逸沙箱，或阻挠用户中止运行。

### 参数改写必须重新校验并重新授权

> 每当 `PreToolUse` 修改工具参数时，改写后的调用在执行前仍须重新通过 schema 校验与完整授权检查。

跳过任一环节都会让 hook 把禁用命令或非法参数绕过审批送入执行。

### 恢复直接复用已记录投影而不重跑历史 hook

> 每当 Session 从 Trace 恢复时，回放依据 AMSP 记录重建已提交状态并直接复用已记录的模型可见投影，绝不重新调用历史 hook。

在恢复时重跑历史 hook 会重复产生外部副作用，并可能与当时模型实际看到的输入发生偏离。

## Drawbacks
[drawbacks]: #drawbacks

支持十四个 Codex 事件加六个 Penguin 扩展点会增加 Session 循环的分支与复杂度，并在同步路径引入子进程延迟。维持行为测试一致需要持续跟进上游 Codex 变更并排查差异。独立的执行授权会给新增或修改 hook 包带来审查成本，而在原始输出旁记录有界投影也会增加排查与存储开销。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

直接采用 Codex Hooks 可避免维护两套互不兼容的契约，也省去额外适配层。若把原有三个 hook 扩成自定义格式，会导致配置语义重复与合并规则漂移。若复用 PRFC-0016 的读取信任来运行脚本，则会把声明式读取静默升级为代码执行。允许任意改写历史或引入第二套事件总线会破坏提示词缓存与无损回放，而维持现有三个 hook 则会阻塞工具后处理与上下文投影实验。

## Prior art
[prior-art]: #prior-art

Codex Hooks 与 Claude Code hooks 确立了面向编码代理的 JSON 命令协议、matcher、退出码规则与异步 hook 模式。Git hooks 与编辑器任务运行器说明仓库内的可执行定义必须与打开仓库分开授权。PenguinHarness 既有的 hook 脚本包与 SDK 回调验证了在 Project 策略优先前提下隔离执行子进程的可行性。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- `mcp_tool` hook 指向自定义参数结构的工具时如何做参数映射。
- `ToolResultTransform` 输出、已记录投影与多 hook 合并上下文的默认字节上限。
- `ToolResultTransform` 是保持纯文本还是允许调整工具附带的图片。
- 明确不在本 RFC 范围内的事项包括 RSI 工具箱自动合成 hook、远程 webhook 传输以及跨 Session 编排。

## Future possibilities
[future-possibilities]: #future-possibilities

Session Hooks 稳定后，RSI 工具箱可基于开发期 Trace 提出由 Agent 持有的 `ToolResultTransform` 或 `ContextPrepare` hook，经审查后在未触碰的留出任务集上按质量与缓存开销预算做独立评测，并通过 Agent State 快照保留或回滚。Trace 视图也可并排展示原始输出与记录下来的模型可见投影。

---

## Changes

### v1.0.0

- 初始版本，定义兼容 Codex 的 Session Hooks 契约、六个 Penguin 扩展点、独立执行授权、投影记录与核心不变量。
