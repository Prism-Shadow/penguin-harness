# PRFC-0045 会话压缩阈值

[English](PRFC-0045-model-compaction-threshold.md)

- Feature Name: `session-compaction-threshold`
- Start Date: 2026-12-01
- Category: Harness / Agent
- 相关：[PRFC-0041](./PRFC-0041-tiered-cache-pricing.zh.md)「缓存写入与阶梯上下文模型计费」（[Prism-Shadow/penguin-harness#1981](https://github.com/Prism-Shadow/penguin-harness/pull/1981)）

## Summary
[summary]: #summary

本 RFC 让 Session 的压缩阈值由服务它的模型推导，不再取 Agent 上的一个固定数。

默认情况下，上一次请求上报的总 Token 数在常规轮次检查点进入模型上下文窗口的压缩预留范围时，Session 就触发压缩。

若模型计费声明了[长上下文阶梯费率](./PRFC-0041-tiered-cache-pricing.zh.md#guide-level-explanation)，且第一条可用加价分档线早于窗口，则改为进入该分档线的预留范围时触发压缩。

Agent 的 `compaction.max_context_length` 保持可选，新建 Agent 不再写入 `256000`。

填写正整数时含义不变：手动阈值，和现在一样受窗口限制。

`-1`（或磁盘上既有的非正数）仍表示关闭按上下文长度的压缩。

已在盘上的预置 Agent（`256000` 或 `128000`）与三桶模型条目保持现在的阈值，直到所有者执行「更新内核」、清空该字段或更新模型条目的计费格式；本就省略了 `max_context_length` 的 Agent 则在四桶与未配置价格的模型行上立即适用自动规则。

按此规则，Gemini 3.1 Pro 在 175,000 Token 时压缩，低于它超过 200K 后的加价档；没有分档的 1M 窗口模型在 967,232 Token 时压缩，不再是 256,000。

## Motivation
[motivation]: #motivation

### 大多数模型的阈值由 Agent 上的一个设置决定

Session 在上一次请求达到 Agent 的 `compaction.max_context_length` 时压缩。

新建 Agent 的 `system_config.yaml` 会写入 `256000`，没有该键的 Agent 也回落到同一个数。

模型的上下文窗口只把这个数限制在「窗口减去压缩预留」以内：预留量取窗口的八分之一，钳制在 8,192 到 32,768 Token 之间，且不超过窗口的一半。

这个限制只在 288,768 Token 以下起作用，即 256,000 加上最大预留量。

在内置模型目录中，带上下文窗口的绝大多数行都达到或超过这个大小，其中大部分在 1,000,000 Token 及以上。

对这些行来说，无论运行哪个模型，阈值都是 `256000`。

### 固定数既管不住阶梯费率，也用不满窗口

`256000` 这个值是参照三家厂商的长上下文分档线选出的：OpenAI 的 272K、Gemini 3.1 Pro 的 200K 与 MiniMax M3 的 512K。

若不把固定单价 1M 模型也压在极小比例的窗口内，一个固定数就不可能低于所有模型的加价分档线，而 `256000` 目前至少高于其中两条：

- **Gemini 3.1 Pro** 的窗口为 1,048,576 Token，提示词超过 200K 后单价上调。

  默认 Agent 会把提示词超过 200,000 直至 256,000 的每次请求都按高档计费。

- **Claude Haiku 5.5** 的窗口为 1,000,000 Token，提示词超过 100K 后按 5 倍计费。

  默认 Agent 在提示词超过 100,000 直至 256,000 的每次请求上都付这笔加价。

在 OpenAI 的分档线之下，余量也很薄。

GPT-5.x 与 GPT-6 的行在 `256000` 与 272K 分档线之间只留了 16,000 Token，是窗口限制所留预留量的一半。

一轮在略低于 256,000 时结束后，再来一个大的工具结果就可能越线。

没有分档的模型则损失了容量。

1,000,000 Token 的模型只用到约四分之一的窗口就压缩，长 Session 摘要与轮换上下文的次数约为窗口所需的四倍。

这个设置挂的位置也不对。

Agent 对它运行的每个模型都用同一个数，为一个固定单价的 1M 模型调高它，Claude Haiku 5.5 也会跟着调高。

### 其他 Agent 按模型推导阈值

pi、Codex 与 Gemini CLI 都按当前模型的窗口计算触发点，详见 [Prior art](#prior-art)。

三者都不读阶梯费率。

等 [PRFC-0041](./PRFC-0041-tiered-cache-pricing.zh.md#reference-level-explanation) 把分档写进模型目录与 `.project_config.toml`，PenguinHarness 就能读。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **压缩阈值**：主会话最近一次已完成常规请求上报的总 Token 数（`token_usage.request.total`，即提示词加输出）达到或超过（`>=`）多少时，Session 在轮次检查点触发上下文压缩。

- **压缩预留**：压缩在某个界限之下保留的余量。

  取 `floor(界限 / 8)`，先钳制在 `[8,192, 32,768]`，再以 `floor(界限 / 2)` 为上限（因此 4,096 至 16,383 的小窗口保留一半窗口）。

- **压缩上界**：模型上下文窗口与其[长上下文阶梯费率](./PRFC-0041-tiered-cache-pricing.zh.md#guide-level-explanation)第一条可用加价分档线（`above_prompt_tokens >= 4,096` 且至少一个桶单价高于基础档）中较小的一个。

  采用四桶固定单价或未配置价格的模型以窗口为上界。

- **自动压缩阈值**：上界减去按该上界算出的预留量（PRFC-0041 之前的三桶模型行保持 `min(256,000, W - reserve(W))`）。

  Agent 未设置 `max_context_length` 时生效。

- **手动压缩阈值**：Agent 上为正整数的 `compaction.max_context_length`。

  它取代自动阈值，仍受「窗口减去窗口的预留量」限制。

### 常见模型的阈值

| 模型 | 上下文窗口 | 第一档 | 现在 | 自动 |
| --- | --- | --- | --- | --- |
| Claude Haiku 5.5 | 1,000,000 | 超过 100,000 | 256,000 | 87,500 |
| Gemini 3.1 Pro | 1,048,576 | 超过 200,000 | 256,000 | 175,000 |
| GPT-6.1 Sol | 1,050,000 | 超过 272,000 | 256,000 | 239,232 |
| 1M 窗口，无分档 | 1,000,000 | 无 | 256,000 | 967,232 |
| 200K 窗口，无分档 | 200,000 | 无 | 175,000 | 175,000 |
| 无可用窗口 | 按 128,000 假定 | 无 | 112,000 | 112,000 |

三个有分档的模型都在加价档之下留出一个预留量就压缩。

Gemini 3.1 Pro 的压缩点与 200K 窗口的模型相同，因为第一档让 200,000 成了它的上界。

无分档的 1M 模型几乎用满整个窗口。

无分档且窗口小于 288,768 Token 的模型，阈值与现在相同。

### 保持自动阈值

新建 Agent 不再带 `max_context_length`：

```yaml
compaction:
  max_session_turns: -1
  mode: summarize
  # prompt、max_rounds、reminder 与 handoff_note 照旧
```

阈值跟随当前上下文所用的模型。

Session 的上下文从 Gemini 3.1 Pro 轮换到一个固定单价的 1M 模型后，下一次压缩检查时阈值从 175,000 变为 967,232。

Agent 设置页「运行参数」标签中，「上下文 Token 阈值」留空即表示自动。

该字段显示「自动」而不是一个数，因为这个数取决于每个 Session 运行的模型。

输入框的上下文面板把压缩阈值画在该 Session 模型的自动阈值处。

### 设置手动阈值

正数的用法与现在相同：

```yaml
compaction:
  max_context_length: 600000
```

在 Gemini 3.1 Pro 上，这会在 600,000 时压缩，有意接受 200K 以上的单价。

在 200K 窗口的模型上，同一个值和现在一样被限制为 175,000。

`-1` 关闭按上下文长度的压缩，`max_session_turns` 仍然生效。

在上下文面板上拖动压缩阈值会写入手动值，与现在相同。

确认弹窗增加一个回到自动阈值的选项，选中后删除该键。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 阈值推导

设解析后的模型条目可用整数上下文窗口为 `W = floor(context_window)`（`context_window` 缺省或小于 `4,096` 时按 `128,000` 假定，在核心层、服务端报告与 Web 面板间统一遵循同一可用窗口规则）。

在读取期执行 `input <- cache_write` 归一化之前，先按原始存储的 `pricing` 结构分类：

- **存量三桶条目**：存在 `pricing` 表，省略了 `input` 且未声明 `tiers`。

- **现行或未配置价格条目**：`pricing` 显式包含 `input`（无论是否带 `tiers`），或 `pricing` 缺省（或仅配置输出单价）。当存在 `tiers` 时，记满足 `above_prompt_tokens >= 4,096` 且至少一个桶单价高于基础档的最小阈值为 `T`（无符合条件分档时记为缺省）。

结合从 Agent `system_config.yaml` 读取的 `max_context_length`：

```text
reserve(n) = min(floor(n / 2), min(32768, max(8192, floor(n / 8))))
disabled   = max_context_length !== undefined && max_context_length <= 0
manual     = min(max_context_length, W - reserve(W))；当 max_context_length > 0
legacyAuto = min(256000, W - reserve(W))；存量三桶条目
ceiling    = min(W, T)；T 缺省时为 W
automatic  = 存量三桶条目取 legacyAuto，其余取 ceiling - reserve(ceiling)
```

预留量公式与现行压缩完全一致，单次请求的 `max_tokens` 输出钳制仍仅按 `W` 独立计算而不受 `T` 影响。

由于整数 `n >= 4,096` 上 `n - reserve(n)` 随 `n` 单调不减，`ceiling - reserve(ceiling)` 恒等于 `min(W - reserve(W), T - reserve(T))`，绝不超出既有窗口上限。

低于 `4,096` Token 的分档线按与 `MIN_USABLE_CONTEXT_WINDOW` 相同的规则忽略，非加价分档（各桶单价相等或降价）也不会压低 `ceiling`。

现行格式条目不再保留固定全局默认数：缺省 `max_context_length` 表示自动，而不是 `256,000`。

### 读取阈值的地方

所有读取阈值的地方都对当前生效 `(provider, model_id)` 条目的 `context_window` 与原始 `pricing` 结构套用同一条规则（缓存键必须同时包含计费/分档身份，而不能只看 `context_window`）：

- **Agent 的压缩检查**在每个常规轮次检查点读取当前上下文 `(provider, model_id)` 条目，对主会话最近一次已完成常规请求上报的 `token_usage.request.total`（`> 0` 时）判定 `lastRequestTotal >= threshold`（保持 `compaction_begin.reason = "context"`）；模型切换或上下文轮换提交后，阈值随之同步更新。

- **Session 的上下文报告与输入框上下文面板**统一按 `4,096` 可用窗口下限返回并展示当前模型的阈值模式（`automatic`、`manual` 或 `disabled`）与解析后的整数 Token 阈值，关闭或不可用时绝不回退显示过期的本地旧数值。

窗口与分档线经由服务端按模型目录写入的 Project 配置传给 Agent，核心阈值计算不读取任何硬编码模型 ID 或厂商名；单纯编辑阈值或单价不会改动模型可见的提示词与工具 Schema，在实际触发压缩前完整保留上游提示词缓存。

输入框的窗口提示只对手动值触发，因为自动阈值总在窗口之内。

### Agent 配置

`compaction.max_context_length` 在 `system_config.yaml` 中仍是可选整数：正整数表示手动 Token 阈值，`-1` 关闭按上下文长度的压缩（磁盘上既有的 `<= 0` 值同样按关闭读取），写入时拒绝小数或非整数。

向 `PUT /api/projects/:projectId/agents/:agentId/config` 发送 `config.compaction.maxContextLength: null`（或在「运行参数」标签把「上下文 Token 阈值」留空）会从 `system_config.yaml` 删除 `max_context_length`，让该 Agent 旗下会话回到自动阈值；增量更新中省略 `maxContextLength` 则保持原有 YAML 键值不变。

### 已有的 Agent 与 Project

新建 Agent 不再写入 `max_context_length`。

预置的 runtime 标签因此改变，`kernel_version` 随之前进；执行「更新内核」时，仍匹配某个历史默认种子的未编辑 runtime 标签会重写并删除 `max_context_length`。

所有者改过的 runtime 标签整体保留，其中存着的 `256000` 或 `128000` 仍作为手动阈值生效，直到所有者清空该字段或在上下文面板弹窗中切回自动；磁盘上原本就省略了 `max_context_length` 的既有 Agent 则直接适用自动规则。

原始存储计费仍为 [PRFC-0041](./PRFC-0041-tiered-cache-pricing.zh.md#reference-level-explanation) 之前三段式（无 `input` 键且无 `tiers`）的模型条目不携带分档信息，其自动阈值保持 `min(256000, W - reserve(W))`，直到单独编辑该行计费或执行「恢复默认」将其升级为四桶结构（修改模型其他字段时保持原始计费结构，避免把三桶条目意外固化出 `input`）。

### 依赖 PRFC-0041 的分档

上界读取 [PRFC-0041](./PRFC-0041-tiered-cache-pricing.zh.md#reference-level-explanation) 为模型条目加入的分档。

采用现行四桶计费结构却没有分档的条目以窗口为上界，因为它的计费声明了固定单价。

PRFC-0041 之前的三桶条目保持现在的 `min(256000, W - reserve(W))` 阈值，所以无论一个安装先采用两份设计中的哪一份，有分档的预设模型都不会更深地落进加价档。

### 边界情况

- **分档线高于窗口**：以窗口为上界，与没有分档相同。

- **提示词与总量**：阶梯费率比较的是提示词，触发条件比较的是最近一次已完成常规请求含输出的总量（`>=`）。

  由于同一次请求的总量不少于提示词，检查倾向于在提示词本身触线前偏早触发压缩。

- **大的工具结果与压缩模式**：预留只是余量，不是发请求前的硬性拦截上限。

  若一轮新增输入超过预留量，可能让该次请求的提示词越过 `T`（该请求及提示词同样超过 `T` 的 `summarize` 摘要请求会按高档计费），而 `discard` 模式会等当前工具轮次收尾后直接轮换上下文、不发摘要请求；新上下文将历史重置为摘要或空状态（除静态提示词加结转输入本身已超 `T` 的极端情况外，回到 `T` 以下）。

- **未知窗口**：没有可用 `context_window`（`< 4,096` 或未设置）的条目与现在一样按假定的 `128,000` 推导，低于 `128,000` 的可用加价分档线仍会降低上界。

- **未配置价格的条目**：省略 `pricing` 的条目未声明分档，以窗口为上界（与显式声明全 `0` 固定单价的免费模型区分开，后者除非声明加价分档否则同样以窗口为上界）。

- **按轮数压缩**：`max_session_turns` 不受影响。

- **同一模型经不同供应商接入**：分档归属每个 `(provider, model_id)` 条目，按固定单价计费的供应商行以窗口为上界。

## Invariants
[invariants]: #invariants

### 压缩始终在窗口之下留出预留

> 无论已启用的阈值是自动推导还是手动设置，[压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation) 绝不超过解析后的上下文窗口减去其 [压缩预留](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)。

阈值离窗口比预留量更近时，请求可能在压缩触发前就超出窗口，或者让摘要请求自身空间受挤。

手动路径保留既有的 `W - reserve(W)` 上限，自动路径从不超过它。

### 默认阈值始终低于第一条加价分档线

> 只要模型计费在 [长上下文阶梯费率](./PRFC-0041-tiered-cache-pricing.zh.md#guide-level-explanation) 中声明了可用加价分档线，[自动压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation) 始终至少比该第一条分档线低一个 [压缩预留](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)。

若把触发点设在 `T - reserve(T)` 之上，常规多轮累积就会越过 `T` 并在后续轮次持续支付高档费率；而单轮输入超出预留量的突增会在该轮检查点使 Session 进入可压缩状态，见 [Reference-level explanation](./PRFC-0045-model-compaction-threshold.zh.md#reference-level-explanation)。

只有 [手动压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)（或关闭按长度压缩）可以把触发点设在 `T - reserve(T)` 之上，因为只有所有者能判断跨轮保留更长上下文值不值高档单价。

### 阈值跟随当前模型

> 无论 Agent 在哪些模型之间切换，开启按长度压缩且未设置 [手动压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation) 的 Session 始终从服务其当前上下文的模型条目取得 [自动压缩阈值](./PRFC-0045-model-compaction-threshold.zh.md#guide-level-explanation)。

固定在 Agent 上的阈值不可能同时适合超过 100K 的加价档与固定单价的 1M 窗口。

Agent 配置决定按长度压缩是自动、手动还是关闭，当前模型条目的窗口与计费结构决定自动阈值落在哪里。

## Drawbacks
[drawbacks]: #drawbacks

- 固定单价的 1M 模型在压缩前携带的上下文接近现在的四倍，而带 100K 加价线的模型则会更早压缩（约 87,500 Token，更频繁地执行摘要并重建缓存前缀）。

  在固定单价 1M 模型上，常规轮次由缓存读取保持低成本，但缓存过期后的请求需按完整输入单价为更长前缀付费，且部分模型在超长上下文深处回答质量下降；偏好 `256000` 的所有者可显式设置 `max_context_length: 256000`。

- 阈值现在依赖计费数据，模型行里缺失或填错的分档会同时影响压缩与费用。

- 既有 Agent 在所有者执行「更新内核」或清空该字段之前，保留原来写入的值。

  PRFC-0041 之前计费的模型条目在所有者恢复默认或编辑之前，保持现在的阈值。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **只用窗口减预留，像 pi 那样**。Gemini 3.1 Pro 会到 1,015,808 才压缩，200K 以上的每次请求都按高档计费。

  分档上界让默认值留在基础档内，固定单价的模型仍能用满窗口。

- **取窗口的固定比例，像 Codex 与 Gemini CLI 那样**。比例在大窗口上空着不用的部分比固定预留更多，而且同样不看分档。

  Gemini CLI 默认的 0.5 会让 1,048,576 Token 的模型到 524,288 Token 才压缩。

- **在 `.project_config.toml` 里按模型设置 `max_context_length`**。这能解决 Agent 与模型错位的问题，但目录里每一行都要在已有的窗口与单价旁再手工维护一个数。

- **手动值只能调低自动阈值**。Codex 对配置的上限就是这样处理的。

  现在正数的含义是「在这里压缩」，为 1M 模型调高过它的所有者会悄悄失去这部分空间。

  保持原含义，现有设置都不受影响。

- **按窗口而不是上界计算预留量**。Gemini 3.1 Pro 会在 167,232 而不是 175,000 时压缩，Claude Haiku 5.5 在 67,232 而不是 87,500。

  按上界计算预留量，有分档的模型就与窗口等于分档线的模型行为一致，预留量正是按这种大小设计的。

- **把存着的 `256000` 或 `128000` 读作自动**。预置值与所有者的选择无从区分，有意的设置会被悄悄改掉。

- **一次性迁移 Agent 配置或模型条目**。迁移会改写所有者可能手工编辑过的文件，而 PRFC-0041 按设计保留已写入的模型条目。

- **条目缺少分档时取目录的分档**。压缩会读取一份费用估算不读的分档来源，两者会对同一条目给出不同结论。

- **维持现状**。Gemini 3.1 Pro 与 Claude Haiku 5.5 的用户继续为分档线到 256,000 之间的请求付加价，1M 模型继续只用四分之一窗口就压缩。

## Prior art
[prior-art]: #prior-art

- **pi coding agent** 在 `contextTokens > contextWindow - reserveTokens` 时压缩，`reserveTokens` 默认为 16,384。

  它的压缩设置提供按模型的 `compaction.modelOverrides["provider/modelId"]`，文档示例为 1M 窗口的模型预留 400,000 Token，使其到 600K 以上才开始压缩。

  阶梯费率不参与计算。

- **Codex CLI** 把 `auto_compact_token_limit` 设为模型上下文窗口的 90%，若按模型配置的上限更低则取该上限。

- **Gemini CLI** 在历史达到 `model.compressionThreshold` 乘以模型 Token 上限时压缩，默认值为 0.5。

三者都不读阶梯费率。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

无。

## Future possibilities
[future-possibilities]: #future-possibilities

- **按模型的手动阈值**。在 `[[models]]` 中加一个类似 pi `modelOverrides` 的字段，手动值就能只作用于一个模型，不随 Agent 带到其他模型。

- **上下文面板上的分档刻度**。按 [PRFC-0041](./PRFC-0041-tiered-cache-pricing.zh.md#future-possibilities) 的设想在输入框的上下文面板上画出第一条分档线，就能看出压缩阈值为什么落在它之下。

- **每次请求前检查**。pi 还会在每次请求前按估算值检查一次，能在大的工具结果越过分档线之前发现它，而不是之后。

---

## Changes

### v1.0.0

- 初始版本。
