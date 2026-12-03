# PRFC-0046 会话压缩策略与触发机制

[English](PRFC-0046-configurable-compaction.md)

- Feature Name: `session-compaction-policy`
- Start Date: 2026-12-01
- Category: Harness / Agent
- 相关：[PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md)「会话压缩阈值」、[PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md)「会话模型切换」、[PRFC-0024](./PRFC-0024-cli-modules.zh.md)「CLI Modules」、[PRFC-0018](./PRFC-0018-amsp.zh.md)「AMSP 与 Agent API」、[PRFC-0015](./PRFC-0015-agent-state.zh.md)「Agent State」、[PRFC-0009](./PRFC-0009-sandbox.zh.md)「Agent Sandbox」

## Summary
[summary]: #summary

本 RFC 为 PenguinHarness Session 定义一套分层继承、升级安全且触发器可扩展的上下文压缩策略契约。

压缩配置按字段在三层之间解析——Agent 覆盖项（`agent_state/system_config.yaml` 的 `compaction`）、Project 默认项（`.project_config.toml` 的 `[compaction]`）与内置默认值（含按模型推导的[压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)）——并通过 `penguin config compaction set`、`reset` 与 `show` 统一管理。

PenguinHarness 不向用户暴露手写步骤顺序的管线 DSL，而是由核心引擎持有内部压缩管线，仅提供一组扁平、可选的声明式策略参数：触发与熔断控制（`mode`、`max_context_length`、`post_turn_ratio`、`max_session_turns`、`max_consecutive_failures`）、摘要前确定性工具输出裁剪（`prune_tool_outputs`，当裁剪本身即可将上下文压力降回裁剪后预算以内时直接跳过 LLM 摘要调用）、近期原文轮次保留（`retain_tokens`）、轻量辅助模型摘要（`summarize_model`）以及受沙箱约束的工作状态恢复（`restore_state`）。

自定义压缩触发器无需向服务端进程加载用户代码，直接通过受沙箱隔离的子进程钩子（`compaction` 钩子与 `stop` 钩子的 `compact` 指令）及 `penguin session compact` 扩展；同时，`penguin config compaction show` 与 `penguin session compact --dry-run` 让人类与 Agent 在零 LLM 调用、零磁盘写入的前提下核验生效阈值、配置来源、钩子判定结果及预计节省的 Token 数。

## Motivation
[motivation]: #motivation

### 仅支持单 Agent 配置导致跨 Agent 重复维护

目前，压缩设置只能写在单个 Agent 的 `agent_state/system_config.yaml` 中。

一个同时运行 `default_agent`、`system_agent` 以及多个专项编程或公司模式 Agent 的 Project，在 `.project_config.toml` 与 `penguin config` 中没有统一的 Project 级入口来配置共享压缩策略（例如统一将摘要路由到快速辅助模型、在 Task 边界主动压缩或保留近期原文轮次），只能逐个修改每个 Agent 的 YAML 文件。

### 复杂的有序步骤管线 DSL 对版本升级与会话恢复不友好

现有的两种硬编码模式（`summarize` 与 `discard`）难以覆盖常见负载：编程 Session 在 `summarize` 把全部近期轮次压成散文后会丢失打开的文件视图、精确行号与后台进程句柄；高密度工具循环明明只需裁剪过期的命令输出和被覆盖的重复读取就能零模型调用回收大半窗口，却仍要付出一次 LLM 摘要开销。

但若把压缩暴露为用户手写顺序的 YAML 步骤数组，或在 Session Trace 中写入绑定特定版本的跨分片切片指针尾行，就会将用户配置和历史会话同引擎内部阶段强行耦合。

一旦 PenguinHarness 在后续版本演进压缩内部实现，脆弱的管线结构就可能拒绝旧配置，而绑定版本的 Trace 语法则可能导致旧 Session 在升级后无法恢复运行。

### 固定内置触发器无法表达业务与工作流边界

内置触发器只能感知 Token 用量、累计轮数与手动 `/compact`。

真实工作流往往需要在核心引擎无法硬编码的业务边界触发压缩：例如 git 提交落地且测试刚刚通过之后、长周期目标循环完成阶段里程碑之时，或 Agent 在工具循环中刚结束高噪声排查阶段、准备在动手改代码前主动清理调试日志之时。

### 黑盒压缩配置使 Agent 无法自检生效状态或调试触发器

用户经常让 Agent 代为调整 Project 或 Agent 配置，而 `.project_config.toml` 内含供应商密钥，Agent 按安全规则不能直接读取该文件。

如果缺少带即时校验的 CLI 写入命令、无副作用的带来源查看器，以及针对真实 Session Trace 与钩子脚本的确定性干跑（dry-run）预览，人类与 Agent 都无法确认某项覆盖是否生效、某个模型实际会在多少 Token 时触发压缩，也无从排查自定义触发钩子为何触发或未触发。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **压缩策略（Compaction policy）**：由 Agent 覆盖项、Project 默认项与内置默认值按字段合并得到的一组扁平、可选的触发与上下文裁剪设置。

- **Project 压缩默认项与 Agent 覆盖项（Project compaction defaults and Agent overrides）**：`.project_config.toml` 中供 Project 内全部 Agent 共享的 `[compaction]` 表，以及单个 Agent `agent_state/system_config.yaml` 中仅覆盖该 Agent 指定字段的可选 `compaction` 映射。

- **回合后软触发（Post-turn soft trigger）**：取值 `[0.5, 1.0)` 的可选参数 `post_turn_ratio`，仅在 Task 自然结束且无待执行工具调用、转向消息或后台通知时评估，在两个 Task 之间干净完成压缩，避免下一条请求执行中途触发压缩。

- **确定性工具输出裁剪（Deterministic tool-output pruning）**：当压缩触发器触发时，在受保护的近期 Token 窗口之外将较早的大体积 `tool_call_output` 正文与已被覆盖的全文件读取替换为紧凑占位符；若仅靠确定性裁剪即可将预计上下文水位降至裁剪后预算以内，则完全跳过 LLM 摘要调用。

- **保留轮次尾部（Retained turn suffix）**：在生成摘要前先行定界并在 `[context_summary]` 之后原样带入新模型上下文的一段近期完整、工具闭合轮次后缀（`retain_tokens`），使正在修改的代码行与近期诊断信息保持精确。

- **工作状态恢复（Working-state restoration）**：无需额外 LLM 调用，在授权与沙箱约束下将受许工作区文件片段、Session 暂存区计划状态及运行中后台任务直接注入 `[context_summary]`。

- **压缩触发钩子（Compaction trigger hook）**：安装在 `agent_state/hooks/<pkg>/hooks.json` 中（位于 `compaction` 钩子点，或通过 `stop` 钩子返回 `compact: true`）的受沙箱子进程脚本，根据会话指标、Trace 记录或工作区状态决定是否触发压缩及附加何种 `focus` 提示。

