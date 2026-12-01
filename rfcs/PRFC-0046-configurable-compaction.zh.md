# PRFC-0046 可配置的压缩管线

[English](PRFC-0046-configurable-compaction.md)

- Feature Name: `configurable-compaction`
- Start Date: 2026-12-01
- 相关：[PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md)「按模型自动推导的压缩阈值」、[PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md)「会话内可选无损模型切换」、[PRFC-0018](./PRFC-0018-amsp.zh.md)「AMSP 与 Agent API」、[PRFC-0009](./PRFC-0009-sandbox.zh.md)「Agent 沙箱」

## Summary
[summary]: #summary

本 RFC 让每个 Agent 可以在 `agent_state/system_config.yaml` 中通过一组精简且经静态校验的内置管线原语自定义上下文压缩行为，而不引入压缩插件机制。

Agent 的 `compaction` 配置块完整保留现有的扁平字段；省略 `steps` 时直接编译为默认管线，盘上已有 Agent 无需任何迁移。

配置 `steps` 后，分片轮换按声明顺序执行从五种正交内置原语中选出的步骤：`mask_observations`、`keep_tail`、`summarize`、`restore_state` 与 `handoff_fallback`，并支持可选的冷缓存回合前微压缩规则（`pre_turn`）以及两项触发与防护配置（`post_turn_ratio` 与 `max_consecutive_failures`）。

为了在跨分片轮换时携带近期交互，同时不向新 Trace 分片复制历史 `model_msg` 记录、不在 Web App 中渲染重复对话气泡，`keep_tail` 会在新分片由引擎生成的开篇消息内记录经校验的跨分片保留切片指针，实时轮换、Session 恢复与上下文构成拆解读取器均从不可变的前序分片物化该切片。

仅凭这五种内置原语，用 5 到 27 行 YAML 即可表达保护缓存前缀的摘要加工作状态恢复、回合后软阈值主动压缩、滑动窗口尾部保留、零 LLM 调用的工具观测掩码、轻量辅助模型状态检查点以及干净窗口重置。

## Motivation
[motivation]: #motivation

### 单一固定的压缩流程无法适配所有 Agent 负载

目前，所有 Agent 只能在两种硬编码压缩行为之间二选一：`mode: summarize` 将整段关闭中的上下文压缩为文字摘要并丢弃全部原始轮次，`mode: discard` 在 Task 边界直接清空历史。

不同类型的 Agent 负载在这一二元选择的两端各自受限：

- **交互式编程 Agent** 在 `summarize` 把最近几轮也替换成散文摘要后，会丢失精确行号、刚刚产生的编译诊断、当前打开的文件视图以及后台运行进程的状态。

  压缩刚结束，模型往往需要额外消耗几轮重新读取几秒前刚改过的文件，或者重复启动仍在运行的开发服务器与子 Agent。

- **高吞吐工具循环与评测型 Agent** 的上下文窗口大半被已被后续读取覆盖的旧文件视图与冗长命令日志占据，模型自身的推理文本反而很短。

  当掩码陈旧工具输出并保留最近 40K Token 的窗口无需任何模型调用就能回收绝大部分窗口空间时，每次轮换都付出一次 LLM 摘要的延迟与输出 Token 并不必要。

- **长多轮交互 Session** 常常在某个 Task 结束时停在[压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)的 88%，随后在用户下一条请求执行到第三次工具调用时撞上任务中途压缩。

  若能在前一个 Task 边界提前完成压缩，新请求就能从干净窗口起步，不会打断工具执行链。

- **成本敏感的后台 Agent** 在旗舰模型上运行时，可能更倾向于改用快速的辅助模型写入结构化检查点，或在压缩请求遭遇上下文溢出时通过裁剪最早的交互单元来恢复，而不是直接退化为简略的 Trace 引用说明。

### 插件不是压缩机制的合适边界

压缩位于 Session 最核心的运行循环内部，直接决定提示词缓存前缀布局、工具调用配对不变量、Trace 分片轮换、会话分支路径重写以及崩溃恢复。

在这一边界开放任意插件代码，会把插件打包分发、沙箱隔离、版本漂移与非确定性重放风险一并带入核心 Session 状态。

纵观主流编程 Agent 框架，表面各异的压缩方案本质上都是同五种基础操作的组合：掩码陈旧工具观测、保留有界原文尾部、执行 LLM 摘要、从已知会话事实恢复工作状态，以及在未生成摘要时执行确定性兜底。

将这五种操作做成 `system_config.yaml` 中经静态校验的内置原语，既能让每个 Agent 用可读的 YAML 自由控制压缩算法，又能把重放一致性、缓存保护与受限访问保证完全留在核心引擎内。

### 直接照搬尾部复制与逐轮裁剪会破坏 PenguinHarness 的核心不变量

其他框架中的两类机制若原样搬入 PenguinHarness，会直接破坏现有不变量：

- **每轮请求都在内存中改写旧工具输出**会导致每轮请求的提示词前缀都发生变化，使上游提示词缓存失效，在 200K 至 1M 窗口上把原本廉价的缓存读取变成全价未缓存输入。

- **把保留的 `model_msg` 记录复制进下一个 Trace 分片**会破坏会话历史渲染与基于消息的上下文容量估算。

  在 PenguinHarness 中，一个 Trace 分片对应一个模型上下文：历史消息视图会按序拼接该 Session 的全部分片（`_001.jsonl`、`_002.jsonl`、……）来渲染对话，而 Session 恢复从最新分片起步。

  如果把 `_001.jsonl` 的保留轮次复制到 `_002.jsonl`，前端界面就会重复渲染用户提问、助手回复与工具卡片，并扭曲基于消息计算的上下文构成拆解；如果完全不留持久化引用，服务端重启后又会丢失保留的尾部轮次。

因此，管线设计必须保护可命中缓存的提示词前缀、保持 Trace 分片零复制，并让 Session 恢复、上下文构成拆解与会话分支保持确定性。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **压缩管线（Compaction pipeline）**：`system_config.yaml` 中 `compaction` 下的有序 `steps` 列表，定义 Trace 分片轮换时如何裁剪历史并构建下一个上下文的开篇输入。

- **观测掩码（Observation masking）**：在内存中将较早且体积较大的 `tool_call_output` 正文（以及可选的历史图片）替换为紧凑的单行占位说明，同时严格保持每个 `tool_call` 与其 `tool_call_output` 一对一配对。

- **淘汰前缀与保留尾部（Evicted prefix and retained tail）**：`keep_tail` 在已闭合的工具调用边界处把关闭中上下文的规范已提交历史切分出的前后两段连续区间。

  未配置 `keep_tail` 时，整段已提交历史都归入淘汰前缀，保留尾部为空。

- **跨分片保留切片指针（Cross-shard slice pointer）**：写入轮换后分片引擎开篇消息末尾的经校验描述行，按工具闭合的已提交轮次区间、来源分片已提交轮次总数及带来源限定的掩码槽位标识记录最多四段不可变前序分片区间。

  实时轮换、Session 恢复与上下文构成拆解读取器都会物化这些分段，不在新分片中复制任何 `model_msg` 行。

- **工作状态恢复（Working-state restoration）**：无需额外 LLM 调用，直接从被淘汰的用户提问、近期工作区文件、Session 暂存区文件以及活跃后台任务中组装受限的确定性章节并写入上下文开篇。

- **冷缓存回合前微压缩（Cold-cache pre-turn pass）**：可选的 `pre_turn.mask_observations` 规则，仅在普通回合首次尝试发请求前评估，且需同时满足空闲分钟数达到所有者选定的空闲过期启发式下限与预计节省 Token 数达到配置门槛。

- **回合后软阈值比例（Post-turn soft ratio）**：可选的 `post_turn_ratio` 比例参数（取值 `[0.50, 1.0]`）；当按长度压缩启用且某个 Task 完成后的用量达到有效[压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)的该比例时，Session 立即在 Task 边界主动压缩，避免下一条请求执行中途触发压缩。

- **压缩熔断器（Compaction circuit breaker）**：`max_consecutive_failures`（默认 `3`），在自动压缩的 `summarize` 连续失败时跳过重复模型调用并改走确定性步骤，同时在打开下一上下文连续致命失败后暂停当前上下文内的自动触发。

### 触发与防护参数

`compaction` 顶层接受四项触发与防护配置：

