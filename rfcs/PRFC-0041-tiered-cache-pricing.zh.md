# PRFC-0041 缓存写入与阶梯上下文模型计费

[English](PRFC-0041-tiered-cache-pricing.md)

- Feature Name: `tiered-cache-pricing`
- Start Date: 2026-11-30
- Category: Harness / Agent

## Summary
[summary]: #summary

本 RFC 在用量统计与模型计费中拆开普通输入与缓存写入，并为模型计费增加可选的长上下文阶梯费率。

用量记录与 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 用量计数在 `cache_read`、`cache_write` 与 `output` 旁新增可选 `input` 桶，`@prismshadow/amsp` 累加器同步跟进，同时保持 `total`、`cache_read` 与 `output` 含义不变。

模型 `pricing` 新增 `input`，将 `cache_write` 设为可选并在省略时回退为 `input`，同时支持以 `above_prompt_tokens` 为阈值的有序 `tiers` 列表。

既有 `.project_config.toml`、`web.db` 行与三桶 Trace 文件无需手工迁移即可原样读取。

## Motivation
[motivation]: #motivation

### 普通未缓存输入与缓存写入今天挤在同一个桶里

当前用量统计与模型计费只分三桶：`cache_read`、`cache_write` 与 `output`。

系统没有单独存放既未命中也未写入缓存的普通提示词的 `input` 桶。

在上游 MMSP 中，官方 Anthropic 与 OpenAI 客户端把普通输入与缓存创建合并记入 `prompt_tokens`。

运行时把整个 `prompt_tokens` 归入 `cache_write`，而内置模型目录为 Claude 与 GPT-6 行在 `cache_write` 中存了 1.25 倍缓存创建价。

例如 `claude-sonnet-5-5` 普通输入价为每百万 Token `$2.00`，缓存写入价为 `$2.50`；目录在 `cache_write` 中写入 `2.5` 后，所有普通未缓存输入都被按 1.25 倍计费。

低于缓存起算长度的短请求、Anthropic 断点后的尾部输入与 OpenAI 常规未命中，都会把普通输入部分多算 25%。

例如在该模型上发送 `10,100` 普通输入与 `105` 输出且零缓存写入时，精确费用为 `$0.02125`（界面四舍五入显示 `$0.0213`），当前界面却显示 `$0.0263`。

若把 `cache_write` 改为 `$2.00`，虽然修好了未缓存轮次，真正的 1.25 倍或 2 倍缓存创建请求又会被少算。

### 长上下文阶梯涨价尚未计入

前沿模型在单次提示词超过阈值后，往往会同步上调各桶单价。

Claude Haiku 5.5 在提示词超过 100K 后全桶涨至 5 倍。

Gemini 3.1 Pro 在超过 200K 后进入高阶单价。

OpenAI 1.05M 窗口的 GPT-5.4 与 GPT-6.1 Sol 规格在超过 272K 后将输入与缓存单价翻倍，并将输出单价上调至 1.5 倍。

MiniMax M3 在超过 512K 后所有单价翻倍。

目前 `.project_config.toml` 与内置模型目录中的 `pricing` 只存一套固定单价，仅记录各模型的基础档。

长会话跨过阈值后，单轮 Trace 分析与统计中心汇总都会少算费用。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **四桶用量统计**：每次请求将用量拆入互不重叠的 `input`、`cache_read`、`cache_write` 与 `output` 四个桶。

  `input` 记普通未缓存输入，`cache_read` 记缓存命中，`cache_write` 记供应商上报的计费缓存写入。

- **模型计费配置**：模型在四个桶上的每百万 Token 目录单价。

  `cache_write` 为可选项，省略时默认采用 `input` 单价。

- **长上下文阶梯费率**：挂在模型计费配置下的可选有序阈值列表。

  每次请求按自身的提示词总量 `input + cache_read + cache_write` 独立选档。

### 简洁的三数配置与独立的缓存写入溢价

仅采用隐式缓存且无写入溢价的供应商在 `.project_config.toml` 中保持三数配置：

```toml
[[models]]
provider = "google"
model_id = "gemini-4-neon"
pricing = { unit = "usd_per_mtok", input = 3, cache_read = 0.15, output = 15 }
```

