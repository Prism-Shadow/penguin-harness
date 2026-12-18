# PRFC-0016 Workspace Resources

[English](PRFC-0016-workspace-resources.md)

- Feature Name: `workspace-resources`
- Start Date: 2026-12-18
- Category: Harness / Agent

## Summary
[summary]: #summary

本 RFC 定义 **Workspace Resources**（工作区资源），即从已信任 Workspace 及经授权绑定的执行用户主目录中发现的声明式指令文件（`AGENTS.md`、`AGENTS.override.md`）与 Skill（`SKILL.md` 目录）。它们在模型上下文开启时以引用方式与持久化 Agent State 组合，让已信任检出目录首次使用即可生效，无需一次性复制或导入。工作区信任仅涵盖声明式读取，也不包含通用工作区钩子。

## Motivation
[motivation]: #motivation

PenguinHarness 区分 Project 配置、持久化 Agent State（`agent_state/`）与各 Session 的 Workspace。目前 Agent 只加载 `agent_state/AGENTS.md` 与 `agent_state/skills/`。由于单个 Agent 服务多个检出目录，沿用仓库内的 `AGENTS.md` 必须手动复制到 `agent_state/AGENTS.md`，而启用 `.agents/skills/` 或 `.claude/skills/` 则依赖既有的手动 Skill 导入机制。这些副本会随工作树漂移，在检出目录间串扰，也无法读取 `~/.codex` 与 `~/.agents/skills/`。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

Project 持有模型、凭据与命令策略，Agent State 持有持久化的 `agent_state/AGENTS.md` 与已安装 Skill，而 Session 锁定的 Workspace 以引用方式补充 **Workspace Resources**。

在主检出目录 `/work/app` 之外的已信任 Git 工作树 `/work/app-wt/fix-auth` 中，一个锁定在 `packages/api` 的 Session 带有一份未受版本控制、仅本地使用的 `packages/api/AGENTS.override.md` 来指定本地测试端口。发现过程在 `/work/app-wt/fix-auth/.git` 处停止，跳过 `/work/app`，并依次叠加 `agent_state/AGENTS.md`、`$CODEX_HOME/AGENTS.md`、工作树 `AGENTS.md` 以及覆盖受跟踪 `packages/api/AGENTS.md` 的 `packages/api/AGENTS.override.md`。指向 `.agents` 的 `.claude` 符号链接会自动去重，而将 `disable-model-invocation` 设为 `true` 的迁移 Skill 保持手动专用。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 根目录、优先级与隔离

指令按从宽泛到具体的顺序组装。持久化的 `agent_state/AGENTS.md` 始终最先保留。当 Session 具备合法执行用户绑定且允许使用个人来源时，`$CODEX_HOME`（未设置或为空时默认为 `~/.codex`）提供非空 `AGENTS.override.md`，否则提供 `AGENTS.md`。在已信任的持久化 Workspace（`cwd`）中，发现过程从已信任发现根包含首尾向下遍历至 `cwd`，每个目录优先选取非空 `AGENTS.override.md` 替代同级 `AGENTS.md`。

项目根是 `cwd` 自身或其最近祖先中含 `.git` 目录或 `.git` 文件的目录，将工作树锚定在自身目录而不沿 gitdir 回溯主检出目录，不在 Git 仓库内时则等于 `cwd`。读取信任按执行身份、执行宿主机与规范检出目录根共同限定；发现过程绝不向上扫描超出信任授权根的祖先目录，因此已信任发现根取项目根与信任授权根中更深的一方。

项目 Skill 目录（`.agents/skills/` 与 `.claude/skills/`）在已信任发现根至 `cwd`（含首尾）的每一级目录中分别发现。Skill 按确定性优先级解析：离 `cwd` 最近的目录胜出，同一目录内 `.agents/skills/`（`project-agents`）优先于 `.claude/skills/`（`project-claude`），随后依次回退至已绑定用户的 `~/.agents/skills/`（`user-global`）与 `agent_state/skills/`（`agent-state`）。出现同名冲突时，裸名称解析遵循上述优先级，同时保留按来源限定的选择方式以访问被遮蔽的已安装 Skill。

规范路径对 `.claude` 指向 `.agents` 等链接去重并保留高优先级来源，且每次实时读取指令文件（包括指令符号链接）与 Skill 时都会重新校验规范路径。损坏链接与循环链接直接跳过，规范路径逃逸出已信任发现根的项目符号链接以及密钥存储（`.vault.toml`、`.project_config.toml`）一律拒绝。

缺失、不可读、未信任与临时 Workspace（`workspaces/tmp-<8hex>`）不产生任何项目资源。仅单用户本地模式下的 Session 来源可隐式授权执行用户绑定；缺少显式操作系统用户绑定的多用户共享服务端、无人值守运行与远程主机禁用个人用户级全局根目录（`$CODEX_HOME`、`~/.codex`、`~/.agents/skills/`）。未经显式共享授权，个人来源不得进入对其他用户可见的共享 Session，且远程机器仅在各自执行宿主机上解析路径。

### 引用、显式选择、边界与来源记录

外部 Skill 保持磁盘引用，绝不复制到 Agent State，其相对路径文件按各自 Skill 目录解析。

开启 `skills.enabled` 时，系统提示词只列出精简元数据（名称、描述、来源、路径），并省略将 `disable-model-invocation` 设为 `true` 的手动专用 Skill。