- `max_context_length`：可选整数，遵循 [PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)。

  省略时使用当前运行模型的自动压缩阈值（在 [PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md#reference-level-explanation) 生效后采用模型自动推导值，在此之前沿用现有默认值）；正整数表示受模型窗口封顶的手动阈值；`-1`（以及盘上历史遗留的 `<= 0` 值）关闭按上下文长度的触发。

- `max_session_turns`：可选整数（默认 `-1`；`<= 0` 关闭按轮数触发），当当前上下文内已完成的普通请求数达到正上限时以 `turns` 原因触发压缩。

- `post_turn_ratio`：可选的 `[0.50, 1.0]` 区间数值，仅在按上下文长度的压缩启用（`effective_threshold > 0`）时生效。

  Task 执行中途的检查点仍按完整阈值（`1.0`）比较；而在 Task 边界检查点（刚完成的回合不含工具调用、转向队列为空且待投递后台通知数为零），只要最近一次已完成的普通主会话请求上报的正数 `token_usage.request.total` 达到 `max(1, floor(post_turn_ratio * effective_threshold))`，即以 `context` 原因触发压缩。

- `max_consecutive_failures`：可选正整数（默认 `3`）。

  限制连续自动压缩失败次数，防止损坏的辅助模型或不可达的上下文打开器使 Session 陷入自动重试死循环。

### 五种内置管线原语

`steps` 中的每一项都是只含单个键的映射，对应五种内置原语之一，并按四个管线阶段有序排列：历史裁剪阶段（`mask_observations` 与 `keep_tail`，两者相对顺序任选）、LLM 摘要阶段（`summarize`）、工作状态组装阶段（`restore_state`）与确定性兜底阶段（`handoff_fallback`）：

1. **`mask_observations`**：将较早且体积较大的 `tool_call_output` 正文替换为紧凑的单行说明（标明工具名、目标路径或命令摘要、原始字符数以及来源 Trace 分片文件名），同时严格保持每个 `tool_call` 与 `tool_call_output` 的一对一配对。

   支持 `keep_recent_calls`（默认 `10`）、`keep_recent_tokens`（默认 `0`）、`min_output_tokens`（默认 `200`，控制文本输出正文掩码与文件读取去重）、`dedupe_file_reads`（默认 `false`，在同一未中断 Task 只读周期内，若后续未截断的文本 `read_file` 完整覆盖较早读取的行区间且重叠行渲染文本逐字节一致，则掩码较早视图）以及 `strip_images`（默认 `false`，不受 `min_output_tokens` 限制地将受保护窗口之外的较早历史用户图片与工具输出图片替换为文本说明）。

   当同时配置必填的 `idle_minutes`（`>= 5`，所有者选定的空闲启发式阈值；若需保护更长留存期的供应商缓存，应设为不低于实际缓存 TTL）与 `min_savings_tokens`（`>= 1`）门控时，也可出现在 `pre_turn` 下。

2. **`keep_tail`**：通过跨分片保留切片指针在分片轮换后保留近期完整的工具闭合轮次，可受 `turns`（最大轮次数）、`max_tokens`（最大估算 Token 数）或两者同时限制。

   两者同时给出时同时生效。

   将 `mask_observations` 放在 `keep_tail` 之前会先掩码陈旧工具输出，使 `keep_tail.max_tokens` 装入更多轮次；将 `keep_tail` 放在 `mask_observations` 之前则先截取原始轮次，再掩码该切片内较早的输出。

3. **`summarize`**：通过一次或多次受控 LLM 请求生成结构化摘要。

   默认情况下（省略 `model`），它在当前活跃上下文的模型客户端上带内运行，复用已冻结的系统提示词与工具列表以保持可命中缓存的前缀字节不变，并支持最多 `max_rounds`（默认 `8`）轮受门控的只读与暂存区（scratchpad）工具调用及 `reminder` 提醒。

   设置 `model: { provider, model_id }` 时，在已配置的辅助模型上带外生成摘要（`max_rounds` 默认为 `0`）。

   设置 `strip_analysis: true` 时，会在提取摘要正文前剥离摘要块外部的 `[analysis]…[/analysis]` 与 `<analysis>…</analysis>` 推理草稿块。

   设置 `overflow_trim_head: true` 时，若摘要调用在完成图片替换重试后仍遇到 `rejected` 拒绝错误，会在独立的临时客户端副本上从淘汰前缀头部丢弃最早的工具闭合轮次并最多重试三次，仍失败再进入兜底步骤。

   在 SDK、HTTP 接口、CLI 与 Web App 输入框中执行手动 `/compact [focus]` 时，会仅针对当次压缩传入调用方的 `focus` 指令，不修改盘上的 `system_config.yaml`。

4. **`restore_state`**：直接向 `[context_summary]`（或有损模型切换的 `[model_switch_from]` 开篇）内组装零 LLM 开销的工作状态章节，使 Web App 将其折叠进压缩横幅而不产生额外对话气泡，且新分片跨轮次的前缀保持固定不变：

   - `recent_user_messages_tokens`：在 Token 预算内按时间正序引用淘汰前缀中的对话式人工提问与人工 `[user_steering]` 指令（`sender` 为 `"user"` 或省略），排除分片头引擎开篇块、框架或父级 Agent 通知以及已保留在 `keep_tail` 中的轮次。

   - `recent_files`（布尔值或 `{ max_files?, max_tokens_per_file?, max_total_tokens? }`）：通过当前 Session 的受限文件能力从磁盘重读最多 `max_files`（默认 `5`）个近期读取或编辑过的工作区文本文件，受 `max_tokens_per_file`（默认 `5000`）与 `max_total_tokens`（默认 `25000`）限制，跳过当前待恢复切片已在 `keep_tail` 中原样提供的文件、禁止一切工具访问的 Session、机密存储及其别名、二进制文件、已配置的掩码路径以及逃逸工作区[沙箱](./PRFC-0009-sandbox.zh.md#reference-level-explanation)边界的路径。

   - `scratchpad_files`（布尔值或 `{ max_plan_tokens?, max_files? }`）：在执行相同授权与规范暂存区边界包含校验的前提下，内联当前 Session 暂存区中的 `PLAN.md`（上限 `max_plan_tokens`，默认 `4000`），并列出最多 `max_files`（默认 `20`）个 `handoff/` 与暂存区下的常规文件及字节大小，免去新上下文盲目列目录。

   - `running_background_tasks`：在压缩时刻快照当前活跃且可由本 Session 直接寻址的后台 `exec_command` 会话（`process_id` 与命令摘要）以及直接子级后台 `run_subagent` 会话（`subagent_id` 与任务摘要），使模型先检查其状态而非重复创建。

5. **`handoff_fallback`**：在省略 `summarize`、触发熔断器跳过或摘要失败时提供确定性开篇（`mode: handoff_note`，可通过 `template` 自定义模板），或在 Task 边界执行干净窗口重置（`mode: discard`，仅作为唯一步骤有效）。

   任何省略了 `handoff_fallback` 的非 `discard` 管线都会在末尾隐式追加 `handoff_fallback: { mode: handoff_note }`。

### 六种压缩策略的 YAML 表达

同一套五种原语可在 `system_config.yaml` 中直接表达六种成熟压缩策略：

#### 1. 保护缓存前缀的摘要、工作状态恢复与冷缓存微压缩（Claude Code 风格）

```yaml
compaction:
  max_consecutive_failures: 3
  pre_turn:
    mask_observations:
      idle_minutes: 6
      min_savings_tokens: 20000
      keep_recent_calls: 8
  steps:
    - summarize:
        strip_analysis: true
        max_rounds: 8
    - restore_state:
        recent_files:
          max_files: 5
          max_tokens_per_file: 5000
          max_total_tokens: 25000
        scratchpad_files: true
        running_background_tasks: true
    - handoff_fallback:
        mode: handoff_note
```

#### 2. 回合后软阈值、头部裁剪摘要与 20K 用户历史恢复（OpenAI Codex 风格）

```yaml
compaction:
  post_turn_ratio: 0.85
  steps:
    - keep_tail:
        max_tokens: 16000
    - summarize:
        strip_analysis: true
        overflow_trim_head: true
        max_rounds: 0
    - restore_state:
        recent_user_messages_tokens: 20000
        running_background_tasks: true
    - handoff_fallback:
        mode: handoff_note
```

#### 3. 前缀摘要配合完整跨分片滑动窗口（`pi` 风格）

```yaml
compaction:
  steps:
    - keep_tail:
        max_tokens: 20000
    - summarize:
        strip_analysis: true
        max_rounds: 3
    - handoff_fallback:
        mode: handoff_note
```

#### 4. 零 LLM 摊销观测掩码与重复文件读取去重（SWE-agent / JetBrains 风格）

```yaml
compaction:
  steps:
    - mask_observations:
        keep_recent_calls: 10
        dedupe_file_reads: true
        strip_images: true
    - keep_tail:
        max_tokens: 40000
    - restore_state:
        recent_files:
          max_files: 5
          max_tokens_per_file: 4000
          max_total_tokens: 20000
        scratchpad_files: true
        running_background_tasks: true
    - handoff_fallback:
        mode: handoff_note
```

#### 5. 轻量辅助模型结构化状态检查点（`ACON` 风格）

```yaml
compaction:
  max_consecutive_failures: 3
  steps:
    - mask_observations:
        keep_recent_calls: 6
        dedupe_file_reads: true
    - keep_tail:
        turns: 6
        max_tokens: 16000
    - summarize:
        model:
          provider: anthropic
          model_id: claude-haiku-4-5
        strip_analysis: true
        prompt: |
          Compress the evicted history into a structured state checkpoint:
          [summary]
          ## Goal and invariants
          ## Verified progress
          ## Failed attempts and error counts (do not repeat)
          ## Active files and next step
          [/summary]
    - restore_state:
        scratchpad_files: true
        running_background_tasks: true
    - handoff_fallback:
        mode: handoff_note
```

#### 6. Task 边界干净窗口重置（`discard`）

```yaml
compaction:
  post_turn_ratio: 0.90
  steps:
    - handoff_fallback:
        mode: discard
```

### 向后兼容与配置共存规则

盘上已有 Agent 无需任何文件迁移。

未配置 `steps` 时，`mode: discard` 编译为上面的单步 `discard` 管线；`mode: summarize`（或省略 `mode`）仅在字段未定义（`undefined`）时回退内置默认值，从而完整保留显式配置的 `max_rounds: 0` 与有意置空（`""`）的字符串语义：

```yaml
compaction:
  steps:
    - summarize:
        prompt: <compaction.prompt if defined, else built-in default>
        max_rounds: <compaction.max_rounds if defined, else 8>
        reminder: <compaction.reminder if defined, else built-in default>
    - handoff_fallback:
        mode: handoff_note
        template: <compaction.handoff_note if defined, else built-in default>
```

既有扁平配置保留原有行为，同时获得本 RFC 引入的三项安全边界：`max_consecutive_failures` 熔断器（默认 `3`）、开篇容量上限控制，以及有效 `max_rounds` 为 `0` 时的单行直接摘要指令。

由于盘上已有 Agent 已预置 `mode: summarize`，在 `mode: summarize` 旁直接添加非 `discard` 的 `steps` 列表可直接生效并以 `steps` 为准；仅当两者语义矛盾（`mode: discard` 搭配非 `discard` 的 `steps`，或 `mode: summarize` 搭配 `discard` 的 `steps` 管线）时校验失败。

通过 Agent 设置接口（`PUT /api/projects/:projectId/agents/:agentId/config`）执行的局部更新严格区分字段省略与 `null` 删除：省略字段保持盘上已存 YAML 键不变；传入 `maxContextLength: null` 删除 `max_context_length`（按 [PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md#reference-level-explanation) 回到自动模式）；传入 `preTurn: null` 或 `postTurnRatio: null` 删除 `pre_turn` 或 `post_turn_ratio`；保存非空 `steps` 列表时移除冗余的顶层 `mode`；随扁平 `mode` 传入 `steps: null` 时移除 `steps` 并切回扁平模式。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 静态校验与运行时热读取

`compaction` 保持在实时生效（Live）运行参数层：Session 在每次评估 `pre_turn` 之前、每次请求后的检查点以及手动 `/compact` 入口处，按文件标识（修改时间戳、字节大小与 inode）以及当前模型条目的 `context_window` 和原始 `pricing` 结构缓存刷新 `system_config.yaml` 中的 `compaction`。

通过 API 或 CLI 保存配置前，以及运行时热读取采纳盘上改动前，静态校验器统一执行以下结构与数值约束：

- 拒绝 `compaction`、`pre_turn`、任意 `steps` 映射、`summarize.model` 或 `restore_state` 子对象中的未知键。

- `steps` 必须是非空序列，元素只能是从 `mask_observations`、`keep_tail`、`summarize`、`restore_state` 与 `handoff_fallback` 中选出的单键映射，且每种原语最多出现一次。

- `steps` 必须满足非递减的四阶段顺序：第一阶段（`mask_observations` 与 `keep_tail`，相对先后不限）、第二阶段（`summarize`）、第三阶段（`restore_state`）与第四阶段（`handoff_fallback`）。

  这从静态层面直接拦截把 `keep_tail` 排在 `summarize` 或 `restore_state` 之后、或把 `handoff_fallback` 排在 `summarize` 之前的错误排列。

- `handoff_fallback: { mode: discard }` 必须作为 `steps` 的唯一元素单独出现。

- 互相矛盾的顶层 `mode` 组合（`mode: discard` 配非 `discard` 的 `steps`，或 `mode: summarize` 配 `discard` 的 `steps`）直接拒绝；已定义的顶层 `prompt`、`reminder` 与 `handoff_note` 在 `summarize` 或 `handoff_fallback` 步骤对应键为 `undefined` 时充当回退值，而已定义的顶层 `max_rounds`（`>= 0` 的整数）仅作用于带内 `summarize`（省略 `model` 时；带外 `summarize.model` 除非在该步骤上显式定义 `max_rounds`，否则默认为 `0`）。

- `keep_tail` 至少需要提供 `turns` 与 `max_tokens` 之一，且 `keep_tail` 上**每一个**已提供的字段都必须是 `>= 1` 的整数。

- `mask_observations` 校验 `keep_recent_calls` 与 `keep_recent_tokens` 为 `>= 0` 的整数、`min_output_tokens` 为 `>= 1` 的整数、`dedupe_file_reads` 与 `strip_images` 为布尔值；在 `pre_turn` 下仅允许 `mask_observations`，且 `idle_minutes`（`>= 5` 的有限数值）与 `min_savings_tokens`（`>= 1` 的整数）均为必填项。

- `summarize` 校验 `max_rounds` 为 `>= 0` 的整数、`strip_analysis` 与 `overflow_trim_head` 为布尔值、`prompt` 与 `reminder` 为字符串，并校验 `summarize.model` 为包含两个非空字符串的 `{ provider, model_id }`。

- `restore_state` 在提供 `recent_user_messages_tokens` 时校验其为 `>= 1` 的整数，校验 `recent_files` 为布尔值或各整数字段 `>= 1` 的 `{ max_files?, max_tokens_per_file?, max_total_tokens? }`，校验 `scratchpad_files` 为布尔值或各整数字段 `>= 1` 的 `{ max_plan_tokens?, max_files? }`，并校验 `running_background_tasks` 为布尔值。

- `post_turn_ratio` 必须是 `[0.50, 1.0]` 内的有限数值，`max_consecutive_failures` 必须是 `>= 1` 的整数。

通过 Agent 配置 API 或 CLI 保存不合法配置时返回 HTTP `400` 及具体校验原因。

若在 Session 运行期间手工将盘上的 `system_config.yaml` 编辑为不合法形态，运行时热读取会拒绝该更新、打印一条告警日志，并继续沿用上一次合法的已编译管线而不中断当前运行。

### 规范轮次物化与顺序管线执行

实时执行与 Trace 恢复对任意分片（`<session_id>_<index>.jsonl`，匹配 `^(.+)_(\d{3,})\.jsonl$` 并按数值比较 `<index>`）共享同一套规范轮次物化算法：

- 重放分片内严格位于任何已完成闭合 `compaction_begin` 之前的主会话记录（无 `origin`）时，沿 `session_meta` 与未压缩 `session_update` 记录跟踪活跃 `(provider, model_id)` 时间线（[PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation)），丢弃未提交的请求尝试（保留 `image_rejected` 输入替换），排除隔离压缩流量（归属于隔离压缩尝试的全部提示词、提醒、`request_begin.isolated: true`、助手输出与工具输出），将分片头引擎开篇块（`prior_opening`：`sender: "harness"` 开篇——从中一次性提取并可逆解码任何自包含的 `[Carried user request]` 区块放入 `carried_user_inputs`，使其在 `T_0` 提交前归入待发 `carryOver`、在 `T_0` 提交后直接构成规范 `T_0.user_inputs` 的前导项——或分片首个 `request_begin` 之前旧版无 `sender` 的 `[context_summary]` / `<context_summary>` 与同 Session `[model_switch_from]`，后者仅用于界面展示、`prior_opening` 文本与分支路径重写，在缺乏 `sender: "harness"` 或匹配受信任闭合检查点时绝不授予切片指针解析权限）分离为独立的规范开篇组件而不将 `prior_opening` 混入第 `0` 轮对话用户输入，并仅记录已持久化到 Trace 的对话项（请求提交后排除仅存在于内存中的临时 `[turn_retried]` 或 `[turn_aborted]` 提示）。

- 每一次已提交请求 `k = 0, 1, …` 构成一个**工具闭合规范轮次** `T_k = (T_k.user_inputs, T_k.assistant, T_k.tool_outputs)`：其中 `T_k.user_inputs` 保存请求 `k` 中非 `tool_call_output` 的 `role: "user"` 消息项，`T_k.assistant` 保存请求 `k` 已提交的 `role: "assistant"` 消息项，`T_k.tool_outputs` 按声明顺序保存回答 `T_k.assistant` 全部 `tool_call` 的有序 `tool_call_output` 批次——从**冻结边界之前该分片任意位置**已落盘且符合配对条件的 `tool_call_output` 记录中匹配（包含并发工具执行期间落在请求 `k` 自身 `request_begin .. request_end` 跨度内部、请求 `k + 1` 的已提交输入中或末次已提交请求 `request_end` 之后的结果），**仅当**某 `tool_call_id` 不存在任何已落盘输出时才在实时中断与进程退出重放之间合成同一种确定性的未获回答补齐占位输出。

- 当关闭中的上下文启动分片轮换（`compaction_begin`）时，引擎在严格早于该 `compaction_begin` 的边界处冻结管线输入，由该上下文的 `prior_opening`（若存在）与规范已提交轮次列表（该上下文打开时解析继承的跨分片切片、已打开分片累积的 `pre_turn` 掩码，以及本分片已提交轮次 `T_0, T_1, …`）组成；闭合压缩跨度内部的带内工具轮次属于压缩循环自身，仅在该压缩跨度被放弃（`aborted`、`fatal`、`retryable`）时才并入主历史。

- 关闭中上下文末尾未提交轮次的合成文本（`[turn_aborted]` 与 `[turn_retried]`）不属于任何已提交轮次，绝不进入 `retained_tail`：运行 `summarize` 时会并入摘要尝试输入，且**仅当** `summarize` 成功采纳非空摘要或执行显式 `discard` 重置时才被消费；每当 `summarize` 被省略、被熔断器跳过或失败时，该残留输入均继续保留在待发 `carryOver`（及暂存闭合检查点）中。

- 当同一检查点同时满足 `context`（完整阈值或 `post_turn_ratio`）与 `turns`（`max_session_turns`）时，`reason: "context"` 优先；若在主动 `post_turn_ratio` 压缩执行期间收到了新的转向消息或后台任务通知，引擎会在轮换完成后重新检查这两个实时队列，非空时立即在新上下文内继续执行当前 Task。

初始状态下，全部已提交轮次位于 `evicted_prefix`，`retained_tail` 为空，`summary_body` 为 `null`，`restored_sections` 为空。

引擎按声明顺序执行 `steps`，若省略了 `handoff_fallback` 则在末尾补跑隐式的 `handoff_fallback: { mode: handoff_note }`：

1. **工具闭合轮次切分（`keep_tail`）**：

   由于每个规范轮次 `T_k = (T_k.user_inputs, T_k.assistant, T_k.tool_outputs)` 都独占归属回答自身 `tool_call` 的 `tool_call_output` 批次，而与该批次同时到达的任何 `[user_steering]` 或人工提问都归入 `T_{k+1}.user_inputs`，**`T_{k-1}` 与 `T_k` 之间的每一个边界天然就是已闭合工具边界**。

   在 `T_{start-1}` 与 `T_start` 之间切分会自动排除 `T_{start-1}.tool_outputs` 并完整保留 `T_start.user_inputs`，从而保证开篇（`role: "user"`）之后要么紧跟 `T_start.user_inputs`（在线路上合并），要么直接紧跟 `T_start.assistant` 且其所有 `tool_call` 随后立即得到 `T_start.tool_outputs` 回答——绝不拆散任何 `tool_call` 与其输出，也绝不会让 `retained_tail` 以孤立的 `tool_call_output` 开头。

   `keep_tail` 从最新的规范轮次向前累加，同时受限于 `turns`（若设置，`prior_opening` 不计入轮数）、`max_tokens`（若设置；`mask_observations` 已在前面执行时按掩码后体积估算，否则按原始体积估算）、`4` 个分片区间的上限（若涉及第五个或更早的前序分片，直接在第一阶段于轮次边界处丢弃更早分段，使那些轮次留在 `evicted_prefix` 中交由 `summarize` 与 `restore_state` 处理）以及当次轮换的前置尾部上限（在 `initial_message_headroom = max(0, soft_limit - target_base_tokens - initial_framing_and_pending_tokens)` 中至少为共享开篇的 `summarize` 或 `handoff_note` 预留 `min(2048, initial_message_headroom)` Token，并在第五阶段接受完整载荷复核）。

   若最新单个规范轮次本身已超出适用 Token 上限，则 `retained_tail` 为空。

2. **工具观测与图片掩码（`mask_observations`）**：

   排在 `keep_tail` 之前时，`mask_observations` 在完整已提交轮次列表上运行（保护从末尾向前数的 `keep_recent_calls` 个工具输出与 `keep_recent_tokens` Token），使随后的 `keep_tail` 按掩码后体积计量。

   排在 `keep_tail` 之后时，`mask_observations` 在 `retained_tail` 上运行（保护其末尾的 `keep_recent_calls` 与 `keep_recent_tokens`），并在后续存在隔离客户端 `summarize.model` 或 `overflow_trim_head` 时一并掩码 `evicted_prefix` 中符合条件的输出；完全省略 `keep_tail` 时（`retained_tail` 为空），`mask_observations` 为隔离客户端 `summarize.model` 与 `overflow_trim_head` 掩码 `evicted_prefix` 中符合条件的输出，同时保持带内 `summarize` 所在活跃客户端的热前缀不被改动。

   每个可掩码槽位均由绑定其定义来源（本分片自身本地轮次在本分片 `request_begin.{masked_slots, stripped_image_slots}` 内记作 `local`，序列化进后继分片 `Retained context slice:` 时转为数值 `<shard_index>`；继承的前序分片轮次记作数值 `<pred_shard_index>`）与 `0` 基轮次序号的**带来源限定槽位键**唯一标识：`<source>:<turn_ordinal>:o<output_index>`（同时校验 `tool_call_id`）标识 `T_k.tool_outputs` 条目及其附带图片，`<source>:<turn_ordinal>:u<input_index>` 标识 `T_k.user_inputs` 中的独立用户 `image_url` / 图片 `inline_data` 项。

   各选项之间的优先级固定且确定：

   - **最小文本体积门槛优先**：估算文本体积严格小于 `min_output_tokens`（默认 `200`）的任何 `tool_call_output` 在所有文本掩码规则（含 `dedupe_file_reads`）下均保持 `output` 文本原样不变。

   - **单 Task 只读周期内经内容校验的 `dedupe_file_reads`**：开启 `dedupe_file_reads: true` 时，已完成的文本 `read_file` 调用（`>= min_output_tokens`，排除图片载荷与视觉模型图片描述读取）在同一 Task 内的连续只读周期中按规范路径分组——中间只要出现任何非只读工具调用（包括 `edit_file`、`write_file`、`exec_command`、`input_command`、`run_subagent`、`input_subagent` 及 MCP 工具）**或**任何人工提问 / Task 边界，即开启新的只读周期。

     一次 `read_file` 只有在输出不含任何截断标记时才能充当**覆盖读取**——严格排除单行截断（`… [line truncated]`）、输出预算裁剪（`(output limit reached)` 或缺少行号制表符前缀的硬截断首行）以及运行环境长度上限截断（`[output truncated: …]`）。

     在同一只读周期内，若较早读取返回的 `[start, end]` 行区间被后续同一规范路径的未截断覆盖读取完整包含，**且**该覆盖读取在 `[start, end]` 上的渲染行文本与较早读取逐字节完全一致（无需额外磁盘 I/O 即可识别后台进程或外部编辑器的中途改写），则即便该较早读取落在 `keep_recent_calls` 或 `keep_recent_tokens` 内也会被掩码，而该最新覆盖读取保持不掩码（除非超出 `keep_recent_calls` 与 `keep_recent_tokens` 保护窗口后按常规账龄掩码）。

   - **掩码载荷与独立生效的 `strip_images`**：掩码一条 `tool_call_output` 会在内存中替换其 `output` 文本并清空该记录上的 `tool_call_output.images`：

     ```text
     [observation masked: <tool_name> <target_summary> (<count> chars); Trace shard: <shard_filename>]
     ```

     开启 `strip_images: true` 时，`keep_recent_calls` / `keep_recent_tokens` 窗口之外的独立用户 `image_url` 与图片 `inline_data` 记录（`<source>:<k>:u<m>`）以及正文未掩码工具输出上的 `tool_call_output.images`（`<source>:<k>:o<m>`，无论其 `output` 文本是否低于 `min_output_tokens`）均在内存中替换为 `[image stripped during compaction; Trace shard: <shard_filename>]`；`strip_images: false` 时，未掩码记录上的图片保持原样。

3. **带内与带外摘要生成（`summarize`）**：

   - **空 `evicted_prefix` 短路**：在自动触发（`context` 或 `turns`）下，若 `evicted_prefix` 不含任何已提交轮次、无 `prior_opening` 语义正文且无残留用户文本，`summarize` 无错误跳过（走零 LLM 分支），直接进入 `restore_state` 与 `handoff_fallback`。

   - **带内热前缀保护规则（省略 `model`）**：带内 `summarize` 在发出压缩提示词之前绝不改动当前活跃模型客户端已提交的历史记录，即便第一阶段声明了 `mask_observations` 或 `keep_tail` 也是如此。

     为保证任务中途（或中断工具回合后）工具对话结构合法，任何待发送的 `tool_call_output` 批次（按活跃客户端最后一条已提交 `assistant` 的 `tool_call` 顺序排列，含配对补齐占位符）都会**排在压缩提示词之前折叠进同一条用户请求消息**，从而保持此前每一轮已提交前缀的可缓存字节完全不变（实际缓存命中仍受供应商 TTL 与缓存规则约束）。

     当 `retained_tail` 非空时，压缩提示词会附带分界说明标明首个保留轮次的位置，引导模型摘要 `evicted_prefix` 而不重复后续原文保留轮次；当手动 `focus` 非空时，压缩提示词在带内、辅助模型与溢出重试调用上均唯一附带一次 `Compaction focus (user-supplied): <focus>`；每当有效 `max_rounds` 为 `0` 时，`summarize` 附带一行直接摘要指令以覆盖多轮工具调用引导，使模型直接输出 `[summary]…[/summary]` 而不发起工具调用。

   - **带外辅助模型（`summarize.model`）**：引擎在 `.project_config.toml` 的 `[[models]]` 中查找 `{ provider, model_id }` 并检查本地凭据与隔离客户端历史预设能力。

     若条目缺失、发请求前本地凭据未配置或不支持隔离客户端预设，`summarize` 使用现有 AMSP `error_code: "unsupported"` 记录可恢复失败（将 `"auth"` 与 `"denied"` 严格留给上游供应商响应）；在自动触发下递增 `consecutive_summarize_failures`，并在所有情形下平稳落入 `restore_state` 与 `handoff_fallback`。

     配置就绪时，`[prior_opening_semantic_body, ...evicted_prefix]`（从 `prior_opening` 中剥离引擎切片与 Trace 尾行以保留更早摘要中的目标与恢复上下文；若不存在 `prior_opening` 且首轮 `user_inputs` 为空则在下标 `0` 前置 `[Earlier context]`）经由 [PRFC-0043 线端投影](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation)适配到该辅助 `ModelRef`（在预设轮次与尾部工具输出之间一致映射 `tool_call_id`）：独立客户端历史预设**直至 `evicted_prefix` 最后一条 `assistant` 轮次为止**（`evicted_prefix` 含零个轮次时为 `[]`），并将零轮次下的 `prior_opening_semantic_body`、末轮 `T_last.tool_outputs` 批次、未提交残留文本及手动 `focus` 同压缩提示词一起折叠为独立客户端的首轮请求输入（`max_rounds` 默认 `0`，为 `0` 时不挂载任何工具，`> 0` 时套用现有的只读与暂存区写入工具门控）。

   - **AMSP 用量计量与隔离尝试归属**：根据 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 封闭词表规则，现有记录无法标识辅助压缩模型（发出 `session_update` 会错误切换整个 Session），也无法将隔离压缩执行与主客户端的历史及待发输入隔离开来。

     因此 `request_begin` 新增可选附加字段 `provider?: string`、`model_id?: string`（每当尝试运行在已配置的 `summarize.model` 上时标注，含其工具轮次及运行在该模型上的 `overflow_trim_head` 重试）与 `isolated?: true`（在全部 `summarize.model` 与临时 `overflow_trim_head` 尝试上标注），同时**每当供应商在单次尝试中上报用量时发出一次标准 `token_usage`**（未上报用量的失败尝试保持无 `token_usage`，绝不伪造零计数），并保持原生流式下发契约（包括每个新打开主上下文的 `session_meta`）完全不变。

     原生 AMSP 流式归集器（基于 `request_begin`、`token_usage`、`request_end`、`compaction_begin`、`compaction_end` 与 `[DONE]` 的 `collectRun` / `RunCollector`）继续原样工作，服务端 `UsageRecorder` 与 Trace 计费/构成拆解读取器**双方**均将压缩跨度内上报的 `token_usage` 归属到当前尝试的 `request_begin.{provider, model_id}`（未标注时回退到 Session 当前活跃模型），普通上下文触发水位（`lastRequestTotal`，在实时运行与 `resumeTrace` 中均严格仅从压缩跨度之外已完成且 `token_usage.request.total > 0` 的普通主会话请求更新）不受污染，且隔离压缩执行独占独立的输入/输出/待发通道：在 `compaction_begin` 处单独检查点保存主上下文待发批次，确保 `isolated: true` 执行中的任何提示词、提醒、助手轮次或隔离工具轮次 `tool_call_output` 在压缩跨度被放弃（`aborted`、`fatal`、`retryable`）时绝不消耗或混入主客户端历史与待发批次。

   - **双形态分析草稿剥离与空摘要防护**：`extractSummary` 继续兼容 `[summary]…[/summary]`、历史遗留 `<summary>…</summary>` 以及混用括号闭合标签（`[/summary>`、`</summary]`）。

     开启 `strip_analysis: true` 时，先剥离匹配摘要跨度之外的顶层 `[analysis]…[/analysis]` 与 `<analysis>…</analysis>` 块（以及不含摘要起始标签时未闭合的尾部 `[analysis]` / `<analysis>` 块）；若剥离提取后的摘要字符串为空（`""`），则将该次尝试判定为 `malformed` 摘要失败，绝不采纳空摘要。

   - **溢出头部裁剪重试（`overflow_trim_head`）**：开启 `overflow_trim_head: true` 时，若 `summarize` 尝试以 `error_code: "rejected"` 失败（在需要时已完成标准 `image_rejected` 图片替换重试，且遇到 `aborted` 或非 `rejected` 终止状态立即停止），`summarize` 会**在 `summarize` 所配置的执行模型上构建临时隔离客户端**（省略 `summarize.model` 时使用活跃模型并标注 `isolated: true`，配置了 `summarize.model` 时使用该辅助模型并标注 `{ provider, model_id, isolated: true }`，`max_rounds: 0` 且不挂载工具），以 `[prior_opening_semantic_body, ...evicted_prefix]` 预设历史而不篡改活跃主客户端（若后续压缩取消，此前主客户端上已提交的非隔离带内工具轮次完整保留；若不支持隔离客户端预设则直接落入 `handoff_fallback`）。

     每次重试（最多 `3` 次）从 `evicted_prefix` 最旧端按完整规范轮次丢弃至少剩余 `evicted_prefix` 轮次 `20%` 的 Token（只要仍有轮次存活即保留前置的 `prior_opening_semantic_body`），在下标 `0` 前置一条 `role: "user"` 说明消息 `[N earliest turns trimmed to fit context window]`（确保预设历史严格以 `role: "user"` 起步、以 `role: "assistant"` 结尾，再将末轮 `T_last.tool_outputs`、残留输入、手动 `focus` 与压缩提示词合并发送）；若无剩余可淘汰项或 `3` 次重试均失败，则落入 `handoff_fallback`。

   - **四个入口一致的手动 `/compact [focus]` 契约**：入口处一次性刷新并快照当前有效 `compaction` 管线供参数校验、`compactability()` 与当次执行共享，先对可选 `focus` 去除首尾空白（纯空白归一化为省略），并在可压缩性检查前校验长度 `<= 4,000` 个 UTF-16 代码单元：

     - **HTTP `POST /api/sessions/:sessionId/compact`**：兼容空请求体或 JSON `{ focus?: string }`，接受时返回 `202`；非法 JSON、非字符串 `focus`、`focus.length > 4000` 或在 `discard` 管线上传入非空 `focus` 时返回 `400 invalid_request`，不可压缩状态继续返回 `409` 及既有错误码 `nothing_to_compact`、`already_compacted` 或 `compaction_not_configured`。

     - **核心 SDK `Session.compact({ focus? })`**：在启动轮换前对非法 `focus` 或 `discard` 配非空 `focus` 抛出同步校验错误；其余情形在 `compactability() !== "ok"` 时保持既有的零记录空操作返回（不引导未曾运行的 Session）。

     - **CLI `/compact [focus]` 与 Web App 输入框 `/compact [focus]`**：同时支持无参 `/compact` 与带参 `/compact <focus>`，将 `<focus>` 传给压缩入口而不会把 `/compact <focus>` 当作普通聊天消息发送。

4. **受限工作状态恢复（`restore_state`）**：

   组装或更新 Session 沙箱状态时，宿主在传入 Session 的 `approvalMode` 与 `Policy` 之余一并传入权威的恢复策略快照：只要沙箱总开关处于开启状态，卡片上持久化的 `maskPaths` 即使在操作系统命令包装器取 `UNCONFINED` 的开放网络 `"Full Access"` 与 `"Always Ask"` 预设下也会完整保留，并与任何 SDK/宿主显式传入的 `maskPaths` 合并（沙箱总开关关闭时仅包含 SDK/宿主显式传入的 `maskPaths`）。

   若当前 Session 的有效审批或工具策略禁止一切工具/文件访问（包括 `approvalMode === "deny-all"` / `"Denied All"` 预设，或文件读取能力已禁用），`recent_files` 与 `scratchpad_files` 不恢复任何文件；否则全部恢复读取均经由 Session Environment 的受限文件系统能力（`ToolFs` / `FsPort`，优先执行生效的沙箱/辅助进程文件系统限制）并叠加打开后包含关系校验（在支持的平台上使用 `O_NOFOLLOW`，并在本地/辅助进程已打开文件描述符上通过 `fstat` 与 `realpath` 校验 `dev`/`ino` 一致，确认目标是不含空字节（NUL）的常规 UTF-8 文本文件、严格位于规范根目录内部、未落入规范化 `maskPaths` 子树、字面路径与规范路径的文件名按不区分大小写的方式比较时，均未命中 `.project_config.toml` 或 `.vault.toml`，且规范路径及 `(dev, ino)` 标识均与所属 Project 的 `.project_config.toml` 和所属 Agent 的 `.vault.toml` / `agent_state` 文件相异以拦截硬链接别名；凡无法确认包含关系或授权时一律跳过读取）：

   - `recent_user_messages_tokens`：扫描 `evicted_prefix` 中位于压缩跨度之外的主会话记录；保留（a）`sender` 为 `"user"` 或省略的对话式 `role: "user"` `text` 记录（仅排除分片首个 `request_begin` 之前经校验的分片头 `[context_summary]` / `<context_summary>` 与同 Session `[model_switch_from]` 引擎开篇，而不丢弃后续正文中提及标记文本的普通人工提问；对跨 Session `/model` 初始提问仅剥离前导 `[model_switch_from]` 来源块并保留其后的人工提问正文）与（b）`sender` 为 `"user"` 或省略的 `[user_steering]` 内部指令文本（排除 `"parent_agent"`、`"harness"` 与 `"server"`）；排除 `[background_task_done]`、钩子续跑输入以及合成的 `[turn_aborted]` / `[turn_retried]` 块；从最新向前在预算内选取并按时间正序输出。

   - `recent_files`：按最近调用顺序收集 `evicted_prefix` 中已完成 `read_file`、`edit_file` 与 `write_file` 的目标路径；先读取不超过 `max_tokens_per_file`（默认 `5000`）的当前受限工作区文本切片；仅当**完成最终容量裁剪后**的 `retained_tail` 已原样提供该当前切片（要么在最近一次修改之后存在未掩码且未截断的 `read_file` 且其返回文本逐字节覆盖待恢复切片，要么存在其后无再修改的已完成 `write_file` 且其 `tool_call` 的 `content` 参数与盘上当前文件在待恢复切片范围内一致）时才跳过该路径；总输出受 `max_files`（默认 `5`）与 `max_total_tokens`（默认 `25000`）封顶。

   - `scratchpad_files`：对本 Session 的规范暂存区根目录执行完全相同的授权检查、受限文件能力读取、规范暂存区根目录包含校验、符号链接与别名拒绝、`maskPaths` 过滤、机密存储排除与 NUL/UTF-8 校验——内联读取 `<scratchpad>/PLAN.md`（上限 `max_plan_tokens`，默认 `4000`），并列出 `<scratchpad>/handoff/` 与 `<scratchpad>/` 下的常规文件（最多 `max_files`，默认 `20`，仅含相对路径与字节数）。

   - `running_background_tasks`：仅快照压缩时刻仍在运行且可由本 Session 直接寻址的句柄——活跃后台 `exec_command` 会话（`process_id` 与命令摘要）以及具非空 `subagent_id` 的运行中**直接子级**子 Agent（从父 Session 匹配的 `run_subagent` `tool_call` 参数读取任务摘要，排除嵌套孙级子会话）——标题附带压缩 ISO 时间戳标明其为压缩时刻时间点快照（`verify status before spawning duplicates`），两类均为空时整节省略。

5. **统一开篇组装、完整载荷迭代容量复核与 `handoff_fallback`**：

   全部五种轮换结果在封装引擎开篇块（`[context_summary]`，或交接式模型切换下的 `[model_switch_from]`）之前共享同一套组装规则：

   - **Task 边界 `discard`**：发出带 `mode: "discard"` 的 `compaction_begin` 以及带 `mode: "discard"`、`status: "completed"` 的 `compaction_end`，保持 `prior_opening` 与 `retained_tail` 为空（除非存在来自 `_001.jsonl` 的跨分片携带人工输入需发布仅含 `[Carried user request]` 的 `sender: "harness"` 开篇，否则在 `_002.jsonl` 上不发布开篇），并继续采用延迟分片创建（`pendingTraceRotation`），使空闲 `discard` 会话不产生空分片文件。

   - **`summarize` 成功**（`summary_body` 非空）：`compaction_end` 不带 `error_code` 完成；开篇正文由 `summary_body`、裁剪后存活的 `restored_sections` 以及非空手动 `Compaction focus: <focus>` 章节（唯一渲染一次）组成。

   - **有意的零 LLM 轮换**（省略 `summarize`，或自动触发下 `evicted_prefix` 为空跳过）：`compaction_end` **不带** `error_code` 完成；开篇正文由 `handoff_fallback` 正文（默认采用简洁的非错误零 LLM 上下文衔接说明——说明是否携带近期保留窗口并指引查阅 `{{TRACE_PATH}}` 与暂存区 `handoff/`，不输出虚假的摘要失败文案；若使用自定义 `template` 则将 `{{ERROR}}` 置为 `"none (LLM summarization not configured)"`）、存活的 `restored_sections` 以及非空手动 `Compaction focus: <focus>` 章节组成。

   - **`summarize` 失败或被熔断器跳过**：`compaction_end` 携带封闭 AMSP `ErrorCode` 词表中的 `error_code` 以及自由文本说明 `error_message`；开篇正文由 `handoff_fallback` 正文（默认采用 `DEFAULT_COMPACTION_HANDOFF_NOTE`，若自定义 `template` 省略了 `{{ERROR}}` 则自动前置 `[request_error]`）、存活的 `restored_sections` 以及非空手动 `Compaction focus: <focus>` 章节组成。

   - **普通请求被供应商拒绝时的交接（及自包含跨分片携带用户请求）**：遵循既有拒绝交接门控（完成必要的 `image_rejected` 重试后、仍有剩余回合尝试次数且单次运行内拒绝交接未满 `3` 次），无条件跳过 `summarize` 与 `keep_tail`，**即便配置为 `discard` 也强制改走 `handoff_note` 以免任务中途拒绝清空对话历史**，将被拒回合的用户文本项**唯一嵌入后继分片 `sender: "harness"` 开篇内受保护、不可截断且经可逆转义的 `[Carried user request]` 引擎区块中**（位于自定义 `handoff_fallback.template` 之外，从 `{{USER_MESSAGES}}` 历史引用中排除，且不在存储开篇之外预先重复放置；每当来自闭合分片的**任何**跨分片携带人工输入——无论是在 `discard` 或非 `discard` 闭合前已在待发队列中、在 `compaction_end` 之后因引导中断写入，还是在 `_002 -> _003` 裁剪轮换前来自已中止首轮尝试，均保持消息项边界与顺序并将非文本媒体项折叠为标准文本附件或图片说明行——进入后继分片时统一采用该区块封装，从而在界面零重复聊天气泡的同时让 `_002.jsonl` 完全自包含拥有 `T_0` 的提问，在连续 `keep_tail` 轮换与独立单文件导入中绝不引入额外前序分片依赖），同时拼入存活的 `restore_state` 章节。

   `handoff_fallback` 内默认的 `{{USER_MESSAGES}}` 省略规则仅在 `restore_state.recent_user_messages_tokens` **经最终容量裁剪后**仍保有非空章节且未显式使用含 `{{USER_MESSAGES}}` 的自定义 `template` 时生效。

   - **首轮完整投影载荷迭代容量复核（闭合时刻与首轮派发时刻双重保障）**：记 `W` 为目标模型的可用上下文窗口（`context_window >= 4,096` 时取 `floor(context_window)`，否则按 [PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md#reference-level-explanation) 取 `128,000`）；按长度压缩启用时记 `window_ceiling = W - reserve(W)`，按长度压缩关闭（`max_context_length <= 0`）时记 `window_ceiling` 为 `W` 减去输出安全余量与最小输出下限（与 [PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation) 一致；仅在关闭且未声明可用 `context_window` 时不设有限上界）。

     当按上下文长度的压缩启用（`effective_threshold > 0`）时，记 `effective_trigger` 在设置了 `post_turn_ratio` 时为 `max(1, floor(post_turn_ratio * effective_threshold))`、否则为 `effective_threshold`，记 `hard_limit = min(window_ceiling, effective_trigger - 1)`，并记 `soft_limit = min(hard_limit, max(min(2048, hard_limit), floor(0.60 * effective_trigger)))`；当按上下文长度的压缩在有限窗口上关闭时，记 `hard_limit = soft_limit = window_ceiling`。

     容量核算直接度量**单一去重后的首轮投影请求序列** `total_tokens = target_base_tokens + projected_tokens(prior_opening_with_actual_trailers, surviving_retained_tail, carried_user_inputs, new_first_request_inputs)`（对系统提示词、工具模式、外层标签、实际序列化的切片指针、`Trace file` 尾行、手动 `focus` 章节、存活的 `restore_state` 与 `retained_tail`、提取出的 `carried_user_inputs` 以及其余待发或新到达首轮输入中的每一项均仅计一次），并在**每一次内容变更之后重新度量**（包括延后淘汰轮次摘录、恢复 `{{USER_MESSAGES}}`、重序列化切片指针、插入缺失分段恢复提示，以及当第 `1` 轮提交前收到新的用户消息、在 `openPendingContext` 之前先于内存中求值但严格维持既有 `session_meta -> 分片头 -> 用户消息 -> 钩子记录` 流式/Trace 顺序的 `user_prompt` 钩子记录、转向消息或后台通知时，在原子发布 `_002.jsonl` 分片头之前重跑裁剪阶梯——若 `_002.jsonl` 分片头此前已因失败尝试发布则将 `_002.jsonl` 上未获答提问装入 `[Carried user request]` 并以纯追加方式轮换至 `_003.jsonl`），沿确定性裁剪阶梯收敛至 `soft_limit`（且严格 `<= hard_limit`）：（a）从 `restore_state.recent_files` 丢弃最早文件；（b）从 `restore_state.recent_user_messages_tokens` 丢弃最早消息（同步复核 `{{USER_MESSAGES}}`）；（c）移除 `restore_state.scratchpad_files` 列表并截断内联 `PLAN.md`；（d）移除 `restore_state.running_background_tasks`；（e）从 `retained_tail` 最旧端丢弃规范轮次（对 `summarize` 原本跳过的延后淘汰轮次插入有界摘录、重算 `recent_files` 覆盖判定并重序列化指针）；（f）截断 `summary_body` 或兜底正文（仍超出 `hard_limit` 时最后截断 `focus`）直至最小必选开篇。

     若仅必选载荷自身（`minimal_total = target_base_tokens + projected_tokens(minimal_mandatory_prior_opening, carried_user_inputs, new_first_request_inputs)`）仍超出 `hard_limit`：

     - 当 `minimal_total <= window_ceiling`（仅超出了偏低的手动 `effective_trigger - 1 < window_ceiling`）时，轮换或派发以 `minimal_mandatory_prior_opening` 继续、完整保留 `carried_user_inputs` 与 `new_first_request_inputs`，并置位持久化的**零回收防抖守卫（no-reclaim guard）**，在至少完成一次使占用继续增长的新普通请求或 `compaction`/模型/工具集状态变更前抑制新上下文内的自动 `context` 触发。

     - 当有限窗口下 `minimal_total > window_ceiling` 时，`switchModel`（无论 `"preserve"`、`"auto"` 或 `"compact"`）在关闭原上下文或改动 Session 状态之前直接以 `409 context_exceeds_target` 前置拒绝；同模型压缩或首轮派发下，若存在可淘汰历史则先轮换卸除全部可淘汰历史至 `minimal_mandatory_prior_opening`、保留 `carried_user_inputs` 与 `new_first_request_inputs` 并置位持久化零回收防抖守卫，而当不存在可淘汰历史（或即将派发 `minimal_total` 仍超出 `window_ceiling` 的请求）时，运行以 `error_code: "invalid_input"` 确定性终止且将用户输入完整保留在 `carryOver` 中，供用户缩减输入、精简工具或切换到更大窗口的模型。

### 绑定来源的切片指针、单一闭合提交、角色交替与重放

为防止提示词、文件内容或自定义模板伪造指针，并在保持延迟分片创建的同时消除跨崩溃边界的分裂提交丢失：

- **受控外框隔离与多版本追加式闭合提交**：在插入引擎定界符并封装引擎生成的开篇 `model_msg`（`sender: "harness"`）之前，完成模板插值后的**所有**非携带请求开篇内容章节——包括模型摘要、恢复文件内容、恢复的历史用户引用、轮次摘录、手动 `focus` 与渲染后的 `handoff_note` 正文——均先转义或剥离任何字面量 `[/context_summary]`、`[/model_switch_from]`、`[Carried user request]`、`[/Carried user request]`、`Retained context slice:` 或 `Trace file` 行，而**由引擎定界符插入的 `[Carried user request]…[/Carried user request]` 外框内的实际携带人工提问一律采用无损可逆转义**（保持消息项边界与顺序，并在提取时恰好解码一次）；在 `[model_switch_from]` 开篇中，五条切换元数据行（`session:`、`trace:`、`workspace:`、`previous_model:`、`previous_provider:`）固定位于空行分隔的顶部受控元数据头内（`parseModelSwitchMessage` **仅**从该顶部元数据头读取这五个字段，绝不扫描下方的恢复正文或用户引用），而引擎指针尾行固定位于开篇最底部的唯一受控尾行块内：

  ```text
  Retained context slice: <session_id>_001.jsonl#turns=18-24/25[mask=1:18:o0,1:19:o1;strip_images=1:20:u1,1:21:o0], <session_id>_002.jsonl#turns=0-5/6
  Trace file of the compacted context (JSONL, one record per line): <path>/<session_id>_002.jsonl
  ```

  所有轮换（无论 `discard` 还是非 `discard`）统一保持 PenguinHarness 的**延迟分片创建**机制（`pendingTraceRotation`，与 [PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation) 一致）：闭合 `_001.jsonl` 在空闲期间不提前创建空的 `_002.jsonl`，直至新上下文执行首次 Trace 写入时才通过临时文件写入加原子重命名一次性物化 `_002.jsonl` 的完整初始分片头（`session_meta`、打开器记录，以及——每当闭合为非 `discard` **或**存在来自 `_001.jsonl` 的非空携带人工输入批次时——经首轮派发容量裁剪后的最终 `sender: "harness"` 开篇 `model_msg`，其中 `discard` 在携带人工输入非空时发布仅含 `[Carried user request]` 的开篇、为空时不发布开篇，并通过 `openPendingContext` 原生流式下发 `session_meta`）。

  挂载了 Session Trace 存储时，引擎在向 `_001.jsonl` 追加 `compaction_end(status: "completed")` **之前**先完成 `openNextContext()` 校验与闭合时刻容量裁剪，并通过临时文件写入加原子重命名暂存一份带版本的 **Session 闭合检查点**（绑定闭合分片序号与 `compaction_begin`），保存闭合模式（`discard` 与 `summarize`）、闭合时刻已在待发队列中的人工输入（与 `_001.jsonl` 上后续写在 `compaction_end` 之后的任何人工输入唯一合并一次）、组装开篇 `model_msg`（用于非 `discard`，以及携带人工输入非空时仅含 `[Carried user request]` 的 `discard` 开篇）、临时合成残留输入（`[turn_aborted]` / `[turn_retried]`，完整 Session 恢复在 `T_0` 提交前从检查点读取并在 `T_0` 提交后丢弃）、闭合元数据、有损切换目标 `ModelRef`、累积 `sessionTokens` 基线以及熔断器 / `no_reclaim` 状态。

  向 `_001.jsonl` 追加 `compaction_end(status: "completed")` 构成**唯一闭合提交点**（有损模型切换紧随其后追加 `session_update`；延迟轮换期间后续发生的任何候选切换均以各自 `session_update` 键独立暂存新版本条目，绝不覆盖此前已提交的条目）：若在 `compaction_end(status: "completed")` 落入 `_001.jsonl` 之前崩溃，未提交的检查点条目直接丢弃，悬空的 `compaction_begin` 按 `retryable` 修复并保持 `_001.jsonl` 继续打开；在 `compaction_end(status: "completed")` 落盘之后，恢复流程**首先确保初始有损切换匹配的 `session_update` 在发布 `_002.jsonl` 分片头或接受后续延迟切换之前已幂等唯一追加到 `_001.jsonl`**（后续候选切换仍受各自 `session_update` 提交记录约束），在 **`_002.jsonl` 发布完整分片头之前**始终保持最新已提交检查点版本为权威来源（合并后的携带人工输入批次为空时的 `discard` 闭合为不含开篇的 `session_meta` 加打开器记录，非 `discard` 或携带人工输入非空时为 `session_meta` 加打开器记录加合法 `sender: "harness"` 开篇；自定义接收器若写出部分头记录则幂等补齐而不重复写入），而一旦 `_002.jsonl` 完整分片头发布就位，**即以 `_002.jsonl` 自身已发布的分片头为权威来源**（采纳首轮派发裁剪后的最终开篇并在 `discard` 与非 `discard` 下立即重放 `_002.jsonl` 的本地轮次）；PRFC-0046 之前不含检查点的历史闭合分片继续走既有闭合重建规则。

指针校验、实时预设、崩溃恢复、上下文构成拆解与会话分支/导入遵循五条规则：

1. **连续轮换扁平化与带完整性校验的严格指针验证**：

   连续轮换将存活的前序分片区间扁平化（`<= 4` 个区间，已在第一阶段强制约束），使解析 `_003.jsonl` 最多直接读取 `4` 个不可变前序分片，绝不递归解析前序开篇块。

   仅**经校验带 `sender: "harness"`** 的分片头开篇 `model_msg`（位于分片首个 `request_begin` 之前的 `role: "user"` 记录，或 `_002.jsonl` 打开前本 Session 自身的受信任闭合检查点——绝不接受无 `sender` 的旧版记录或普通用户记录）最底部唯一的受控尾行块拥有解析 `Retained context slice:` 的权限（重复或格式异常的尾行直接判定指针无效）。

   每个分段 `<sid>_<index>.jsonl#turns=<start>-<end>/<total>[mask=...;strip_images=...]` 均严格通过当前 Project/Agent/Session 的 Trace 存储解析，并以**严格模式**解析该已关闭分片（任何损坏的 JSONL 行或残缺记录直接拒绝该分段，绝不静默偏移轮次序号），同时要求 `<sid> === sessionId`、严格递增的数值 `<index>` 全部 `< current_shard_index`、来源分片已提交轮次总数精确满足 `<total> === committedTurns.length`、合法的 `0 <= start <= end < total`，以及全部带来源限定的 `<index>:<turn>:o<m>` / `<index>:<turn>:u<m>` 槽位键落在 `<start>..<end>` 的有效槽位上；任何未通过校验的分段均按不可用分段处理。

2. **全部四种开篇/切片组合、分段衔接与角色交替**：

   物化多个分段与本地已提交轮次时按时间顺序衔接 `U_0, U_1, …, U_{K-1}`：**每个非末尾轮次 `U_j`（`j < K - 1`）将其 `U_j.tool_outputs` 留在 `history` 中排在 `U_{j+1}` 之前**（仅当两个相邻 `assistant` 轮次之间完全没有任何 `user` 消息项时才插入最小 `sender: "harness"` `role: "user"` 衔接行 `[context continued]`），而**全局最后一个轮次 `U_{K-1}` 的 `tool_outputs`（无论 `U_{K-1}` 是 `0` 本地轮次下的最后一条保留轮次，还是 `>= 1` 本地轮次下的最后一条本地轮次 `T_{L-1}`）始终移至待发 `carryOver` 头部**，从而保证非空预设 `history` 始终以 `role: "assistant"` 结尾，并在**整段物化上下文与待发输入上一次性执行** [PRFC-0043 线端投影](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation) 以确保 `tool_call_id` 映射无碰撞。

   从存储的分片头开篇一次性提取并解码 `[Carried user request]` 得到 `prior_opening`（`discard` 下为空）与 `carried_user_inputs`（`L == 0` 时归入待发输入，`L >= 1` 时已直接构成规范 `T_0.user_inputs` 的前导项），因此在本地已提交轮数（`0` 与 `L >= 1`）乘保留切片轮数（`0` 与 `R >= 1`）的全部四种组合下，每一项都**恰好出现一次**：

   - **`0` 个本地已提交轮次，`0` 个保留轮次**（纯摘要管线、被拒请求交接、单轮超大或全部分段不可用）：预设 `history` 为 `[]`，`[prior_opening, ...carried_user_inputs, ...pending_carry_over]` 位于 `carryOver` 中（`prior_opening` 为空时省略）。

   - **`0` 个本地已提交轮次，`R >= 1` 个保留轮次**：预设 `history` 为 `[prior_opening, ...projected_retained_through_last_assistant]`（以 `user` 起步、以 `assistant` 结尾），`[...final_retained_turn_tool_outputs, ...carried_user_inputs, ...pending_carry_over]` 位于 `carryOver` 中，既不重复放入 `prior_opening`，也不把这些 `tool_call_output` 记录重复写入 `_002.jsonl`。

   - **`L >= 1` 个本地已提交轮次（`T_0, …, T_{L-1}`），`0` 个保留轮次**：`T_0` 的有效用户输入为 `[prior_opening, ...T_0.user_inputs]`（规范 `T_0.user_inputs` 已以提取出的任何 `carried_user_inputs` 开头；`prior_opening` 为空时省略），预设 `history` 延伸至 `T_{L-1}.assistant`（中间轮次 `T_0.tool_outputs .. T_{L-2}.tool_outputs` 留在 `history` 中），`[...T_{L-1}.tool_outputs, ...pending_carry_over]` 位于 `carryOver` 中。

   - **`L >= 1` 个本地已提交轮次（`T_0, …, T_{L-1}`），`R >= 1` 个保留轮次**：预设 `history` 以 `[prior_opening, ...projected_retained_through_last_assistant]` 起步，紧接 `[...final_retained_turn_tool_outputs, ...T_0.user_inputs]`（已以提取出的任何 `carried_user_inputs` 开头）、`T_0.assistant` 及中间轮次直至 `T_{L-1}.assistant`，`[...T_{L-1}.tool_outputs, ...pending_carry_over]` 位于 `carryOver` 中。

3. **确定性 Session 恢复与跨分片累积用量连续性**：

   - **`_002.jsonl` 分片头发布前、发布中与发布后的统一恢复**：在 `_002.jsonl` 发布与闭合模式匹配的完整分片头之前（携带人工输入为空时的 `discard` 要求无开篇的 `session_meta` 加打开器记录，非 `discard` 或携带人工输入非空时要求 `session_meta` 加打开器记录加合法 `sender: "harness"` 开篇），恢复流程使用 `_001.jsonl` 上最新已提交的 Session 闭合检查点版本（确保初始有损切换的 `session_update` 幂等唯一追加，若分片头仅写出部分记录则幂等补齐，尚未打开时保持 `pendingTraceRotation = true`，并将 `_001.jsonl` 上写在 `compaction_end` 之后的任何用户输入唯一合并一次）；一旦 `_002.jsonl` 完整分片头就位，恢复流程直接以 `_002.jsonl` 自身分片头为准，在完整 Session 恢复下从检查点读取任何临时合成 `[turn_aborted]` / `[turn_retried]` 提示直至 `T_0` 提交（`T_0` 提交后丢弃），套用已打开分片累积的 `request_begin` 掩码，并从 `_002.jsonl`（加最多 `4` 个切片分片）按上方四分支规则重建对话 `history` 与 `carryOver`。

   - **跨分片轮换的累积 `sessionTokens` 连续性**：每当当前活跃分片尚未记录任何 `token_usage` 事件（或轮换仍延迟停留在已闭合分片上）时，Session 恢复从暂存闭合基线或最近前序分片最后一条 `token_usage.session` 初始化累积 `sessionTokens`，确保 Session 累计 Token 用量绝不会因压缩轮换归零。

   - **前序分片不可用或校验失败**：丢弃不可用或非法分段时一并丢弃其更早的全部切片分段，在内存中的 `[context_summary]` 或 `[model_switch_from]` **正文内部**（任何切换元数据头下方以完整保留外层标记与切换识别）插入 `[N retained shard segment(s) unavailable during recovery]`，按需重跑容量裁剪复核，并在构成拆解与前端视图中将该次压缩标记为降级（全部分段均被丢弃时仅凭开篇安全恢复运行）。

4. **上下文构成拆解、占用估算与 Web App 压缩横幅**：

   实时与基于磁盘的上下文构成拆解统一构造**唯一去重后的投影载荷序列** `P = [...seeded_history, ...pending_input]`（其中活跃开篇、投影后的保留轮次、套用了已打开分片 `pre_turn` 掩码的本地已提交轮次以及剩余待发输入各自最多出现一次），配合当前模型的 `base_tokens`（`system_prompt + tool_definitions`）计算各分类的**估算** Token 数与占比，并以 `lastRequestTotal > 0` 时经测量后 `pre_turn` 掩码与新增待发输入修正的 `lastRequestTotal`（否则取 `base_tokens + estimate(P)`）作为估算占用——与计费用 `token_usage` 明确区分。

   在 Web App 会话归约器中，`compactionDegraded` 继续专用于真正的降级压缩（带 `error_code` / `error_message` 的 `compaction_end`、前序分片不可用恢复或未压缩 `[model_switch_from]` 交接），而零 LLM 管线或含 `restore_state` 的正常 `[context_summary]` 开篇挂载到 `CompactionItem` 上独立的非降级可展开详情字段（实时轮换与持久化分片头之间唯一对齐，绝不将 `[context_summary]` 渲染成对话气泡）。

5. **会话分支（Fork）、Trace 导出/导入与细粒度 SDK 能力门控**：

   所有 Trace 分片读取器、切片解析器与分支重写器统一使用 `3` 位及以上数字序号正则 `^(.+)_(\d{3,})\.jsonl$`。

   会话分支沿 `session_meta` / `session_update` 时间线校验分支点，拷贝前序分片、**仅限提交点落在所拷贝 Trace 前缀之内的闭合检查点版本**（严格截至该分支截点重建熔断计数器与 `no_reclaim` 守卫，绝不混入分支截点之后的运行态），以及分支时刻盘上的当前 Session 暂存区，并在经校验的分片头开篇（含未标注 `sender: "harness"` 的历史分片头开篇）与所拷贝闭合检查点上执行源到分支的路径重写：重写 `[context_summary]` / `<context_summary>` 尾行与摘要引用中的暂存区交接路径及 `<source_session_id>_<index>.jsonl`（绝不改动恢复的工作区文件正文），重写同 Session `[model_switch_from]` 顶部受控元数据头中的 `session: <source_session_id>` 与 `trace:` 以及底部受控尾行中的 `<source_session_id>_<index>.jsonl`，并照常重写 `[attached image: …]` / `[attached file: …]` 暂存区附件行。

   多分片完整 Session 归档导出与导入一并携带已提交的 Session 闭合/压缩检查点（保留分片序号并在分片与检查点上同步重写会话 ID）；独立单文件 Trace 导入（`importTraceFile`，从原始 JSONL 内容固定落为 `<session_id>_001.jsonl`）统一**接受**合法 JSONL 文件，在重编号为 `_001.jsonl` 时原样保留本地轮次 `local:<k>:*` 的 `request_begin` 掩码并丢弃指向缺失前序分片的数值 `<pred_shard_index>:*` `request_begin` 掩码（杜绝旧的 `1:*` 前序键误绑到无关本地轮次），对已打开的后继分片依靠经可逆转义的 `[Carried user request]` 自包含保留全部被拒与跨分片携带人工请求（若在 `T_0` 提交前单独导入，则干净省略仅存于检查点的临时合成 `[turn_aborted]` / `[turn_retried]` 提示），按上方规则 3 将缺失的 `Retained context slice:` 前序分段显式标为降级，并且——当单独导入后继分片尚未打开且无随附检查点的闭合分片（无论 `discard` 还是 `summarize`）时——重建闭合 `compaction_begin` 处仍未获答的人工输入并按序唯一合并写在 `compaction_end` 之后的任何人工输入（在 `mode: "discard"` 下将该携带批次交由 `discard` 的 `[Carried user request]` 开篇规则处理，并在 `mode: "summarize"` 闭合跨度无摘要回复时配合注明缺失闭合状态的**显式降级** `buildCompactionHandoff` 开篇一并恢复）。

   SDK 能力仅按需门控对应特性：活跃 `LLMInterface` 未实现 `setHistory` 时跳过 `keep_tail` 保留与 `pre_turn` 重设历史，带内 `summarize`、`restore_state` 与 `handoff_fallback` 照常运行；嵌入方未提供支持 `setHistory` 的隔离客户端构造器时，`summarize.model` 以 `error_code: "unsupported"` 平稳回退且 `overflow_trim_head` 跳过隔离重试进入 `handoff_fallback`；自定义 `TraceSink` 无底层 Session Trace 存储时，内存态 `keep_tail`、`pre_turn`、`summarize`、`restore_state` 与 `handoff_fallback` 照常执行，仅省略跨分片磁盘切片解析与检查点落盘。

### 冷缓存 `pre_turn` 执行与持久化规则

在至少完成过一轮已提交请求的已打开上下文中，仅在普通 ReAct 回合第 `1` 次请求尝试之前（当活跃 `LLMInterface` 支持 `setHistory` 时，且绝不在回合内自动重连或 `image_rejected` 重试之间执行），若配置了 `pre_turn.mask_observations`：

1. 引擎先从 `system_config.yaml` 刷新 `compaction`（使空闲期间的配置修改生效），再检查距当前活跃模型前缀上**最近一次已向供应商发出的上游请求尝试**的 `request_end`（或派发时间戳）所经过的墙钟时间；只要经过时间严格小于 `idle_minutes * 60_000` 毫秒（`idle_minutes >= 5`，所有者选定的空闲启发式阈值——例如 `6` 分钟可覆盖 `5` 分钟缓存 TTL，若需保护 `1` 小时延长缓存则应设为 `>= 60`），`pre_turn` 保证不改动任何前缀字节。

2. 当经过的墙钟时间达到 `>= idle_minutes * 60_000` 毫秒时，引擎在规范已提交轮次列表上试算 `mask_observations`（跳过此前已掩码的带来源限定槽位）；若新节省的 Token 数严格小于 `min_savings_tokens`，`pre_turn` 不做任何操作。

3. 当两项门控同时满足且挂载了 Trace 接收器时，引擎**先写出并等待确认该回合携带新增带来源限定掩码槽位键（`masked_slots` / `stripped_image_slots`）的 `request_begin` 记录**，随后才修改内存规范轮次并重设活跃客户端历史：若持久化带掩码的 `request_begin` 失败，`pre_turn` 放弃本轮掩码并尝试持久化普通不带掩码的 `request_begin`（仅在该普通 `request_begin` 确认落盘后才以原封不动的前缀发请求；若连普通 `request_begin` 都无法落盘，则将该回合输入保留在 `carryOver` 中并在向上游派发前终止运行，确保 Trace 绝不记录缺少起始边界的输出）；一旦带掩码的 `request_begin` 落盘成功（或未挂载 Trace 接收器时直接在内存中），引擎应用掩码、重新执行线端投影并预设活跃客户端（若带掩码 `request_begin` 落盘后 `setHistory` 意外抛错，引擎发出 `request_end(status: "fatal", error_code: "invalid_input")`、将回合输入保留在 `carryOver` 中，并在下次运行时从已应用掩码的规范历史重建），同时更新估算占用值而保持 `lastRequestTotal` 不变直至下一次普通请求 `token_usage` 完成。

   一旦携带 `masked_slots` / `stripped_image_slots` 的 `request_begin` 在已打开分片上持久化，这些掩码即构成该分片时间线此位置上的已提交前缀转换——**即便该次请求尝试自身随后未能以 `completed` 结束**，Trace 重放、无损模型切换、会话分支、上下文构成拆解与后续分片轮换也一律应用这些掩码，使重启后的请求前缀与实时内存完全一致。

### 熔断器与模型切换交互

- **持久化的双计数器熔断机制**：

  - **`consecutive_summarize_failures`**：每当**自动**压缩（`reason` 为 `"context"` 或 `"turns"`）调用 `summarize` 且 `summarize` 失败时递增 `1`（记录 `last_summarize_error_code`，**即便随后的 `openNextContext()` 也以 `fatal` 失败同样照计不误**）；当 `summarize` 被熔断器自身跳过、未配置、被用户取消（`aborted`）、因进程退出修复闭合（`retryable`）或因普通请求拒绝而旁路时保持不变；当任意触发下的 `summarize` 成功、已接受的手动 `/compact` 正式启动（写出 `compaction_begin(reason: "manual")`，被 `400`/`409` 拒绝或空操作返回的 `/compact` 绝不归零）、写入 `session_update` 或 `system_config.yaml` 中已采纳的 `compaction` 配置摘要发生变更时归零。

    一旦 `consecutive_summarize_failures >= max_consecutive_failures`，后续自动压缩跳过 `summarize` 调用，直接执行确定性步骤（`mask_observations`、`keep_tail`、`restore_state`、`handoff_fallback`），并在 `compaction_end.error_code` 上标注 `last_summarize_error_code` 及说明熔断跳过的 `error_message`。

  - **`consecutive_fatal_rotations`**：每当自动压缩以 `compaction_end(status: "fatal")` 结束时独立递增 `1`（不计入用户取消 `aborted` 与进程退出修复 `retryable`），达到 `>= max_consecutive_failures` 时暂停当前打开上下文内的自动 `context` 与 `turns` 触发，并在出现 `compaction_end(status: "completed")`（当 `summarize` 失败或跳过时保留 `consecutive_summarize_failures` 不变）、已接受的手动 `/compact` 启动（`compaction_begin(reason: "manual")`）、`session_update` 或已采纳的 `compaction` 配置摘要变更时归零。

    挂载了 Session Trace 存储时，引擎在每次状态跃迁或归零时持久化轻量级的 **Session 压缩状态检查点**（记录 `consecutive_summarize_failures`、`last_summarize_error_code`、`consecutive_fatal_rotations`、`no_reclaim_armed` 与最近采纳的 `compaction` 配置摘要），使状态跨已完成分片轮换、空闲期配置修改与服务重启精确延续（无检查点文件时，如导入的外部 Trace，回退到按分片 `compaction_begin` / `compaction_end` / `session_update` 记录重放）。

- **与 [PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation) 会话内模型切换的协同**：

  所有模型切换检查首先评估目标客户端的历史预设能力（`setHistory`）：当目标客户端不支持历史预设且存在需要预设的轮次时，`"preserve"` 前置拒绝（抛出 `ModelSwitchRefusedError`，遵循 [PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation)），而 `"auto"` 即便低于预算也回退到 `"compact"`；其余情形在去重投影序列 `P` 上将 `max(lastRequestTotal, target_base_tokens + estimate(projected_P))` 与 [PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation) 定义的启用阈值、关闭阈值下的 `W - margin` 上界或无未知窗口限制进行比较：

  - **分片轮换仍处于延迟状态时的模型切换（压缩完成后 `pendingTraceRotation` 仍置位、`_002.jsonl` 尚未打开）**：目标估算 Token 数取完整首轮投影载荷（`target_base_tokens + estimate(projected_P)`，完整计入开篇、保留切片与待发输入，绝不为 `0`）。

    在 `"preserve"` 模式下，缺少必需的 `setHistory` 或达到/超出有限目标切换预算直接前置拒绝（超出预算时返回 `409 context_exceeds_target`）；否则先完成目标客户端校验与预设，以新 `session_update` 为键暂存新版本候选检查点条目（在 `session_update` 落盘前完整保留上一已提交条目不变），再向 `_001.jsonl` 追加 `session_update`。

    在 `"auto"` 模式下（延迟轮换期间按 [PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation) **绝不触发第二次 LLM 压缩**），若目标缺少 `setHistory`（将 `retained_tail` 转为有界轮次摘录）或完整投影载荷达到/超出有限目标预算，`"auto"` 将 `restore_state`、`retained_tail` 与开篇正文按目标模型的 `soft_limit` / `hard_limit` 重新裁剪（若 `minimal_total > window_ceiling` 则在改动状态前直接以 `409 context_exceeds_target` 拒绝），先校验并预设目标客户端，以新 `session_update` 为键独立暂存候选检查点条目而不覆盖上一已提交条目，最后向 `_001.jsonl` 追加 `session_update`；若在延迟轮换期间显式指定 `"compact"`（`minimal_total > window_ceiling` 时同样在改动状态前以 `409 context_exceeds_target` 前置拒绝），其首次 Trace 写入**先物化待定的 `_002.jsonl`**（经 `openPendingContext` / `rotateIfPending`，即便第二次压缩中途中断也完整保持 `_001.jsonl` 已提交闭合不变），在 `_002.jsonl` 上执行第二次压缩，并在完成后将 `_003.jsonl` 置为延迟轮换（`pendingTraceRotation = true`）。

  - **已打开分片上的模型切换（`_002.jsonl` 已落盘，已完成零轮或多轮请求）**：已落盘的分片头**绝不就地改写**。

    当目标支持 `setHistory`（或无须预设轮次）且估算 Token 严格低于预算（`"auto"`）或在预算内指定 `"preserve"` 时，无损切换留在已打开分片内，不执行 `steps`，并在执行线端投影时继承已打开分片累积的 `request_begin` 掩码（缺少必需 `setHistory` 或达到/超出有限目标预算的 `"preserve"` 前置拒绝）。

    有损压缩切换（`"compact"`，或目标缺少 `setHistory` / 估算 Token 达到或超出有限目标预算时的 `"auto"`——若 `minimal_total > window_ceiling` 则前置以 `409 context_exceeds_target` 拒绝）在 `discard` 管线上固定采用确定性 `[model_switch_from]` 上下文交接（与 [PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation) 一致，绝不清空历史，也绝不发起未配置的摘要调用）；在非 `discard` 管线上则以纯追加方式闭合当前分片（`compaction_begin` / `compaction_end` + `session_update`）：若该已打开分片已完成轮数为零（仅有失败或中止尝试），`"auto"` 跳过第二次 LLM `summarize` 并将重裁剪后的开篇与切片装入 `[model_switch_from]`；否则按目标模型容量上限执行 `steps`——**只要 `steps` 配置了未熔断的 `summarize` 且其执行模型（若配置了 `summarize.model` 则取该辅助模型，否则取原模型）可达，包括按长度压缩关闭时的 `"auto"` 回退在内均按 [PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation) 正常执行 `summarize`；不可达时统一标注封闭 AMSP `error_code: "unsupported"`（与核心 `unreachableModel` 一致，并收敛替代 [PRFC-0043](./PRFC-0043-lossless-model-switch.zh.md#reference-level-explanation) 草案中的 `"unavailable"` 占位写法以保持 `ErrorCode` 词表封闭；远端鉴权失败时为 `"auth"`）**，同时在 `[model_switch_from]` 内照常携带 `keep_tail` 与 `restore_state`（**每当目标客户端不支持 `setHistory` 时，将任何存活的 `retained_tail` 转为有界轮次摘录并令保留切片轮数为零，随后重跑完整载荷容量复核**）。

### 边界情况

- **子 Agent 记录与父级完成通知**：子 Agent 内部轮次保存在各自独立的子 Trace 分片中，绝不进入父 Session 的 `keep_tail` 或 `mask_observations`；在父分片上，父 Session 的 `run_subagent` / `input_subagent` 工具调用对与主会话 `[background_task_done]` 框架通知按时间顺序正常参与 `keep_tail` 历史（同时 `[background_task_done]` 仍排除在 `restore_state.recent_user_messages_tokens` 之外）。

- **`restore_state` 遇到未授权、已删除、符号链接、别名或二进制文件**：禁止工具/文件访问的 Session（`"Denied All"`）、自上次读取后已被删除的文件、目录、未通过包含校验或命中受保护配置/机密文件 `(dev, ino)` 标识的符号链接与硬链接别名、命中 `maskPaths` 或机密文件名的路径、含空字节（NUL）或非法 UTF-8 的文件以及图片文件，在 `restore_state` 中均静默跳过，绝不导致压缩失败。

- **短对话执行手动 `/compact`**：当手动 `/compact` 下 `keep_tail` 足以保留全部已提交轮次（`evicted_prefix` 为空）时：若存在 `>= 2` 个已提交轮次，`keep_tail` 至少淘汰最早一个规范轮次（未配置 `summarize` 时同时将当次运行的 `retained_tail` 限制在不超过 `floor(0.5 * current_committed_tokens)`）；若整个会话仅有 `1` 个已提交轮次，配置了 `summarize` 时将其移入 `evicted_prefix`，未配置 `summarize` 时按 `keep_recent_calls: 0` 与 `keep_recent_tokens: 0` 对该轮执行 `mask_observations`（若无可掩码项则将该唯一轮次淘汰至 `restore_state` + `handoff_fallback`），确保手动 `/compact` 始终取得实际推进。

## Invariants
[invariants]: #invariants

### 可缓存前缀在配置的空闲窗口内保持不变

> 无论如何配置[压缩管线](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)或[冷缓存回合前微压缩](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)，在配置的空闲过期窗口届满之前，任何原语都不会改动已打开上下文中已提交的请求前缀。

回合前[观测掩码](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)仅在普通回合首次尝试前、空闲时间已达到 `idle_minutes`（`>= 5`）且预计节省量已达到 `min_savings_tokens` 时才会执行，并在修改实时历史之前先将带来源限定的掩码槽位持久记录到 `request_begin` 上以杜绝实时前缀与恢复前缀分叉；带内 `summarize` 则将待发工具输出与压缩提示词折叠追加在原封不动的活跃客户端末尾（`overflow_trim_head` 重试在隔离临时客户端上运行）。

在有效缓存窗口内改动前缀字节会破坏上游提示词缓存命中资格，使长窗口会话的输入 Token 成本成倍增加。

### 已关闭 Trace 分片保持不可变且不复制历史轮次

> 无论[观测掩码](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)或[保留尾部](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)在轮换时如何裁剪历史，已关闭 Trace 分片上落盘的 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 记录始终逐字节保持不变，轮换后的新 Trace 分片仅通过[跨分片保留切片指针](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)引用保留轮次，绝不复制历史轮次记录。

一个 Trace 分片记录一个模型上下文，历史读取器按序拼接同一 Session 的所有分片以还原对话。

改写已关闭分片或已落盘分片头会破坏审计可追溯性，而把 `model_msg` 行复制进轮换后的新分片则会导致前端重复渲染消息气泡并扭曲基于消息的上下文容量估算。

### 物化切片维持工具配对、角色交替与模型投影

> 每当[跨分片保留切片指针](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)在实时轮换或恢复重放期间物化[保留尾部](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)时，保留历史中的每个工具调用都与其输出严格保持一对一配对，非空的预设客户端历史始终以用户轮次开头并以助手轮次结尾，且每条保留记录都经由面向当前活跃模型的[线端投影](./PRFC-0043-lossless-model-switch.zh.md#guide-level-explanation)完成适配。

`keep_tail` 按每个轮次独占其配对 `tool_call_output` 的工具闭合规范轮次切分，在零或非零本地轮次乘零或非零保留轮次的全部四种组合下恰好插入一次上下文开篇，将最终尾随 `tool_call_output` 批次排在待发用户输入头部而不让预设历史停在 `role: "user"`，仅替换掩码输出内容而不删除 `tool_call_output` 记录，并将整段衔接后的历史与待发输入一并投影到接收方模型。

破坏工具配对、违反角色交替、丢失纯摘要开篇或混入异源供应商签名，都会造成上下文丢失或导致下一轮请求立即遭到 HTTP `400` 拒绝。

### 状态恢复遵守规范路径限制与机密排除规则

> 无论被淘汰的工具调用或 Session 暂存区中出现过何种路径，[工作状态恢复](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)仅读取获授权且严格位于允许的工作区或暂存区根目录之内的常规文本文件，并始终强制执行已配置的[沙箱](./PRFC-0009-sandbox.zh.md#reference-level-explanation)掩码路径过滤与机密存储排除。

`restore_state.recent_files` 与 `restore_state.scratchpad_files` 在 Session 策略禁止工具访问（`"Denied All"`）时整体跳过文件恢复，统一经由 Session 的受限文件能力读取并配合文件描述符校验确认规范根目录包含关系，拒绝符号链接及指向受保护配置或机密文件的硬链接别名，在不经过操作系统命令包装器的预设下同样执行已持久化的 `maskPaths`，跳过非文本文件，并按不区分大小写的方式排除 `.project_config.toml` 与 `.vault.toml`。

若允许未授权读取、越界别名访问或先检查后打开的符号链接替换，宿主机文件或机密凭据就会在压缩期间泄露进 Trace 分片与上游模型上下文。

### 每次轮换在无需模型调用的前提下将开篇状态限制在可用余量内

> 即便省略摘要步骤、摘要发生溢出或触发了[压缩熔断器](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)，只要最小不可淘汰首轮请求载荷（静态系统提示词、工具定义、必选开篇内容与组装后的首轮用户输入）完整容纳于当前有效[压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)及窗口[压缩预留](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)之下，任何非丢弃模式的[压缩管线](./PRFC-0046-configurable-compaction.zh.md#guide-level-explanation)都会将首轮完整请求载荷限制在该上限之内，并在无需模型调用的情况下生成合法的上下文开篇输入。

隐式兜底的 `handoff_fallback` 保证了当 `summarize` 缺省或失败时仍有确定性开篇，完整载荷迭代裁剪阶梯在闭合时刻以及首轮提交前收到新输入时重新度量系统提示词与工具开销、实际开篇尾行、存活的 `restore_state` 与 `retained_tail` 以及组装后的首轮输入，而当仅必选载荷自身已超出触发线或有限窗口上界时，持久化零回收防抖守卫与确定性溢出拒绝可在不丢失待发用户输入的前提下杜绝无限压缩死循环。

缺少这些边界，零 LLM 管线或降级轮换就可能让新上下文丢失任务状态、发出必定超限的首轮请求，或使 Session 陷入新分片首轮立即重复压缩的死循环。

## Drawbacks
[drawbacks]: #drawbacks

- 相比简单的双模式枚举，引入 `steps` 与 `pre_turn` 扩大了 Agent 配置模式与静态校验器的覆盖面。

- 启用 `keep_tail` 后，Session 恢复与上下文构成拆解除读取最新分片外还需读取最多四个不可变前序分片；同时非 `discard` 闭合会在 Session 的 Trace 文件旁暂存一份轻量级闭合检查点。

- `restore_state.recent_files` 与 `keep_tail` 会让轮换后的分片以比纯文字摘要更大的初始提示词起步，用后续每轮更多的缓存读取 Token 换取压缩后更少的重复读文件轮次。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **提供压缩插件或自定义 JavaScript/Python 钩子**。未采用：压缩直接控制客户端历史配对、提示词缓存前缀布局、Trace 分片边界以及确定性恢复重放。

  在这一接缝运行用户自定义代码会制造不可恢复的重放分叉与安全攻击面，而五种内置 YAML 原语已能声明式地表达所有主流已发表策略。

- **只提供命名策略预设（`strategy: "codex" | "pi" | "swe-agent"`）**。固定预设把正交选择绑死在一起——所有者无法在不新增硬编码预设的前提下将 `ACON` 辅助模型摘要、`restore_state.running_background_tasks` 与 `post_turn_ratio` 组合使用。

  正交原语可自由组合，前端仍可提供将对应 YAML 块写入配置页的界面模板。

- **不对 `steps` 顺序设限**。允许 `[summarize, keep_tail]` 或 `[restore_state, keep_tail]` 只会制造无意的尾部重复而不增加表达能力，因为唯一有意义的顺序选择是 `mask_observations` 排在 `keep_tail` 之前（先缩减输出再算 Token 预算）还是之后（先截取原始轮次再掩码）。

  强制执行四阶段单调顺序可在保留该选择的同时静态拦截错序管线。

- **将 `keep_tail` 记录复制进 `_002.jsonl` 并附加 `replayed: true` 标记**。这会向 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 的 `model_msg` 载荷新增线路与 Trace 字段，在高频滑动窗口轮换下增大磁盘占用，并迫使所有 Trace 读取器、导出器与分页扫描器逐处过滤复制行。

  在分片头开篇内使用绑定来源且基于已提交轮次序号的跨分片保留切片指针，无需新增任何 `AmspRecord` 类型、`model_msg` 字段或 `ErrorCode` 值（仅在 `request_begin` 上为辅助/隔离压缩请求与冷缓存 `pre_turn` 掩码提供可选单次尝试归属字段），同时让每个分片保持零复制。

- **将 `restore_state` 拆成 `[context_summary]` 之后的独立合成用户/助手轮次注入**。独立合成轮次要么会在 Web App 中渲染成多余对话气泡，要么需要新增前端隐藏规则。

  直接将 `restore_state` 章节组装进 `[context_summary]` 可复用可展开压缩横幅，使 `[context_summary]` 自身保持自包含而不引入额外合成轮次（仅在配置了 `keep_tail` 时按需解析最多四个前序分片），并在每个分片上一次性固定提示词前缀。

- **在每轮请求前无条件执行 `mask_observations`**。SWE-agent 最初在提示词缓存出现之前采用逐轮滑动窗口掩码；在现代带缓存的模型接口上，每轮改写第 `N - 10` 轮会在每次请求上破坏第 `N - 10` 轮之后的缓存命中资格。

  将 `mask_observations` 严格限制在分片轮换（`steps`）与所有者选定的空闲窗口之后（受 `idle_minutes >= 5` 与 `min_savings_tokens` 门控的 `pre_turn`；若需保护更长留存期的缓存则设为不低于对应供应商的缓存留存窗口），既能收获 Token 节省，又不会在所配置的空闲窗口内改动请求前缀。

## Prior art
[prior-art]: #prior-art

- **Claude Code** 组合了四套机制：冷缓存微压缩（`CACHED_MICROCOMPACT`，仅在满足空闲缓存过期阈值且至少可节省 `20,000` Token 时清理旧工具结果）、先剥离 `<analysis>…</analysis>` 思考草稿再输出 `<summary>` 的缓存安全分叉全量压缩、压缩后自动恢复最多 `5` 个近期文件（单文件 `5K` Token、总计 `25K` Token）及计划/任务状态，以及连续失败 `3` 次即触发的熔断器（`MAX_CONSECUTIVE_AUTOCOMPACT_FAILURES`）。

- **OpenAI Codex CLI** 通过 `model_post_turn_compact_threshold_percent` 在回合结束后主动触发压缩，裁剪较早的函数调用历史，在压缩请求遭遇上下文溢出错误时从头部迭代丢弃最早历史项重试，并在摘要旁附带恢复最多 `20,000` Token 的近期用户消息原文。

- **pi coding agent** 在轮次边界处切分历史，使近期 `keepRecentTokens`（默认 `20,000`）的轮次保持原样，仅由 LLM 摘要淘汰前缀，并提供 `/compact [focus]` 支持按指令聚焦的手动压缩。

- **SWE-agent 与 JetBrains Research（《The Complexity Trap》，NeurIPS 2025 Workshop）** 表明，在滑动窗口上执行零 LLM 观测掩码（`LastNObservations`）并对重复文件视图去重，在配合提示词缓存摊销执行时，在软件工程基准测试上能够以约一半的 Token 成本达到或超过 LLM 摘要的表现。

- **OpenHands** 支持可组合的 Condenser 管线，将摊销遗忘事件窗口、观测掩码与 LLM 状态摘要串联组合。

- **ACON（Kang et al., 2025）** 使用轻量辅助模型配合结构化状态模板压缩长程 Agent 历史，显式保留失败尝试与错误计数，避免主 Agent 重复走入死胡同。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

无。

## Future possibilities
[future-possibilities]: #future-possibilities

- **Agent 设置页一键模板**：在「运行参数」标签页提供起始模板按钮（「默认」、「滑动窗口」、「零 LLM 裁剪」、「轻量模型检查点」），点击后填入对应的 `compaction` YAML 配置块供所有者审阅与微调。

- **按模型覆写压缩管线**：沿 [PRFC-0045](./PRFC-0045-model-compaction-threshold.zh.md#future-possibilities) 的方向扩展，使同一个 Agent 可以在固定单价的 1M 模型上使用零 LLM 裁剪，而在 100K 分档加价模型上切换为高压缩率摘要管线。

- **对接服务端压缩端点**：对于提供原生服务端加密上下文压缩接口的供应商（如 OpenAI `/responses/compact`），后续可作为 `summarize` 内部的传输优化接入，无需改动 YAML 原语设计。

---

## Changes

### v1.0.0

- 初始版本。
