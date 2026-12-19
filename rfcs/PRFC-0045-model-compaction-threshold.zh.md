# PRFC-0045 会话压缩阈值

[English](PRFC-0045-model-compaction-threshold.md)

- Feature Name: `session-compaction-threshold`
- Start Date: 2026-12-01
- Category: Harness / Agent

## Summary
[summary]: #summary

本 RFC 让 Session 的压缩阈值在 Agent 未设置时自动取值：这个数在使用时按服务该 Session 的模型推导，不再写进 Agent 的配置。

默认情况下，上一次请求上报的总 Token 数在常规轮次检查点达到 `min(256,000, W - reserve(W))` 时，Session 触发压缩，其中 `W` 为当前运行模型的上下文窗口。

这正是如今所有未存值的 Agent 实际使用的阈值，所以自动模式不改变任何运行中 Session 的触发点。

Agent 的 `compaction.max_context_length` 保持可选，新建 Agent 不再写入 `256000`。

填写正整数时含义不变：手动阈值，和现在一样受窗口限制。

`-1`（或磁盘上既有的非正数）仍表示关闭按上下文长度的压缩。

已预置的 Agent（`256000` 或 `128000`）保留存着的值，直到所有者执行「更新内核」或清空该字段；本就省略了 `max_context_length` 的 Agent 立即适用自动规则。

变化在于这个数放在哪里：它按当前运行的模型计算、显示为自动，设置过手动值的所有者也能回到自动。

## Motivation
[motivation]: #motivation

### 默认值被当作所有者的选择存了下来

Session 在上一次请求达到 Agent 的 `compaction.max_context_length` 时压缩。

新建 Agent 的 `system_config.yaml` 会写入 `256000`，磁盘上无从区分这个预置值与所有者亲手填的值。

Agent 设置页把 `256000` 显示成所有者设置的数，所有者一旦改过它，除了再手动填回预置值，就没有办法回到默认。

默认值本身也被冻结在迄今创建的每个 Agent 里：要改默认值，就得改写所有者可能手工编辑过的文件。

### 显示的数不是生效的数

模型的上下文窗口把存着的数限制在「窗口减去压缩预留」以内：预留量取窗口的八分之一，钳制在 8,192 到 32,768 Token 之间，且不超过窗口的一半。

这个限制在 288,768 Token 以下起作用，即 256,000 加上最大预留量。

在 200K 窗口的模型上，预置的 `256000` 实际按 175,000 生效；在 32K 的本地模型上按 24,576 生效。

输入框的小窗口提示随后会告诉所有者，模型窗口小于「他们的」阈值，尽管他们从未设置过阈值。

### 阈值属于当前运行的模型

一个 Agent 会运行多个模型，会话内切换模型或上下文轮换都会让 Session 从一个模型换到另一个。

借由窗口上限，生效阈值本就取决于当前模型的窗口；存着的数只是看起来不是这样。

把自动值定为规则后，所有读取方（Agent 的压缩检查、Session 的上下文报告与输入框上下文圆环）都能从同一个模型条目算出同一个数。