显式选择（选择器、斜杠命令或 `[use_skills]`，包括用于访问被遮蔽已安装 Skill 的来源限定选择）在 `skills.enabled` 关闭或设置了 `disable-model-invocation` 时照常工作。派发前，harness 会校验当前信任与规范路径边界、读取磁盘最新 `SKILL.md` 并检查正文预算，随后注入完整正文与目录路径。在信任失效或文件删除后，名称解析不得在派发时将显式选择静默改向其他来源，显式选择也不得静默超出预算：缺失、不可读、无效、未信任、越界或超预算的 Skill 正文都会在派发前被拒绝，并给出写明 Skill 名称与原因的明确错误。

注入的指令与提示词中的 Skill 元数据均受确定性容量上限约束，溢出时按确定性规则截断并附带写明省略或裁减来源的标记；显式选择的 Skill 正文溢出时直接失败，不做截断。每个纳入条目均在上下文与 `session_meta` 中记录来源与规范路径。

### 生命周期、Trace 恢复与信任边界

Session 创建时锁定 Workspace 路径、Agent、Project、执行宿主机与已绑定执行用户。每次开启新模型上下文（Session 启动、压缩轮换、会话内切换模型，或在已关闭压缩后恢复）都从磁盘重新解析 Workspace Resources、重新校验信任与规范路径，并写入新 Trace 的 `session_meta`。

恢复开放中的 Trace 时原样重放 `session_meta` 而不重写历史，维持提示词缓存与保真度。修改或删除的指令在下一次新上下文生效，缺失文件安静省略。信任失效会阻断所有新的实时读取——新上下文不再加载未信任工作区资源，显式 Skill 派发与按需读取在校验实时信任与规范路径后失败即止且不改向其他来源——同时绝不重写已记录的 Trace 历史。

工作区信任仅涵盖声明式读取，不带来任何权限提升。Project 命令策略、审批模式、沙箱约束、Vault 隔离与 Agent State 权限均保持不变，Skill 中提及的脚本仍须经过常规工具审批与沙箱约束。

## Invariants
[invariants]: #invariants

### 工作区资源保持引用形态

> 无论 Workspace Resources 如何解析，持久化的 Agent State 指令始终保留，且外部资源绝不复制到 Agent State。

保持引用可防止分支漂移，并避免检出目录污染 Agent State 或快照。

### 未信任与未授权来源保持为空

> 每当 Workspace 缺失、为临时目录、未获信任或超出信任授权边界时，项目来源不产生任何资源；缺少合法执行用户绑定时，或在对其他用户可见的共享 Session 中缺少显式共享授权时，个人来源不产生任何资源。

严格门控与边界限定可阻止未信任目录或祖先目录的提示词注入与跨用户泄漏。

### 显式 Skill 派发实时校验且失败即止

> 每当用户显式选择 Skill 时，harness 在派发前通过实时读取校验当前信任、规范路径边界与正文预算，绝不静默改向其他来源，否则返回明确错误。

实时且失败即止的校验可避免陈旧副本、信任失效或文件删除后的静默回退，以及超出预算时的静默截断。

### 读取信任绝不提升执行权限

> 无论 Session 读取哪些 Workspace Resources，Project 命令策略、审批模式、沙箱约束与 Vault 边界均保持不变。

读取声明式文本绝不会授权代码执行。

### 开放中的 Trace 历史保持不可变

> 无论磁盘发生何种修改或信任状态如何变更，恢复开放中的 Trace 始终原样保留已记录的会话元数据且绝不重写历史，信任失效仅阻断新的实时读取，指令变更只在新上下文中生效。

不可变性保障只追加重放、保真度与提示词缓存，同时确保撤销信任立即阻断新的实时读取。

## Drawbacks
[drawbacks]: #drawbacks

上下文开启时增加了遍历与路径规范化开销，深层嵌套检出目录也会占用更多提示词预算。首次打开检出目录需要一次信任确认，而按上下文锁定也会让会话中途对 `AGENTS.md` 的修改推迟至压缩或新开 Session 后生效。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

按引用解析契合 PenguinHarness 以文件为事实来源的设计，并消除了手动复制与导入门槛。自动导入 Agent State 会导致副本随工作树漂移并在 Workspace 间串扰。在上下文中途重载 `AGENTS.md` 则会破坏提示词缓存与开放 Trace 重放。

## Prior art
[prior-art]: #prior-art

Codex CLI 确立了 `$CODEX_HOME/AGENTS.md`、自根至 `cwd` 的 `AGENTS.md` 与每目录 `AGENTS.override.md` 以及 `.agents/skills/`。Claude Code 确立了 `.claude/skills/` 与 `disable-model-invocation`。两者均以原地引用方式解析仓库文件。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- 指令、Skill 元数据与显式 Skill 正文的默认字节上限需要按实测校准。
- CLI、桌面端与 Server 之间如何持久化已记住的信任授权尚待确定。
- 通用工作区钩子与工作区 MCP 服务器明确划在范围之外。

## Future possibilities
[future-possibilities]: #future-possibilities

Session 与工作树钩子已在 [PRFC-0017](PRFC-0017-session-hooks.zh.md) 中单独定义。后续 RFC 可补充工作区级 MCP 声明，以及按上下文查看来源信息的界面视图。

---

## Changes

### v1.0.0

- 初始版本。