由于省略了 `cache_write`，该行的缓存写入自动按 `input` 即 `$3.00` 计费。

对缓存创建单独加价的供应商则同时声明 `input` 与 `cache_write`：

```toml
[[models]]
provider = "anthropic"
model_id = "claude-sonnet-5-5"
pricing = { unit = "usd_per_mtok", input = 2, cache_read = 0.1, cache_write = 2.5, output = 10 }
```

发送 `10,100` 普通输入与 `105` 输出且零写入时，`10,100` 落入 `input` 按 `$2.00` 计费，`105` 回复落入 `output` 按 `$10.00` 计费。

精确费用为 `$0.02125`（界面显示为 `$0.0213`，不再是 `$0.0263`）。

若后续某轮写入 `20,000` 缓存并带 `500` 尾部未缓存输入，前 `20,000` 按 `$2.50` 计费，尾部 `500` 按 `$2.00` 计费。

### 声明长上下文阶梯费率

带有提示词长度溢价的模型可在 `pricing` 下声明有序的 `tiers` 列表：

```toml
[[models]]
provider = "openai"
model_id = "gpt-6.1-sol"

[models.pricing]
unit = "usd_per_mtok"
input = 2
cache_read = 0.1
cache_write = 2.5
output = 10
tiers = [
  { above_prompt_tokens = 272000, input = 4, cache_read = 0.2, cache_write = 5, output = 15 },
]
```

阶梯选档按单次请求独立判定。

若某次请求含 `180,000` 缓存命中与 `20,000` 普通未缓存输入，提示词共 `200,000`。

因未超过 `272,000`，整次请求适用基础档单价。

若同一 Session 稍后发送 `260,000` 缓存命中与 `25,000` 普通未缓存输入，提示词合计 `285,000` 跨过 `272,000`，该次请求的四个桶全部改按匹配档位计费：`$4.00`、`$0.20`、`$5.00` 与 `$15.00`。

这种整单跳档规则与上游云厂商的真实账单保持一致。

### Web 模型设置界面的渐进展示

在模型设置界面中，计费详情区保留三个主输入框（`输入单价`、`缓存命中单价` 与 `输出单价`），并在模型配有对应字段或用户主动开启时渐进展示可选的 `缓存写入单价` 与 `长上下文阶梯` 控件。

从内置目录添加新模型或执行恢复默认时会自动填入 `input`、`cache_write` 与 `tiers`，而修改既有模型条目的其他字段则会原样保留其已存储的 `input`、`cache_write` 与 `tiers` 配置。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 上游 MMSP 与核心层 Token 映射

当前 MMSP 单独报告 `cached_tokens`，但把普通未缓存输入与缓存创建合并记在 `prompt_tokens` 内。

在 MMSP 到核心层的边界上，各 MMSP 协议适配器统一将供应商原始用量单次归一化为四个互不重叠的计数：

- `input` 记录普通未缓存提示词（`prompt_tokens ?? 0`），与 `cached_tokens` 及 `cache_write_tokens` 均不重叠。

- `cache_read` 记录命中缓存的提示词（`cached_tokens ?? 0`）。

- `cache_write` 记录供应商上报的计费缓存写入提示词（`cache_write_tokens ?? 0`）。

- `output` 汇总思考与回复输出（`(thoughts_tokens ?? 0) + (response_tokens ?? 0)`），`total` 等于 `input + cache_read + cache_write + output`。

当供应商或 MMSP 适配器未单独报告缓存创建数时，`cache_write` 为 `0`，上报的未命中提示词归入 `input`。

Trace 分析与统计中心共用的缓存命中率公式从 `cache_read / (cache_read + cache_write)` 更新为 `cache_read / promptTokens`（其中 `promptTokens = (input ?? 0) + cache_read + cache_write`，`promptTokens === 0` 时为 `null`），在旧三桶记录上给出相同比值，并在未命中归入 `input` 后保持真实命中率。

### AMSP `/v1` 与磁盘 Trace 兼容性

`/api/amsp/v1` 直接流式传输会话 `AmspRecord` 信封。