- **压缩干跑预览（Compaction dry-run preview）**：严格无副作用的只读模拟命令（`penguin session compact --dry-run`），在不调用任何模型、不修改任何磁盘状态的前提下，针对真实 Session 的 Trace 分别评估自动检查点触发结论、手动压缩方案、裁剪节省量、原文保留范围与恢复内容。

### 双层配置继承与 `penguin config compaction`

压缩配置严格按字段遵循三层优先级：

1. **Agent 覆盖项**：`<project>/agents/<agent_id>/agent_state/system_config.yaml` 中的 `compaction`。
2. **Project 默认项**：`<project>/.project_config.toml` 中的 `[compaction]`。
3. **内置默认值**：`mode = "summarize"`、按模型自动推导的[压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)、`max_session_turns = -1`、`max_consecutive_failures = 3`、`prune_tool_outputs = true`（`protect_recent_tokens = 40000`、`strip_old_images = false`）、`retain_tokens = 0`、使用当前活跃模型生成摘要，以及 `restore_state = true`。

新建 Project 与新建 Agent 在磁盘上均不预写 `[compaction]` 与 `compaction` 覆盖值，未经手工覆盖的安装环境在版本升级时自动继承引擎改进，无需迁移文件。

在 `.project_config.toml` 中，Project 级共享策略位于 `[compaction]` 表：

```toml
[compaction]
post_turn_ratio = 0.85
retain_tokens = 16000
summarize_model = { provider = "anthropic", model_id = "claude-haiku-4-5" }

[compaction.prune_tool_outputs]
enabled = true
protect_recent_tokens = 40000
strip_old_images = true

[compaction.restore_state]
recent_files = true
scratchpad_plan = true
background_tasks = true
```

由于 `.project_config.toml` 权限为 `0600` 且在受限工作区沙箱内不可直写，`penguin config compaction` 从 CLI 安全地管理这两层配置（连接运行中服务端时经由服务端作用域限定的配置接口读写，使 `Workspace Write` 沙箱内的会话 Agent 无需直接接触 `.project_config.toml` 即可更新受许配置；离线单机时则直接读写 `--root` 下对应文件）：

```bash
# 配置 Project 级压缩策略（默认作用于调用方所在 Project 或 default_project）
penguin config compaction set \
  --post-turn-ratio 0.85 \
  --retain-tokens 16000 \
  --protect-recent-tokens 40000 \
  --strip-old-images \
  --summarize-provider anthropic \
  --summarize-model-id claude-haiku-4-5

# 为指定 Agent 覆盖单个字段（或让该 Agent 显式切回 "auto" 自动阈值）
penguin config compaction set --agent-id reviewer --retain-tokens 32000 --max-context-length auto

# 清除单个 Agent 字段覆盖（恢复继承 Project 配置），或重置某一层配置
penguin config compaction set --agent-id reviewer --clear-retain-tokens
penguin config compaction reset --agent-id reviewer
penguin config compaction reset
```

`--project-id <id>` 按「显式参数 > `PENGUIN_PROJECT_ID` > `default_project`」解析；而 `--agent-id` 在 `penguin config compaction` 上绝不隐式回退到 `PENGUIN_AGENT_ID`，因此不带 `--agent-id` 的命令始终作用于 Project。

### 声明式策略参数与固定引擎管线

用户与 Agent 只需声明策略目标，无需编排管线步骤顺序：

- **触发器与熔断控制**：
  - `mode`：`"summarize"`（默认）或 `"discard"`（在 Task 边界干净清空历史）。
  - `max_context_length`：可选整数或 `"auto"`，在 [PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation) 基础上支持双层继承（省略 = 继承上层配置并最终默认为自动推导；`"auto"` = 显式采用按模型与阶梯费率自动推导以覆盖 Project 手动数值；正整数 = 受窗口减预留上限约束的手动 Token 阈值；`-1` 或盘上历史遗留 `<= 0` = 关闭按长度触发）。
  - `post_turn_ratio`：取值 `[0.5, 1.0)` 的可选浮点数。当 Task 自然结束且无待执行工具调用、转向消息或后台通知时，只要 `lastRequestTotal >= floor(compaction_threshold * post_turn_ratio)` 即触发压缩。
  - `max_session_turns`：可选正整数（`-1` 或省略表示不限轮数）。
  - `max_consecutive_failures`：正整数（默认 `3`），在自动压缩摘要连续失败达到上限后触发熔断，跳过重复失败的模型调用并直接走确定性兜底，避免在每一轮反复重试损坏的摘要模型。

- **上下文裁剪与恢复（`mode = "summarize"` 时生效）**：
  - `prune_tool_outputs`：布尔值（默认 `true`）或 `{ enabled?, protect_recent_tokens?, strip_old_images? }`。
  - `retain_tokens`：非负整数（默认 `0`），在配平后的 Token 预算内原样保留近期完整的工具闭合轮次。
  - `summarize_model`：指向 `.project_config.toml` `[[models]]` 中已配置模型的 `{ provider, model_id }` 成对引用（显式配置了缺失、无凭据或调用失败的模型条目时输出告警并回退至 Session 当前活跃模型；省略该字段时直接使用活跃模型且不产生告警）。
  - `restore_state`：布尔值（默认 `true`）或 `{ recent_files?, scratchpad_plan?, background_tasks? }`。

每当执行 `summarize` 压缩时，PenguinHarness 按固定且保护提示词缓存的内部顺序运行：

1. **常规轮次绝不改动已提交前缀**：未达触发条件时，历史工具输出在内存中保持原样，确保每一轮请求的可缓存前缀逐字节稳定。
2. **LLM 摘要前先执行确定性裁剪**：一旦压缩触发器触发，引擎首先在受保护近期窗口之外，对较早的大体积工具输出与已被覆盖的重复 `read_file` 视图执行 `prune_tool_outputs`。在自动上下文压力触发下，若仅靠确定性裁剪即可使预计上下文水位落入引擎裁剪后预算以内（在当前触发线之下留出迟滞余量，默认为 `75%`），PenguinHarness 直接携带裁剪后的轮次与 `restore_state` 轮换至新上下文，**完全跳过 LLM 摘要调用**。
3. **前置尾部配平与摘要生成**：若仍需生成摘要（或由手动 `/compact`、带 `focus` 的钩子触发），引擎先选出并保护能装入压缩后首轮容量预算的 `retain_tokens` 原文轮次尾部，再对其余淘汰前缀生成摘要（默认在活跃客户端热前缀上带内运行，或在隔离的 `summarize_model` 客户端上带外运行）；摘要失败或被熔断器跳过时回退到确定性交接说明（hand-off note）。
4. **工作状态恢复与首轮容量封顶**：引擎将 `restore_state` 章节组装进 `[context_summary]`，并将首轮开篇载荷严格限制在目标容量上限以内。