pi、Codex 与 Gemini CLI 都按当前模型的窗口计算触发点，详见 [Prior art](#prior-art)。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **压缩阈值**：主会话最近一次已完成常规请求上报的总 Token 数（`token_usage.request.total`，即提示词加输出）达到或超过（`>=`）多少时，Session 在轮次检查点触发上下文压缩。

- **压缩预留**：压缩在窗口之下保留的余量。

  取 `floor(W / 8)`，先钳制在 `[8,192, 32,768]`，再以 `floor(W / 2)` 为上限（因此 4,096 至 16,383 的可用窗口保留一半窗口）。

- **自动压缩阈值**：`min(256,000, W - reserve(W))`，其中 `W` 为服务当前上下文的模型窗口。

  Agent 未设置 `max_context_length` 时生效。

- **手动压缩阈值**：Agent 上为正整数的 `compaction.max_context_length`。

  它取代自动阈值，仍受「窗口减去窗口的预留量」限制。

### 常见窗口的阈值

| 上下文窗口 | 预留量 | 自动 |
| --- | --- | --- |
| 1,000,000 | 32,768 | 256,000 |
| 262,144 | 32,768 | 229,376 |
| 200,000 | 25,000 | 175,000 |
| 32,768 | 8,192 | 24,576 |
| 无可用窗口（按 128,000 假定） | 16,000 | 112,000 |

窗口达到 288,768 Token 及以上时，阈值取到 256,000 这个上限。

### 保持自动阈值

新建 Agent 不再带 `max_context_length`：

```yaml
compaction:
  max_session_turns: -1
  mode: summarize
  # prompt、max_rounds、reminder 与 handoff_note 照旧
```

阈值跟随当前上下文所用的模型。

Session 的上下文从 200K 窗口的模型轮换到 1M 窗口的模型后，下一次压缩检查时阈值从 175,000 变为 256,000。

Agent 设置页「运行参数」标签中，「上下文 Token 阈值」留空即表示自动。

该字段显示「自动」而不是一个数，因为这个数取决于每个 Session 运行的模型。

输入框的上下文面板把压缩阈值画在该 Session 模型的自动阈值处。

### 设置手动阈值

正数的用法与现在相同：

```yaml
compaction:
  max_context_length: 600000
```

在 1M 窗口的模型上，这会在 600,000 时压缩，高于自动阈值的上限。

在 200K 窗口的模型上，同一个值和现在一样被限制为 175,000。

`-1` 关闭按上下文长度的压缩，`max_session_turns` 仍然生效。

在上下文面板上拖动压缩阈值会写入手动值，与现在相同。

确认弹窗增加一个回到自动阈值的选项，选中后删除该键。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 阈值推导

设解析后的模型条目可用整数上下文窗口为 `W = floor(context_window)`（`context_window` 缺省或小于 `4,096` 时按 `128,000` 假定，在核心层、服务端报告与 Web 面板间统一遵循同一可用窗口规则）。

结合从 Agent `system_config.yaml` 读取的 `max_context_length`：

```text
reserve(n) = min(floor(n / 2), min(32768, max(8192, floor(n / 8))))
disabled   = max_context_length !== undefined && max_context_length <= 0
manual     = min(max_context_length, W - reserve(W))；当 max_context_length > 0
automatic  = min(256000, W - reserve(W))
```

预留量公式与现行压缩完全一致，单次请求的 `max_tokens` 输出钳制仍仅按 `W` 独立计算。

缺省 `max_context_length` 时，不会在套用窗口上限之前替换成某个固定数：缺省即自动，`256,000` 这个上限属于自动规则，而不属于 Agent 的配置。

### 读取阈值的地方

所有读取阈值的地方都对当前生效 `(provider, model_id)` 条目的 `context_window` 套用同一条规则（缓存键除 Agent 配置外还须包含该条目的窗口）：

- **Agent 的压缩检查**在每个常规轮次检查点读取当前上下文 `(provider, model_id)` 条目，对主会话最近一次已完成常规请求上报的 `token_usage.request.total`（`> 0` 时）判定 `lastRequestTotal >= threshold`（保持 `compaction_begin.reason = "context"`）；模型切换或上下文轮换提交后，阈值随之同步更新，编辑该条目的窗口则在下一个检查点生效。

- **Session 的上下文报告与输入框上下文面板**统一按 `4,096` 可用窗口下限返回并展示当前模型的阈值模式（`automatic`、`manual` 或 `disabled`）与解析后的整数 Token 阈值，关闭或不可用时绝不回退显示过期的本地旧数值。

窗口经由服务端按模型目录写入的 Project 配置传给 Agent，核心阈值计算不读取任何硬编码模型 ID 或厂商名；单纯编辑阈值或窗口不会改动模型可见的提示词与工具 Schema，在实际触发压缩前完整保留上游提示词缓存。

输入框的窗口提示只对手动值触发，因为自动阈值总在窗口之内。

### Agent 配置

`compaction.max_context_length` 在 `system_config.yaml` 中仍是可选整数：正整数表示手动 Token 阈值，`-1` 关闭按上下文长度的压缩（磁盘上既有的 `<= 0` 值同样按关闭读取），写入时拒绝小数或非整数。

向 `PUT /api/projects/:projectId/agents/:agentId/config` 发送 `config.compaction.maxContextLength: null`（或在「运行参数」标签把「上下文 Token 阈值」留空）会从 `system_config.yaml` 删除 `max_context_length`，让该 Agent 旗下会话回到自动阈值；增量更新中省略 `maxContextLength` 则保持原有 YAML 键值不变。

### 已有的 Agent 与 Project

新建 Agent 不再写入 `max_context_length`。

预置的 runtime 标签因此改变，`kernel_version` 随之前进；执行「更新内核」时，仍匹配某个历史默认种子的未编辑 runtime 标签会重写并删除 `max_context_length`。

所有者改过的 runtime 标签整体保留，其中存着的 `256000` 或 `128000` 仍作为手动阈值生效，直到所有者清空该字段或在上下文面板弹窗中切回自动；磁盘上原本就省略了 `max_context_length` 的既有 Agent 则直接适用自动规则。

存着的 `256000` 在任何窗口上都与自动规则得出同一个数，所以在所有者操作之前，唯一可见的差别是设置页与上下文面板报告的模式。

### 边界情况

- **提示词与总量**：触发条件比较的是最近一次已完成常规请求含输出的总量（`>=`），因此往往在提示词本身达到阈值之前略早触发。

- **大的工具结果**：预留只是余量，不是发请求前的硬性拦截上限。

  若一轮新增输入超过预留量，可能在下一个检查点之前让请求超出窗口；供应商按原样拒绝的请求仍会交接上下文。

- **未知窗口**：没有可用 `context_window`（`< 4,096` 或未设置）的条目与现在一样按假定的 `128,000` 推导。

- **按轮数压缩**：`max_session_turns` 不受影响。

- **同一模型经不同供应商接入**：窗口归属每个 `(provider, model_id)` 条目，提供更小窗口的供应商行会更早压缩。

## Invariants
[invariants]: #invariants

### 压缩始终在窗口之下留出预留

> 无论已启用的阈值是自动推导还是手动设置，[压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation) 绝不超过解析后的上下文窗口减去其 [压缩预留](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)。

阈值离窗口比预留量更近时，请求可能在压缩触发前就超出窗口，或者让摘要请求自身空间受挤。

手动路径保留既有的 `W - reserve(W)` 上限，自动路径从不超过它。

### 自动阈值从不写入配置

> Harness 的任何部分都不会把 [自动压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation) 写进 Agent 的配置，因此没有 `max_context_length` 的 Agent 在所有者设置之前始终保持自动。

存下来的默认值与所有者的选择无从区分，这正是本 RFC 要消除的问题。

预置、更新内核、Agent 配置 API 与上下文面板要么让该键保持缺省，要么写入所有者填的值。

### 阈值跟随当前模型

> 无论 Agent 在哪些模型之间切换，开启按长度压缩且未设置 [手动压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation) 的 Session 始终从服务其当前上下文的模型条目取得 [自动压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)。

存在 Agent 上的一个数，不可能适合该 Agent 运行的每一种窗口。

Agent 配置决定按长度压缩是自动、手动还是关闭，当前模型条目的窗口决定自动阈值落在哪里。

## Drawbacks
[drawbacks]: #drawbacks

- 自动模式沿用现在的数值，1M 窗口的模型仍只用到约四分之一窗口就压缩。

  想在压缩前保留更多上下文的所有者，和现在一样设置手动值。

- 既有 Agent 保留预置的值并显示为手动，直到所有者执行「更新内核」或清空该字段。

- 设置页与上下文面板多了一种需要说明的状态：手动与关闭之外的自动。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **只用窗口减预留，像 pi 那样**。1M 窗口的模型会在 967,232 而不是 256,000 时压缩。

  这会一次性改变所有运行中 Session 的费用与行为：缓存过期后的请求要按完整输入单价为接近四倍长的前缀付费，部分模型在超长上下文深处回答质量也会下降。

  保留 `256,000` 上限，让自动模式只改变这个数归谁所有，而不改变数值本身；是否提高上限，留给之后能说明适用哪些模型的设计。

- **取窗口的固定比例，像 Codex 与 Gemini CLI 那样**。比例在大窗口上空着不用的部分比固定预留更多。

  Gemini CLI 默认的 0.5 会让 1,048,576 Token 的模型到 524,288 Token 才压缩。

- **在 `.project_config.toml` 里按模型设置 `max_context_length`**。这能解决 Agent 与模型错位的问题，但目录里每一行都要在已有的窗口旁再手工维护一个数。

- **手动值只能调低自动阈值**。Codex 对配置的上限就是这样处理的。

  现在正数的含义是「在这里压缩」，为 1M 模型调高过它的所有者会悄悄失去这部分空间。

  保持原含义，现有设置都不受影响。

- **把存着的 `256000` 或 `128000` 读作自动**。预置值与所有者的选择无从区分，有意的设置会被悄悄改掉。

- **一次性迁移 Agent 配置**。迁移会改写所有者可能手工编辑过的文件。

- **维持现状**。预置值仍与所有者的选择无从区分，不改写每个 Agent 的文件就无法调整默认值，改过该字段的所有者也回不到默认。

## Prior art
[prior-art]: #prior-art

- **pi coding agent** 在 `contextTokens > contextWindow - reserveTokens` 时压缩，`reserveTokens` 默认为 16,384。

  它的压缩设置提供按模型的 `compaction.modelOverrides["provider/modelId"]`，文档示例为 1M 窗口的模型预留 400,000 Token，使其到 600K 以上才开始压缩。

- **Codex CLI** 把 `auto_compact_token_limit` 设为模型上下文窗口的 90%，若按模型配置的上限更低则取该上限。

- **Gemini CLI** 在历史达到 `model.compressionThreshold` 乘以模型 Token 上限时压缩，默认值为 0.5。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

无。

## Future possibilities
[future-possibilities]: #future-possibilities

- **按模型的手动阈值**。在 `[[models]]` 中加一个类似 pi `modelOverrides` 的字段，手动值就能只作用于一个模型，不随 Agent 带到其他模型。

- **感知计费的自动上限**。若模型条目日后记录长上下文阶梯费率，之后的计费设计可以让自动阈值停在模型第一条加价分档线之下一个预留量处，并让固定单价的大窗口模型用上更多窗口，而不改变手动与关闭两种阈值。

- **每次请求前检查**。pi 还会在每次请求前按估算值检查一次，能在大的工具结果让请求超出窗口之前发现它，而不是之后。

---

## Changes

### v1.0.0

- 初始版本。