`/api/amsp/v1` 流式输出的 `token_usage` 记录（含单次请求与会话累计计数）以及磁盘 Trace 文件中的用量对象，均在 `cache_read`、`cache_write`、`output` 与 `total` 旁新增一个可选非负整数字段 `input`。

`@prismshadow/amsp` 的 `TokenCounts` 与 `RunCollector` 同步更新并以 `input ?? 0` 归并；尚未读取 `input` 的外部消费方仍可拿到准确的 `cache_read`、`output` 与 `total`，而 `cache_write` 的语义从“全部提示词未命中”收窄为计费缓存写入。

磁盘上的旧三桶 Trace 不含 `input`，读取方统一将缺省的 `input` 视作 `0`，无需改写磁盘文件即可原样保留所有历史 Token 计数与总 Token 数。

新旧格式下单次请求的提示词总量均等于 `(input ?? 0) + cache_read + cache_write`，因此长上下文阶梯计价对历史 Trace 同样可用。

### `.project_config.toml` 中的计费结构与归一化

在 `.project_config.toml` 中，模型条目的 `pricing` 表（`unit = "usd_per_mtok"`）包含 `input`（旧三桶条目可缺省）、`cache_read`、可选的 `cache_write`、`output` 以及可选的 `tiers` 数组；每个阶梯项声明 `above_prompt_tokens`、`input`、`cache_read`、可选的 `cache_write` 与 `output`。

读取时的校验与归一化规则如下：

- 所有出现的费率字段都必须是大于或等于 `0` 的有限数值。

- 任意单个桶均允许取 `0` 费率；当基础档与所有声明 `tiers` 的全部有效桶均为 `0` 时标记为免费模型，而省略整个 `pricing` 表则表示未配置价格。

- `pricing` 表中至少须出现一个数值费率字段；声明了 `tiers` 的条目必须显式提供基础档 `input`、`cache_read` 与 `output` 费率。

- 声明 `input` 而省略 `cache_write` 时，生效写入价继承 `input`。

- 存量三桶 `.project_config.toml` 条目省略 `input`（且不含 `tiers`）时，缺省旧桶按 `0` 读取，生效 `input` 费率回退为 `cache_write ?? 0`。

- 非空 `tiers` 必须按正整数 `above_prompt_tokens` 严格递增排列，且每个阶梯内部省略 `cache_write` 时继承该阶梯自身的 `input`。

配置写出方与机器同步逻辑保留 `cache_write` 的缺省或显式设置状态（使后续修改 `input` 时缺省的 `cache_write` 继续同步继承新 `input`），并在无关字段更新时保留既有的 `input` 与 `tiers`。

存量 `.project_config.toml` 文件无需任何磁盘迁移即可加载运行。

### 与供应商解耦的费率求值及折扣叠加

对已解析出 `input`、`cache_read`、`cache_write` 与 `output` 计数的单次计量 LLM 调用尝试：

1. 计算单次提示词总量 `promptTokens = (input ?? 0) + cache_read + cache_write`。

2. 按升序扫描 `tiers`，选取满足 `promptTokens > above_prompt_tokens` 的最高一档；若均不满足则使用基础档费率。

3. 叠加当前生效的模型促销折扣，并在该条目存储的基础档与阶梯档单价仍匹配内置目录峰值原价时按该次调用时间戳叠加错峰时段折扣；目录预览、实时任务统计、Trace 分析与统计中心遵循一致的费率精度规则。

4. 先以完整浮点精度计算单次尝试美元费用，汇总所有尝试后仅在展示层四舍五入：

```text
cost_usd = (input * rate.input
          + cache_read * rate.cache_read
          + cache_write * rate.cache_write
          + output * rate.output) / 1_000_000
```

实时任务统计、Trace 汇总与统计中心均按每次计量调用尝试自身的 `(provider, model_id)`、`promptTokens` 与时间戳逐次计价，再跨主会话、压缩与子会话尝试累加美元金额。

计价求值器本身不内嵌硬编码模型 ID、供应商名称或阈值；所有预设单价与阈值均来自解析后的模型条目与目录元数据。

### `web.db` 迁移与用量分桶聚合