### 通过 Hooks 与 CLI 自定义压缩触发器

借鉴 `dsh` 将「何时触发压缩」与「如何执行压缩」解耦的设计，自定义触发逻辑完全置于核心引擎状态之外，通过两处原生边界接入：

1. **受沙箱约束的 `compaction` 与 `stop` 钩子脚本（`agent_state/hooks/<pkg>/hooks.json`）**：

   钩子包可在 `stop`、`pre_tool_use` 与 `user_prompt` 旁声明在轮次与 Task 检查点调用的 `compaction` 脚本：

   ```json
   {
     "name": "commit-compact",
     "description": "Compact after a git commit when context exceeds 60% of threshold",
     "version": "2026.12.02.1",
     "compaction": [{ "command": "check.mjs", "timeout": 10 }],
     "stop": [],
     "pre_tool_use": [],
     "user_prompt": []
   }
   ```

   ```js
   // agent_state/hooks/commit-compact/check.mjs
   import fs from "node:fs";

   const input = JSON.parse(fs.readFileSync(0, "utf8"));
   if (
     input.phase === "task_end" &&
     input.compaction_threshold > 0 &&
     input.context_tokens >= 0.6 * input.compaction_threshold &&
     fs.existsSync(`${input.scratchpad_dir}/COMMIT_LANDED`)
   ) {
     if (!input.dry_run) fs.unlinkSync(`${input.scratchpad_dir}/COMMIT_LANDED`);
     process.stdout.write(
       JSON.stringify({
         decision: "compact",
         focus: "Keep committed file paths and remaining PLAN.md items; drop build logs.",
         reason: "git commit milestone reached above 60% threshold",
       }) + "\n",
     );
   }
   ```

   既有 `stop` 钩子在 `stdin` 中同样会收到上述上下文容量指标，并可在 `decision: "continue" | "stop"` 旁返回 `compact: true`（及可选 `compact_focus`），使 Goal 模式或阶段工作流在注入下一轮提示词之前先完成轮次间压缩。

2. **按需 CLI 与会话内 Agent 触发命令（`penguin session compact`）**：

   ```bash
   # 在 Agent 自身的 exec_command 工具终端内执行（自动读取 PENGUIN_SESSION_ID）
   penguin session compact --focus "Keep verified API schema; drop exploratory grep logs"

   # 从外部终端按短 ID 指定目标 Session
   penguin session compact 402a2e24 --focus "Preserve failing test names and stack traces"
   ```

   当目标 Session 空闲且存在可压缩轮次时，`penguin session compact` 立即执行压缩（会话为空或刚完成压缩时保持返回 `409` 拒绝）；当该 Session 正在运行 Task 时，服务端会将该次压缩排入当前轮次结束检查点自动执行，而不会以 `409` 报错失败。

### 使用 `show` 与 `--dry-run` 自检与调试

两条无副作用命令为人类与 Agent 闭合了「配置—核验—调试」回路：

1. **`penguin config compaction show`** 打印合并后的生效配置、逐字段来源标注（`(default)`、`(project)`、`(agent)`）、目标模型解析后的阈值、已安装的触发钩子及配置告警：

   ```text
   $ penguin config compaction show --agent-id reviewer --provider google --model-id gemini-3.1-pro
   target: project default_project, agent reviewer
   model: (provider=google, model_id=gemini-3.1-pro)  window=1,048,576  surcharge_tier=200,000
   compaction_threshold: 175,000 tokens (automatic)
   post_turn_threshold:  148,750 tokens (ratio 0.85)

   mode:                     summarize (default)
   max_context_length:       automatic (agent)
   post_turn_ratio:          0.85 (project)
   max_session_turns:        -1 (default)
   max_consecutive_failures: 3 (default)
   prune_tool_outputs:       enabled=true (default), protect_recent_tokens=40,000 (project), strip_old_images=true (project)
   retain_tokens:            32,000 (agent)
   summarize_model:          (provider=anthropic, model_id=claude-haiku-4-5) (project)
   restore_state:            recent_files=true (default), scratchpad_plan=true (default), background_tasks=true (default)
   hooks (enabled):          compaction=[commit-compact/check.mjs], stop=[goal/stop.mjs]
   warnings:                 none
   ```

2. **`penguin session compact --dry-run`** 分别输出**自动检查点判定结论**与**手动 `penguin session compact` 执行方案**，仅在只读、`closed-temp` 且禁网的沙箱限制下运行 `compaction` 钩子，全程零 LLM 调用、零磁盘写入：

   ```text
   $ penguin session compact --dry-run 402a2e24
   session: 402a2e24 (idle, shard _001.jsonl, 18 completed turns, approval=allow-all)
   occupancy: 154,200 / 175,000 tokens (88.1% of compaction_threshold; post_turn_threshold 148,750)
   automatic_checkpoint:
     context:        not_triggered (20,800 tokens remaining)
     post_turn:      would_fire at task_end (154,200 >= 148,750)
     turns:          disabled
     circuit_breaker: ok (0 / 3 consecutive summarize failures)
     compaction_hooks: skipped_by_priority (post_turn already fires; commit-compact read-only check: skip, 14ms)
     stop_hooks:     goal/stop.mjs configured (evaluated at task_end, not executed in dry-run)
     auto_outcome:   prune_tool_outputs saves ~61,400 tokens -> 92,800 <= 111,562 (75% of 148,750) -> skips LLM summary
   manual_compact_plan (mode=summarize):
     retain_tokens:  turns 14..17 kept verbatim (~28,400 / 32,000 tokens)
     summarize:      turns 0..13 (~125,800 tokens, pruned to ~64,400) via (provider=anthropic, model_id=claude-haiku-4-5) [estimate]
     restore_state:  scratchpad PLAN.md (620 tokens), background_tasks=1 (exec_command proc_3)
   ```

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 配置分层继承、宽松读取校验与运行时热加载

1. **逐字段继承与简写规则**：
   - `.project_config.toml` 的 `[compaction]` 与 `agent_state/system_config.yaml` 的 `compaction` 共享同一套字段词表：`mode`、`max_context_length`、`post_turn_ratio`、`max_session_turns`、`max_consecutive_failures`、`prune_tool_outputs`、`retain_tokens`、`summarize_model` 与 `restore_state`（同时 `system_config.yaml` 继续兼容 Agent 级可选 `prompt`、`max_rounds`、`reminder` 与 `handoff_note` 覆盖）。
   - 布尔简写在合并子字段前先行归一化：`prune_tool_outputs = true | false` 归一化为 `{ enabled: true | false }`，`restore_state = true | false` 归一化为 `{ recent_files: b, scratchpad_plan: b, background_tasks: b }`。随后 `prune_tool_outputs`（`enabled`、`protect_recent_tokens`、`strip_old_images`）与 `restore_state`（`recent_files`、`scratchpad_plan`、`background_tasks`）的各子字段分别按「Agent 覆盖项 > Project 默认项 > 内置默认值」独立解析。
   - `max_context_length` 明确区分「继承上层」（`undefined`，通过 `--clear-max-context-length` 或 `PUT` 请求中的 `null` 删除键值）、「显式 `"auto"`」（即便 Project 设了手动正整数也强制采用 [PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md#reference-level-explanation) 模型自动推导）、手动正整数与关闭状态（`-1`，且盘上任何历史 `<= 0` 的整数均作为关闭状态保留而不会当作非法值丢弃）。当 Project 配置了手动 `max_context_length` 时，Agent 设置界面与上下文面板弹窗明确区分「继承 Project」与显式「自动」。
   - `summarize_model` 是原子的 `{ provider, model_id }` `ModelRef` 成对引用：两个非空字符串同时给出，Agent 级覆盖时整体替换该模型对。

2. **存量安装兼容与 `Update kernel` 对齐**：
   - `defaultProjectConfig()` 省略 `[compaction]`，`defaultSystemConfig()` 在新建 Agent 上也省略 `compaction`，使 Project 配置立即生效。
   - 与 [PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md#reference-level-explanation) 的整页匹配规则一致，`kernel_version` 随本设计推进：当存量 Agent 的整个「运行参数」（Runtime）标签页仍完整匹配某个历史默认种子时，执行「更新内核」会显式删除旧版预置的 `compaction` 块；若所有者改过该标签页则整体保留不作改写，需要保留自定义 `prompt` 或 `handoff_note` 的所有者可通过 `penguin config compaction set --agent-id <id> --clear-<field>` 单独清除标量覆盖。

3. **写入严格校验与宽松无副作用读取**：
   - **写入路径（`penguin config compaction set` 与 HTTP 配置接口）**：前置校验字段类型、数值区间（`post_turn_ratio` 为 `[0.5, 1.0)` 内有限数值、`max_context_length` 为 `"auto"` 或正整数或 `-1`、`max_session_turns` 为正整数或 `-1`、`max_consecutive_failures` 为 `>= 1` 的整数、`protect_recent_tokens` 与 `retain_tokens` 为 `>= 0` 的整数、`summarize_model` 成对提供）及未知键，不合法时返回 `HTTP 400` 或退出码 `1`，不写入文件。
   - **读取路径（运行时加载器、`show` 与 `--dry-run`）**：对 `[compaction]` 与 `compaction` 按字段宽松解析，未知键、改名键或废弃键仅输出诊断告警并忽略而绝不中断加载，保留盘上历史 `max_context_length <= 0` 的关闭语义，并对越界标量类型安全钳制或回退同时附带告警。只读检查路径（`show` 与 `--dry-run`）采用纯无副作用解析，绝不触发 `.project_config.toml` 的读取回写迁移，也绝不暴露任何 `api_key`。

4. **跨双层文件的运行时热加载**：
   - 在每次请求结束检查点与手动压缩入口处，只要 `.project_config.toml`、`agent_state/system_config.yaml` 或当前活跃 `(provider, model_id)` 条目（`context_window` 与 `pricing` 结构）发生变化，Session 即刷新生效策略；若并发手工编辑在盘上留下 TOML 或 YAML 语法错误，Session 仅记录一条告警并沿用上一次合法策略。

### 触发评估顺序、熔断器与钩子执行契约

在每次已完成的常规主会话请求结束（且当轮工具调用全部收尾）后，只要当前上下文满足 `sessionTurns >= 1`，触发器按优先级顺序评估：

1. **排队中的按需压缩（`reason: "manual"`）**：运行中 Task 期间通过 `penguin session compact` 排入的待执行请求最先触发，并携带其 `focus`。
2. **硬性上下文阈值（`reason: "context"`）**：开启按长度压缩且 `lastRequestTotal >= compaction_threshold`。
3. **回合后软阈值（`reason: "context"`）**：**仅在**自然 Task 边界（当轮发出零个 `tool_call`、转向队列为空且待投递后台通知数为零）评估；配置了 `post_turn_ratio`、开启按长度压缩且 `lastRequestTotal >= max(1, floor(compaction_threshold * post_turn_ratio))` 时触发。轮换期间到达的转向消息或后台通知会在新分片开启时立即排空并继续执行该 Task。
4. **轮数阈值（`reason: "turns"`）**：`max_session_turns > 0` 且 `sessionTurns >= max_session_turns`。
5. **自定义 `compaction` 触发钩子（`reason: "hook"`）**：仅当前述 1–4 均未触发、`hooks.enabled` 不为 `false` 且当前并非子 Agent 会话（同时满足 `subagentDepth === 0` 且 `session_meta.source !== "subagent"`，确保恢复后的子会话同样排除）时调用：
   - `agent_state/hooks/<pkg>/hooks.json` 中已安装的 `compaction` 脚本条目经由 `runHookScript` 在当前 Session 生效的[沙箱](./PRFC-0009-sandbox.zh.md#reference-level-explanation) `SpawnConfiner` 与清单 `timeout`（默认 `60s`；SDK 嵌入方亦可通过 `SessionConfig.hooks.compaction` 注册宿主回调）下以子进程运行，`stdin` 传入 `{ hook: "compaction", session_id, trace_path, scratchpad_dir, phase: "turn_end" | "task_end", context_tokens, compaction_threshold, context_window, session_turns }`。
   - 空标准输出、`{}` 或 `{ decision: "skip" }` 不写任何 Trace 事件。首个返回的 `{ decision: "compact", focus?, reason?, output? }` 写出一条 `hook` 事件（`hook: "compaction"`、`decision: "compact"`），并以 `reason: "hook"` 及归一化 `focus`（`<= 4,000` 个 UTF-16 代码单元；`discard` 模式下忽略）启动压缩。非零退出码、非法 JSON、沙箱拒绝或超时均记录为失败 `hook` 事件并继续运行 Session。
6. **`stop` 钩子 `compact` 组合（`reason: "hook"`）**：Task 结束时，`stop` 钩子 `stdin` 同步补充 `scratchpad_dir`、`context_tokens`、`compaction_threshold`、`context_window` 与 `session_turns`，`StopHookResult` 支持可选 `compact?: boolean` 与 `compact_focus?: string`。当 `stop` 钩子在 `sessionTurns >= 1`（且无用户中断）时返回 `compact: true`，Session 在记录完 `stop` 钩子事件后先完成压缩，**再**将获胜 `continue` 提示送入新轮换上下文。
7. **`discard` 任务边界规则、零轮防死循环门控与双计数器熔断器**：
   - 只要解析后的 `mode` 为 `"discard"`，**所有**触发器（含 `turns`、排队中的 `penguin session compact` 以及 `compaction` 钩子）一律推迟至自然 Task 边界（零工具调用、转向队列为空且待投递后台通知数为零）再轮换，绝不在任务中途清空活跃任务。
   - 当前打开分片 `sessionTurns === 0` 时，`compaction` 钩子与 `stop` 钩子的 `compact: true` 均不能触发压缩，杜绝连续钩子轮换死循环。
   - **AMSP 封闭词表增量说明**：遵循 [PRFC-0018](./PRFC-0018-amsp.zh.md#reference-level-explanation)，`HookPayload.hook` 新增 `"compaction"`、`HookDecision` 新增 `"compact"`、`CompactionReason` 新增 `"hook"`，`request_begin` 为隔离辅助模型或溢出重试压缩请求新增可选 `provider?: string`、`model_id?: string` 与 `isolated?: true`（在向 Trace 写入隔离尝试的任何提示词记录之前先持久化 `request_begin(isolated: true)`，确保中途崩溃绝不会将未打标的隔离提示词遗留为待发用户输入）。无状态渲染器需要 `compaction_begin` / `compaction_end` 上的 `"hook"`（`"context"`、`"turns"` 与会重置熔断器的 `"manual"` 均不适用），而 `resumeTrace` 需要 `isolated: true` 区分在活跃模型自身 `(provider, model_id)` 上运行但从未提交进主客户端历史的隔离重试请求。
   - **双计数器熔断器（`max_consecutive_failures`，默认 `3`）**：自动触发（`"context"`、`"turns"` 或 `"hook"`）下连续发生的**摘要**失败累加摘要失败计数（即便当次轮换依靠交接说明成功完成了 `compaction_end` 亦计入失败）；达到 `max_consecutive_failures` 后，后续自动压缩跳过 LLM 摘要并改走确定性裁剪与交接兜底，直至**摘要本身成功**、被接受的手动 `/compact` 启动、`session_update` 切换模型或生效压缩策略变更时重置。与此同时，连续 `compaction_end(status: "fatal")` 打开新上下文失败累加独立致命轮换计数以暂停当前上下文内的自动触发，仅在**轮换成功完成（`compaction_end(status: "completed")`）**、被接受的手动 `/compact` 启动、`session_update` 或策略变更时重置。

### 固定压缩管线、提示词缓存保护与 Trace 格式独立性

下文列出的引擎内部启发式参数（如 `75%` 裁剪后上限、`200` Token 最小裁剪体积、`5` 个文件 / `25K` Token 恢复上限及 `20%` 溢出裁剪步长）均为 PenguinHarness 可跨版本调优的内部默认值，不冻结在配置结构或 Trace 恢复契约中。当关闭中的上下文（`_001.jsonl`）运行压缩时，其活跃轮次序列同时包含 `_001.jsonl` 打开时继承的结转轮次与 `_001.jsonl` 上已提交的全部实时请求跨度：

1. **第一阶段——前置尾部配平（`retain_tokens`）与确定性工具输出裁剪（`prune_tool_outputs`）**：
   - 活跃历史按完整的工具闭合轮次 `T_k = (T_k.user_inputs, T_k.assistant, T_k.tool_outputs)` 归组，保持 `tool_call` 与 `tool_call_output` 一对一配对。当即将运行第二阶段摘要、`retain_tokens > 0` 且目标 `LLMInterface` 支持历史预设（`setHistory`）时，引擎**先行**选出同时满足 `retain_tokens` 与目标压缩后容量预算的最新完整轮次后缀 `retained_tail`，确保 `retained_tail` 既不会被第一阶段裁剪，也不会在第二阶段仅对 `evicted_prefix` 生成摘要之后被后续阶段丢弃（目标客户端不支持 `setHistory` 时 `retained_tail` 置空；短对话执行手动 `/compact` 时至少将最早一轮划入 `evicted_prefix`，保证手动 `/compact` 始终向前推进）。
   - 当 `prune_tool_outputs.enabled` 为 `true`（默认）时，引擎保护最新的 `max(protect_recent_tokens, tokens(retained_tail))`（`protect_recent_tokens` 默认 `40,000`），并在内存中将更早且超过最小体积门槛（默认 `200` Token）的 `tool_call_output` 正文——以及同一连续只读周期内被同一规范路径**后续未截断**的 `read_file` 逐字节完整覆盖的较早读取输出——替换为 `[pruned tool output: <tool_name> <target_summary> (<chars> chars); see <trace_path>]`（开启 `strip_old_images` 时同步将保护窗口外的历史图片替换为文本说明）。
   - **零 LLM 跳过规则**：在 `mode: "summarize"` 的自动压力触发（`reason: "context"`，或未带自定义 `focus` 的 `reason: "hook"`，不含模型切换）下，若开启按长度压缩（`active_trigger > 0`，回合后软触发取 `floor(compaction_threshold * post_turn_ratio)`，其余取 `compaction_threshold`）、目标客户端支持 `setHistory`，且确定性裁剪使完整预计上下文（`base_tokens + opening + pruned_turns + pending_inputs`）落入裁剪后迟滞预算以内（默认 `<= floor(0.75 * active_trigger)` 且 `< window_ceiling`），引擎**直接跳过第二阶段**，携带全部裁剪后轮次进入第三阶段。

2. **第二阶段——摘要生成（`summarize_model`）与模型切换契约保持**：
   - **压缩式模型切换（[PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation)）**：会话内压缩式切换（`"compact"` 模式下的 `switchModel`，或回退至 `"compact"` 的 `"auto"`）完整保持 [PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation) 契约：显式 `"compact"` 切换即便在 Agent 策略为 `mode: "discard"` 时仍在可达的原模型热前缀上生成摘要（忽略 `summarize_model` 与第一阶段零 LLM 跳过），保持用户取消语义，仅当原模型不可达或在关闭按长度压缩且 `mode: "discard"`（或未配置压缩）下由 `"auto"` 回退时才采用确定性 `[model_switch_from]` 交接，在目标客户端不支持 `setHistory` 时将 `retained_tail` 置空，并严格按**经校验的目标模型**阈值与可用窗口上限配平 `retained_tail`、`restore_state` 与开篇载荷。
   - **同模型摘要**：省略 `summarize_model` 时，摘要在活跃客户端上带内运行且不改动已提交历史前缀（待发工具输出折叠在压缩提示词之前）。显式配置 `summarize_model` 时，引擎在 `.project_config.toml` `[[models]]` 中查找 `{ provider, model_id }`，将 `[prior_opening_if_any, ...pruned_evicted_prefix]`（保留前序分片开篇摘要中的既有结论以跨多次轮换传递）经由 [PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation) 投影至隔离客户端执行单轮摘要（`max_rounds: 0`，`request_begin` 标注 `{ provider, model_id, isolated: true }` 以准确归属计费且不发出 `session_update`）；若所配 `summarize_model` 在 `[[models]]` 中缺失、无凭据或调用失败，引擎记录并展示告警，同时回退至 Session 活跃模型（仍失败则走交接说明）。
   - **溢出恢复与分析草稿剥离**：仅当摘要尝试因供应商明确指示提示词/上下文超长而失败（如 HTTP `413` 或完成标准图片替换重试后的上下文长度拒绝，绝不对参数或 Schema 错误重试）时，引擎才在隔离客户端（`isolated: true`）上从 `evicted_prefix` 头部按完整轮次有界裁剪重试，仍失败则回退至交接说明。提取摘要前自动剥离 `[summary]…[/summary]` 外部的顶层 `<analysis>…</analysis>` 与 `[analysis]…[/analysis]` 块。

3. **第三阶段——经授权且受限的工作状态恢复（`restore_state`）**：
   - 已启用子章节（`recent_files`、`scratchpad_plan`、`background_tasks`）组装进 `[context_summary]`（或 `[model_switch_from]`）内部：
     - `recent_files` 与 `scratchpad_plan` **仅在当前 Session 生效审批模式与工具策略允许免交互静默读取文件时**（例如 `read_file` 已启用的 `allow-all` 或 `read-only` 模式——在 `deny-all` 与需逐次确认的 `always-ask` 下跳过磁盘重读）执行，且必须通过受限文件能力在已打开目标上原子校验常规 UTF-8 文本文件身份、规范工作区或暂存区根目录包含关系、已配置[沙箱](./PRFC-0009-sandbox.zh.md#reference-level-explanation) `maskPaths`，并按不区分大小写规则排除 `.project_config.toml`、`.vault.toml`、`agent_state` 与 `.env*`（凡无法建立免交互授权或原子包含校验的条目，或最新片段已完整包含在结转轮次中的文件，一律静默省略）。
     - `background_tasks`：快照当前正在运行且本 Session 可直接寻址的后台 `exec_command` 进程与直接子级 `run_subagent` 会话。

4. **第四阶段——目标容量封顶与持久化 Trace 格式独立性**：
   - 设开启按长度压缩时 `window_ceiling` 为 `W` 减去[压缩预留](./PRFC-0045-model-compaction-threshold.zh.md#reference-level-explanation)，关闭按长度压缩时为 `W` 减去输出安全余量与最小输出 Token 下限（与 [PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation) 一致；关闭按长度压缩且未声明可用窗口时不设有限上限），并设开启按长度压缩时 `target_ceiling = min(window_ceiling, active_trigger - 1)`、关闭时 `target_ceiling = window_ceiling`。预计首轮载荷受限于 `<= target_ceiling`（在固定基础提示词加用户输入允许时尽力收敛至引擎软目标），超出时优先裁剪可选 `restore_state` 章节、最后裁剪摘要或交接正文（若闭合后至第 `1` 轮发出前新增输入迫使裁剪已选定的结转轮次，则在 `[context_summary]` 内替换为有界轮次摘录）。每当不可淘汰的必选载荷（`base_tokens + minimal_opening + user_input`）超出 `active_trigger - 1`（例如过低的手动阈值，或低于 `window_ceiling` 的加价分档自动阈值）但仍满足 `<= window_ceiling` 时，轮换在 `window_ceiling` 内继续推进并启用防空转门控（no-reclaim guard），在完成一次新请求前抑制首轮重复触发。
   - **持久化闭合提交、模型来源安全与 Trace 格式独立性**：
     - `_001.jsonl` 上此前已写入的记录绝不改写；在 `[compaction_begin .. compaction_end]` 跨度内，任何 `isolated: true` 压缩尝试（含其提示词与回复）仅贡献 `token_usage` 与诊断信息，若跨度在闭合前中止绝不并入主对话历史或待发输入；且在 `compaction_end(status: "completed")` 提交前，组装完成的 `sender: "harness"` `[context_summary]`（或 `[model_switch_from]`）开篇以及已选定的结转 `model_msg` 轮次（含物化后的裁剪占位符）均记录在 `_001.jsonl` 的闭合压缩跨度内，因此即便在新分片仍处于延迟创建（`pendingTraceRotation`）阶段发生重启或配置修改，恢复逻辑也能精确还原开篇与结转轮次而绝不丢失摘要有意跳过的保留轮次。
     - 当 `_002.jsonl` 在首次写入时通过临时文件写入加原子重命名落盘时，仅记录标准 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 记录：`session_meta`、打开器事件、`[context_summary]` / `[model_switch_from]` 开篇、任何结转的 `model_msg` 轮次（被裁剪的 `tool_call_output` 占位符已物化为普通文本，紧随开篇之后且位于 `_002.jsonl` 首个实时 `task_begin` 或新轮次输入之前），以及随后的实时轮次。结转轮次在存在 [PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation) 来源账本时保留逐轮模型来源，在缺乏来源元数据的单分片独立导入重放时自动剥离未经验证的异源 `fidelity` 与不透明推理载荷；结转轮次不计入 `_002.jsonl` 的 `sessionTurns`（完成首个实时请求前保持为 `0`），但完整参与后续 `_002 -> _003` 的再次压缩。
     - 多分片历史消息与分页读取器**仅当分片 `k` 上结转的开篇前 `model_msg` 其源记录已存在于当前拼接转录的更早分片中时**才跳过重复渲染（从而为分页与会话分支完整保留前序分片的原始 `tracePosition` 游标，在缺失更早分片的局部导入中仍正常展示结转轮次，且始终保留压缩横幅与轮换后的新用户输入可见）。

### CLI、HTTP 预览接口与干跑诊断契约

- **`penguin config compaction`（`cli.config`）**：
  - `--project-id <id>` 按「显式参数 > `PENGUIN_PROJECT_ID` > `default_project`」解析，且除非显式传入 `--agent-id <id>` 否则始终作用于 `.project_config.toml` 的 `[compaction]`。当存在可达服务端连接（`--server`、`PENGUIN_API_URL` 或本地 `server.lock`）时，`set`、`reset` 与 `show` 经由服务端作用域限定的压缩配置路由执行（完整保留无关 TOML/YAML 内容并在 `Workspace Write` 沙箱内正常工作）；离线时，`set`/`reset` 直接更新 `--root` 下本地文件，`show` 则以无回写副作用的纯只读方式解析。
  - 模型引用在 `set` 上统一使用 `--summarize-provider <group> --summarize-model-id <id>`，在 `show` 上统一使用 `--provider <group> --model-id <id>`（绝不拼接 `<provider>/<id>`）。

- **`penguin session compact` 与 HTTP 接口**：
  - `penguin session compact [session_id] [--focus <text>] [--dry-run] [--project-id <id>] [--agent-id <id>] [--json] [--server <url>]`：优先取显式 `session_id`，否则取 `PENGUIN_SESSION_ID`，仍未设置时取该 Agent 最近活跃 Session。
  - `POST /api/sessions/:sessionId/compact`：接受 `{ focus?: string, whenBusy?: "reject" | "queue" }`（Web App `/compact` 默认为 `"reject"`，`penguin session compact` 使用 `"queue"`）。空闲时执行既有 `compactability()` 校验——不可压缩时返回 `409`（`nothing_to_compact`、`already_compacted` 或 `compaction_not_configured`），启动成功返回 `202 { sessionId, queued: false }`。当 Task 正在运行且 `whenBusy === "queue"` 时返回 `202 { sessionId, queued: true }`（覆盖此前排队的 `focus`）；若该运行中 Task 在抵达有效轮次检查点前中止或结束，排队中的压缩请求同步取消，绝不遗留到后续无关 Task。超长 `focus`（`> 4,000` 字符）或在 `mode: "discard"` 下传入非空 `focus` 返回 `400 invalid_request`。
  - `POST /api/sessions/:sessionId/compact/preview`（`penguin session compact --dry-run`）：以无回写副作用方式读取 Project 与 Agent 配置，同时输出**自动检查点判定结论**与**手动 `compact` 执行方案**（涉及 LLM 摘要体积处标注 `[estimate]`），**仅当宿主具备 `read-only`、`closed-temp` 且禁网的[沙箱](./PRFC-0009-sandbox.zh.md#reference-level-explanation)限制器配置时**才向已安装 `compaction` 钩子脚本传入 `"dry_run": true` 运行检查且不写 Trace 事件（缺少该沙箱能力时报告 `not_executed (read-only closed-temp sandbox unavailable)`，`stop` 钩子仅作静态列举而不执行），并在零 LLM 调用、零磁盘写入下返回 `200 OK`。

### 边界情况

- **子 Agent 会话（Child subagent Sessions）**：子会话（`subagentDepth > 0` 或 `session_meta.source === "subagent"`）继承解析后的 Project/Agent 压缩策略以支撑长工具循环，在实时运行、恢复与 `--dry-run` 中均不运行任何钩子（`compaction` 或 `stop`），且其子 Trace 与父会话的 `retain_tokens` 和 `prune_tool_outputs` 严格隔离。
- **被上游拒绝的常规请求（`error_code: "rejected"`）**：当已完成至少 `1` 轮的上下文在完成图片替换重试后仍被拒绝（且当次运行内拒绝交接未满 `3` 次）时，若开启了 `prune_tool_outputs` 且确定性裁剪能将预计载荷降至裁剪后窗口预算以内并回收至少 `reserve(W)` Token，则轮换时零 LLM 调用保留裁剪后的轮次、拒绝交接说明与经授权的 `restore_state`；否则回退至现有的拒绝交接说明加受限 `restore_state`（同时覆盖 `discard`，防止任务中途因窗口拒绝而丢失上下文）。
- **`restore_state` 遇到未授权、缺失、符号链接或机密文件**：处于 `deny-all` 或 `always-ask` 下的会话、已删除文件、目录、二进制或非 UTF-8 文件、未通过原子包含校验或命中 `.project_config.toml` / `.vault.toml` 的符号链接与硬链接别名、`.env*` 文件以及命中 `maskPaths` 的路径均静默跳过，绝不导致压缩或 `--dry-run` 失败。

## Invariants
[invariants]: #invariants

### 压缩策略按字段从 Agent 到 Project 再到默认值逐层解析

> 无论 Project 或 Agent 配置如何修改或留空，每个 Session 始终按字段依次从该 Agent 的 [Agent State](./PRFC-0015-agent-state.zh.md#guide-level-explanation) 覆盖项、Project 配置默认项与感知模型的内置默认值中解析每一项[压缩策略](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)。

逐字段解析让 Project 只需配置一次共享默认策略，单个专项 Agent 即可按需覆盖其中一个字段而无需重复声明其余项。

如果整块替换而非按字段合并，或者在新建 Agent 上预写遮蔽 Project 配置的标量默认值，Project 级压缩配置就会失效。

### Session Trace 与压缩配置版本保持格式独立

> 无论某次分片轮换由何种[压缩策略](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)产生，也无论 PenguinHarness 在版本演进中如何调整内部压缩管线，已关闭 Trace 分片上此前写入的记录始终逐字节保持不变，且轮换后的新分片仅记录无需读取历史配置结构即可恢复的标准 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 记录。

前序分片以追加方式关闭并在闭合压缩跨度内保存已提交的开篇，轮换后的分片直接将开篇摘要、恢复状态与结转原文轮次物化为标准 AMSP 记录，不在盘上保存配置 AST 或自定义跨分片切片指针语法。

一旦将 Session 恢复耦合到特定版本的管线结构或对未知配置键直接报错，升级 PenguinHarness 就会导致存量旧 Session 无法恢复运行。

### 常规轮次在触发器触发前绝不改动可缓存前缀

> 只要 Session 在未达到生效压缩触发线的常规轮次内运行，[确定性工具输出裁剪](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)绝不改写当前已打开上下文中任何已提交的请求前缀。

工具输出裁剪仅在内置触发器、CLI、钩子或溢出恢复实际触发分片轮换时执行，带内摘要也直接在未改动的活跃前缀之上追加提示词。

若在每一轮请求前都改写历史工具输出，就会令上下文窗口的上游提示词缓存前缀逐轮失效，成倍放大输入 Token 成本。

### 已安装触发钩子脚本保持沙箱受限、非致命且有界防环

> 无论已安装的[压缩触发钩子](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)脚本如何编写或因何失败，它始终在当前 Session 的[沙箱](./PRFC-0009-sandbox.zh.md#reference-level-explanation)策略下以独立子进程运行，钩子报错绝不终止活跃 Session，且绝不能在已完成轮数为零的新轮换上下文上再次触发压缩。

受 Session 限制器与超时保护的子进程执行将任意用户脚本隔离在核心引擎进程之外，失败钩子记录审计 `hook` 事件后按无意见降级，只读干跑预览在缺少 `read-only`、`closed-temp` 且禁网沙箱时拒绝执行钩子脚本，零轮门控则阻断连续轮换死循环。

若在进程内加载用户触发脚本，或允许钩子在零轮分片上重复触发，有缺陷的脚本就可能绕过沙箱隔离、弄崩服务端或令 Session 陷入无限压缩。

### 工作状态恢复严格服从免交互授权、目录边界与机密排除规则

> 无论历史工具调用或 Session 暂存区中出现何种路径，[工作状态恢复](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)仅读取获准免交互访问且严格位于受许工作区或暂存区根目录内部的常规文本文件，并强制执行[沙箱](./PRFC-0009-sandbox.zh.md#reference-level-explanation)掩码路径与机密存储排除规则。

状态恢复在需要逐次交互确认或工具访问被拒绝时跳过静默磁盘重读，通过受限文件能力校验规范目录包含关系与文件身份，并排除 `.project_config.toml`、`.vault.toml`、`agent_state` 与 `.env*` 文件。

若在压缩恢复阶段跳过授权检查、目录边界或机密排除，未获授权的宿主机文件或凭据就可能泄漏进 Trace 分片与上游模型提示词中。

## Drawbacks
[drawbacks]: #drawbacks

- 同时从 `.project_config.toml` 与 `agent_state/system_config.yaml` 解析压缩设置增加了双层合并与来源展示逻辑（`penguin config compaction show`），不过 `thinking_level` 已在代码库中建立了完全一致的 Project 到 Agent 回退模式。

- 将结转的原文轮次（`retain_tokens` 或零 LLM 裁剪保留历史）写入轮换后的新分片，会在分片边界处多保存一份对应的 JSONL 记录，以此换取单文件自包含恢复、零跨分片指针脆弱性以及跨版本升级兼容。

- 在安装了 `compaction` 钩子包的 Agent 上，每个轮次检查点会增加一次受沙箱限制的 Node 子进程启动开销；未安装 `compaction` 钩子包的 Agent 零额外开销。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **由用户编排顺序的 `steps: [...]` YAML 管线 DSL 与跨分片切片指针尾行**。将压缩拆成五种原语组成的 YAML 有序步骤数组并配套自定义跨分片指针语法（`#turns=...[mask=...]`），不仅让人类与 Agent 难以正确编写配置，还阻碍 PenguinHarness 在后续版本演进内部管线顺序，并使 Session 恢复受制于脆弱的跨分片指针语法。

  以扁平声明式策略参数驱动单一的引擎内置管线，用极小的配置表面积覆盖了同等能力（可跳过 LLM 调用的确定性裁剪、尾部原文保留、轻量辅助模型摘要、工作状态恢复与回合后软阈值触发），同时保证了升级兼容性。

- **进程内 JavaScript 压缩插件（如 `dsh` SDK 插件）**。`dsh` 在 TypeScript 层将 `CompactionTrigger` 与 `CompactionEngine` 清晰分离，非常适合作为嵌入式单机 CLI 库；但在 PenguinHarness 支持多会话与按会话操作系统沙箱的服务端架构中，将用户 JavaScript 直接加载进服务端进程会绕过沙箱边界。

  保留 `dsh`「触发与执行分离」的思想，将其承载在 PenguinHarness 既有的受沙箱 `hooks.json` 子进程契约（`compaction` 与 `stop` 钩子）和 `penguin session compact` 之上，即可安全地支持任意自定义触发器。

- **每轮请求前都在内存中裁剪旧工具输出**。每轮改写第 `N - 10` 轮的输出会导致此后每一轮请求的提示词缓存前缀全部失效。

  将确定性裁剪推迟到压缩触发器实际触发时执行，既能在常规轮次保持可缓存请求前缀稳定，又能在确定性裁剪将预计占用降至裁剪后预算以内时省去整次 LLM 摘要调用。

- **在 Session 内让 `penguin config compaction` 的 `--agent-id` 默认回退到 `PENGUIN_AGENT_ID`**。服务端驱动的 Session 工具环境始终注入了 `PENGUIN_AGENT_ID`；若隐式回退到该变量，Agent 执行 `penguin config compaction set` 时就会悄悄只改自身而无法配置其所在的 Project（`PENGUIN_PROJECT_ID`）。

  继承 `PENGUIN_PROJECT_ID` 同时保持 `--agent-id` 显式指定，能够无歧义地定位调用方所在 Project，并与 `penguin config model` 保持一致。

## Prior art
[prior-art]: #prior-art

- **`dsh`（`@deepseek-ai/dsh-compaction`、`@deepseek-ai/dsh-compaction-basic`、`@deepseek-ai/dsh-compaction-tool-result-pruner`）** 将 `CompactionTrigger`（何时触发：容量压力、上下文溢出、手动 `/compact`）与 `CompactionEngine`（如何压缩）清晰解耦，在发起 LLM 摘要前先运行确定性工具结果裁剪——只要裁剪后容量回到阈值以下即直接跳过 LLM 调用——并提供 `--dump-config` 查看合并后的生效配置。

  本 RFC 将这三项核心设计适配到了 PenguinHarness 的 Project/Agent 双层配置、沙箱子进程钩子、提示词缓存不变量与 AMSP Trace 分片架构中。

- **Claude Code** 在压缩后恢复近期文件及计划/任务状态，从摘要中剥离 `<analysis>` 草稿块，通过 JSON 标准输入输出运行命令钩子，并用熔断器限制连续异常重试。

- **OpenAI Codex CLI** 支持主动式回合后压缩阈值（对应本文 `post_turn_ratio`），并在压缩请求遭遇上下文长度拒绝时从头部逐步裁剪最旧轮次重试。

- **`pi` coding agent** 按可配置的 Token 预算原样保留近期完整轮次（`keepRecentTokens`，对应本文 `retain_tokens`），仅对其余前缀生成摘要，并支持 `/compact [focus]` 定向指令。

- **SWE-agent、OpenHands、JetBrains Research（"The Complexity Trap"，NeurIPS 2025 Workshop）与 ACON（Kang et al., 2025）** 证明了在兼顾提示词缓存的前提下，工具观测裁剪与重复文件读取去重无需模型调用延迟即可回收编程 Agent 窗口的大部分空间，且轻量辅助模型（`summarize_model`）能以更低成本生成高质量的结构化状态检查点。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

无。

## Future possibilities
[future-possibilities]: #future-possibilities

- **Web App Project 与 Agent 压缩配置界面**：在 Project 设置页直接提供 `[compaction]` 默认项编辑控件，在 Agent 设置页展示覆盖来源标签，并在对话上下文面板中提供一键干跑预览。

- **按模型的压缩策略覆盖**：扩展 [PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md#future-possibilities)，允许特定 `[[models]]` 条目在阈值之外单独定制 `post_turn_ratio` 或 `retain_tokens`。

- **供应商原生压缩端点**：在不改变 `[compaction]` 配置结构与 Trace 不变量的前提下，将上游服务端原生压缩接口作为第二阶段的底层传输优化接入。

---

## Changes

### v1.0.0

- 初始版本。