在 `web.db` 中，`usage_records` 表通过一条遵循 [PRFC-0007](./PRFC-0007-schema-migrations.zh.md#guide-level-explanation) 的幂等迁移新增 `input INTEGER NOT NULL DEFAULT 0` 列。

在热更新（[PRFC-0015](./PRFC-0015-agent-state.zh.md#reference-level-explanation)）期间，仍在旧记录器上收尾的运行中任务继续写入合法的三桶记录（`input = 0`）；若部署回滚至旧二进制，SQL 写入与查询保持表结构兼容（`DEFAULT 0`），但旧二进制在重新升级前计算历史费用时会忽略 `input` 列。

统计中心聚合在既有峰谷时段与 `purpose` 维度旁，按各模型的 `above_prompt_tokens` 阈值对 `input + cache_read + cache_write` 分档求和：无阶梯模型不产生额外分档拆分，有阶梯模型按档位分别求和后再乘以对应单价。

十次 `30K` 短请求不会触发 `200K` 附加费，单次 `250K` 长请求则会准确按 `>200K` 档计费。

### 边界情况

- **失败与重试调用**：记录为 `0` Token 的未计量失败请求落入基础档并计为 `$0`；而已返回上游 `UsageMetadata` 的失败或重试尝试（如截断重试前的已计费尝试）照常按该次尝试上报的 Token 独立计费。

- **阈值边界相等**：上游价目表将基础档定义为不超过 `200K`，加价档定义为超过 `200K`（在每个阈值处，`T` 留在前一档，`T + 1` 通过严格 `>` 进入高一档）。

- **带 `purpose` 标记与合成单位请求**：在按 Token 计价模型上带 `purpose` 标记的 LLM 调用仍按该模型的四桶费率逐次计价；使用合成计量单位的非对话工具记录（如网页搜索或语音计次行）不携带提示词长度 `tiers`，并继续与对话 Token 总量分开统计。

- **上下文压缩轮次**：`usage_records` 与逐请求的 `token_usage` 记录跨压缩轮次为每次独立的计量 LLM 调用尝试各存一条记录，使每次尝试先按自身提示词长度选档，再汇总到运行或会话总额。

## Invariants
[invariants]: #invariants

### 提示词用量四桶守恒

> 无论供应商如何报告缓存明细，[四桶用量统计](./PRFC-0041-tiered-cache-pricing.zh.md#guide-level-explanation) 始终将每个已上报提示词唯一归入普通输入、缓存读取或缓存写入，并与输出相加等于总用量。

一旦把缓存写入重复计入普通输入，分桶直接计费与长上下文阈值判定都会算错。

在提示词总量或缓存命中率分母中漏算未缓存尾部提示词同样会导致算错。

四个互不重叠的桶构成了每次计量请求上报 Token 的精确划分。

### 阶梯选档按单次请求独立判定且与供应商解耦

> 无论会话累积多长，[长上下文阶梯费率](./PRFC-0041-tiered-cache-pricing.zh.md#guide-level-explanation) 始终仅凭单次请求自身的提示词总量与所配阈值选档，求值器不硬编码供应商规则。

若先跨轮次、跨任务或跨天求和再匹配阈值，大量短请求就会被误收长上下文附加费。

若在求值器中按模型名硬编码阈值，则会破坏运行时与声明式计费配置之间的边界。

### 缺省费率与既有记录保持原样可读

> 无论 [模型计费配置](./PRFC-0041-tiered-cache-pricing.zh.md#guide-level-explanation) 或历史记录省略了写入价、输入拆分还是 [长上下文阶梯费率](./PRFC-0041-tiered-cache-pricing.zh.md#guide-level-explanation)，求值都能对每次请求给出确定性结果，无需改写磁盘上的历史文件。

大多数供应商没有独立的缓存写入溢价，各档位缺省时自动继承同档 `input` 而无需用户多填第四个数字；省略 `tiers` 时直接采用基础档费率。

既有 Project 磁盘上已存有三桶配置文件、数据库行与历史 Trace，其 `(input ?? 0) + cache_read + cache_write` 提示词总量始终定义明确。

确定性的回退规则让存量与四桶记录平稳共存。

## Drawbacks
[drawbacks]: #drawbacks

- 用量统计、费用计算、数据库聚合与模型设置表单都从三桶扩为四桶。

- 配有阶梯模型时，用量聚合会在峰谷时段与 `purpose` 分组之外多出一维提示词档位分组。

- 既有 Project 按设计保留创建时的 `.project_config.toml` 快照。

  已落盘的旧预设在所有者执行恢复默认或手动编辑条目之前，仍保留旧的三桶数值。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **显式可选 `cache_write` 对比倍率字段**。供应商对 5 分钟周期收 1.25 倍、对 1 小时周期收 2 倍，或由网关给出自定义小数单价。

  直接存储可选美元单价并在缺省时回退到 `input`，能避免舍入漂移。

- **整单跳档对比超额累进切分**。主流云厂商在提示词跨过阈值后均对整次请求按高阶单价计费。

  整单跳档与真实账单一致，而不是只对越线部分加价。

- **使用 `above_prompt_tokens` 对比 `up_to_prompt_tokens`**。把基础档留在 `pricing` 顶层能让固定费率模型保持零额外字段。

  按 `above_prompt_tokens` 声明覆盖档位，也无需为最高档发明无穷大哨兵值。

- **查询期分档聚合对比在 `usage_records` 中存死美元**。写入时存死金额会让用户事后补填或修正单价时无法回溯生效。

  在查询期按匹配的提示词档位分组求和，兼顾了逐单阈值判定与动态计价。

- **维持现状**。Anthropic 与 GPT-6 用户的未缓存普通输入部分会持续被多算 25%。

  跨过 100K 至 512K 阈值的长会话则会持续少算 2 倍至 5 倍费用。

## Prior art
[prior-art]: #prior-art

- **Anthropic Messages API 与 Amazon Bedrock Converse**。Anthropic 将提示词拆为互不重叠的 `input_tokens`、`cache_read_input_tokens` 与 `cache_creation_input_tokens`（Bedrock Converse 对应暴露 `inputTokens`、`cacheReadInputTokens` 与 `cacheWriteInputTokens`），并按三项之和触发整单长上下文阶梯费率。

- **OpenAI Responses 与 Chat Completions API**。Responses 在 `input_tokens` 内上报 `input_tokens_details.cached_tokens`，Chat Completions 在 `prompt_tokens` 内上报可选的 `prompt_tokens_details.cached_tokens`；1.05M 窗口的 GPT-5.4 与 GPT-6.1 Sol 规格在提示词超过 272K 时上调单价。

- **Google Gemini API**。Gemini 将缓存读取与普通输入分开计价，提示词超过 200K 后同步上调输入与输出的每百万 Token 单价。

- **LiteLLM 与 OpenRouter**。LiteLLM 定义 `input`、`cache_read`、`cache_creation` 与 `output` 费率及长上下文阈值字段，OpenRouter 端点也提供按提示词阈值切换的费率覆盖。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **多种缓存写入周期**。Anthropic 支持 5 分钟 1.25 倍与 1 小时 2 倍两种缓存创建周期，OpenAI 也支持扩展缓存保留期。

  在端到端打通多周期用量明细前，`cache_write` 为每个模型保存单一缓存写入单价（Anthropic 预设默认记录标准 5 分钟档单价）。

- **三桶 `.project_config.toml` 回退逻辑的保留周期**。缺省 `input` 回退到 `cache_write ?? 0` 只是很小的读取期归一化规则。

  长期保留双格式容错还是在后续退役无 `input` 的 TOML 条目，由所有者决定。

- **阶梯模型在卡片上的紧凑摘要样式**。模型设置页卡片如何在基础单价旁展示多阶梯摘要，留待界面实现时敲定。

## Future possibilities
[future-possibilities]: #future-possibilities

- **快速模式计费倍率**。开启 `fast_mode = true` 的模型调用通常支付更高的优先费率。

  在 `usage_records` 记录 `fast_mode` 后，可复用同一套逐请求选档管线选择快速档单价。

- **批处理与弹性档计费**。半价批处理运行可与促销折扣及错峰折扣一起复用同一条乘法修饰链。

- **输入框上下文进度条的费率刻度**。`.project_config.toml` 保存 `above_prompt_tokens` 后，上下文进度条可以标出即将跨入的 2 倍或 5 倍跳档线。

---

## Changes

### v1.0.0

- 初始版本。
