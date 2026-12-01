# PRFC-0041 缓存写入与阶梯上下文模型计费

[English](PRFC-0041-tiered-cache-pricing.md)

- Feature Name: `tiered-cache-pricing`
- Start Date: 2026-11-30

## Summary
[summary]: #summary

本 RFC 在用量统计与模型计费中拆开普通输入与缓存写入，并为模型计费增加可选的长上下文阶梯费率。

用量记录与 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 用量计数在 `cache_read`、`cache_write` 与 `output` 旁新增可选 `input` 桶，不破坏 `/api/amsp/v1` 的 `/v1` 线上兼容性。

模型 `pricing` 新增 `input`，将 `cache_write` 设为可选并在省略时回退为 `input`，同时支持以 `above_prompt_tokens` 为阈值的有序 `tiers` 列表。

既有 `.project_config.toml`、`web.db` 行与三桶 Trace 文件无需手工迁移即可原样读取。

## Motivation
[motivation]: #motivation

### 普通未缓存输入与缓存写入今天挤在同一个桶里

当前用量统计与模型计费只分三桶：`cache_read`、`cache_write` 与 `output`。

系统没有单独存放既未命中也未写入缓存的普通提示词的 `input` 桶。

在上游 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 中，Anthropic 与 OpenAI 客户端把普通输入与缓存创建合并记入 `prompt_tokens`。

运行时把整个 `prompt_tokens` 归入 `cache_write`，而内置模型目录为 Claude 与 GPT-6 行在 `cache_write` 中存了 1.25 倍缓存创建价。

例如 `claude-sonnet-5-5` 普通输入价为每百万 Token `$2.00`，缓存写入价为 `$2.50`；目录在 `cache_write` 中写入 `2.5` 后，所有普通未缓存输入都被按 1.25 倍计费。

低于缓存起算长度的短请求、Anthropic 断点后的尾部输入与 OpenAI 常规未命中都会被多算 25%。

例如在该模型上发送 `10,100` 普通输入与 `105` 输出且零缓存写入时，真实费用为 `$0.0213`，界面却显示 `$0.0263`。

若把 `cache_write` 改为 `$2.00`，虽然修好了未缓存轮次，真正的 1.25 倍或 2 倍缓存创建请求又会被少算。

### 长上下文阶梯涨价尚未计入

主流模型在单次提示词超过阈值后，会同步上调各桶单价。

Claude Haiku 5.5 在提示词超过 100K 后全桶涨至 5 倍。

Gemini 3.1 Pro 在超过 200K 后进入高阶单价。

OpenAI GPT-5.x 与 GPT-6 系列在超过 272K 后将输入与缓存单价翻倍，并将输出单价上调至 1.5 倍。

MiniMax M3 在超过 512K 后所有单价翻倍。

目前 `.project_config.toml` 与内置模型目录中的 `pricing` 只存一套固定单价，仅记录各模型的基础档。

长会话跨过阈值后，单轮 Trace 分析与统计中心汇总都会少算费用。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **四桶用量统计**：每次请求将用量拆入互不重叠的 `input`、`cache_read`、`cache_write` 与 `output` 四个桶。

  `input` 记普通未缓存输入，`cache_read` 记缓存命中，`cache_write` 记新建缓存的提示词。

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

界面统计结果回到准确的 `$0.0213`，不再是 `$0.0263`。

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

若某次请求含 `180,000` 缓存命中与 `20,000` 普通输入，提示词共 `200,000`。

因未超过 `272,000`，整次请求适用基础档单价。

若同一 Session 稍后发送 `260,000` 缓存命中与 `25,000` 普通输入，提示词合计 `285,000` 跨过 `272,000`，该次请求的四个桶全部改按匹配档位计费：`$4.00`、`$0.20`、`$5.00` 与 `$15.00`。

这种整单跳档规则与上游云厂商的真实账单保持一致。

### Web 模型设置界面的渐进展示

在模型设置界面中，计费详情区保留三个主输入框：`输入单价`、`缓存命中单价` 与 `输出单价`。

两个渐进展开控件让常规表单保持简洁：

- 可选的 `缓存写入单价` 在无写入溢价的模型上默认收起。

  当 `cache_write` 与 `input` 不同或用户手动开启时自动展开。

- 可展开的 `长上下文阶梯` 列表在固定费率模型上保持隐藏。

  当模型配置了 `tiers` 或用户添加阶梯时展开。

从内置目录同步新模型或执行恢复默认时，会自动写入 `input`、`cache_write` 与 `tiers`。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 上游 MMSP 与核心层 Token 映射

当前 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 单独报告 `cached_tokens`，但把普通未缓存输入与缓存创建合并记在 `prompt_tokens` 内。

在 MMSP 到核心层的边界上，四个桶遵循明确的不相交契约：

- `input` 严格记录既未命中缓存也未写入缓存的普通提示词。

- `cache_read` 记录命中缓存的提示词（`cached_tokens`）。

- `cache_write` 记录新写入缓存的提示词（`cache_write_tokens`，缺省时为 `0`）。

- `output` 汇总思考与回复输出（`thoughts_tokens + response_tokens`），`total` 等于 `input + cache_read + cache_write + output`。

无论 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 是将 `prompt_tokens` 重定义为不相交的普通未缓存计数、新增独立的未缓存字段，还是在过渡期继续让 `prompt_tokens` 包含缓存创建数（此时核心层以 `0` 为下界扣除 `cache_write_tokens`），边界映射都绝不能在 `input` 或 `promptTokens = input + cache_read + cache_write` 中重复计入 `cache_write`。

当供应商或 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 客户端未报告单独的缓存创建数时，`cache_write` 为 `0`，全部未命中缓存的提示词归入 `input`。

### AMSP `/v1` 与磁盘 Trace 兼容性

按照 [PRFC-0018](./PRFC-0018-amsp.zh.md#reference-level-explanation) 的 `/v1` 规则，既有记录负载允许新增可选字段。

`/api/amsp/v1` 流式输出的 `token_usage` 记录（含单次请求与会话累计计数）以及磁盘 Trace 文件中的用量对象，均在 `cache_read`、`cache_write`、`output` 与 `total` 旁新增一个可选非负整数字段 `input`。

各级用量累加器以 `0` 为缺省值归并 `input`，完整保持 `/api/amsp/v1` 消费端与运行汇总器的 `/v1` 线上兼容性。

磁盘上的旧三桶 Trace 不含 `input`，读取方统一将缺省的 `input` 视作 `0`，无需改写磁盘文件即可原样保留所有历史计数与总额。

新旧格式下单次请求的提示词总量均等于 `(input ?? 0) + cache_read + cache_write`。

长上下文阶梯计价因此对历史 Trace 立即生效，不阻塞于 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 更新。

### `.project_config.toml` 中的计费结构与归一化

在 `.project_config.toml` 中，模型条目的 `pricing` 表（`unit = "usd_per_mtok"`）包含 `input`（旧条目可缺省）、`cache_read`、可选的 `cache_write`、`output` 以及可选的 `tiers` 数组；每个阶梯项声明 `above_prompt_tokens`、`input`、`cache_read`、可选的 `cache_write` 与 `output`。

读取时的校验与归一化规则如下：

- 所有出现的费率字段都必须是大于或等于 `0` 的有限数值。

- 全 `0` 费率继续表示免费模型，省略整个 `pricing` 仍表示未计价。

- 顶层 `pricing` 中 `input` 与 `cache_write` 至少须存在其一。

- 声明 `input` 而省略 `cache_write` 时，生效写入价默认取 `input`。

- 存量三桶 `.project_config.toml` 条目省略 `input` 时，生效普通输入价回退为 `cache_write`。

- 非空 `tiers` 必须按正整数 `above_prompt_tokens` 严格递增排列。

- 每个阶梯内部省略 `cache_write` 时，默认取该阶梯自己的 `input`。

若写入价等于普通输入价且未显式覆写，配置写出方可以省略 `cache_write` 以保持 TOML 紧凑。

存量 `.project_config.toml` 文件无需任何磁盘迁移即可加载运行。

### 与供应商解耦的费率求值及折扣叠加

对已解析出 `input`、`cache_read`、`cache_write` 与 `output` 计数的单次请求：

1. 计算单次提示词总量 `promptTokens = input + cache_read + cache_write`。

2. 按升序扫描 `tiers`，选取满足 `promptTokens > above_prompt_tokens` 的最高一档；若均不满足则使用基础档费率。

3. 将当前生效的模型促销折扣与错峰时段折扣按乘法叠加到选中档位的费率上；磁盘配置始终只保存目录原价。

4. 按每百万 Token 生效单价计算请求美元费用：

```text
cost_usd = (input * rate.input
          + cache_read * rate.cache_read
          + cache_write * rate.cache_write
          + output * rate.output) / 1_000_000
```

核心运行时不读取模型 ID、供应商名称或硬编码阈值；所有预设单价与阈值均存于内置目录与 `.project_config.toml` 中。

### `web.db` 迁移与统计中心 SQL 分桶聚合

在 `web.db` 中，`usage_records` 表通过一条遵循 [PRFC-0007](./PRFC-0007-schema-migrations.zh.md#guide-level-explanation) 且标记为 `swapSafe` 的幂等迁移新增 `input INTEGER NOT NULL DEFAULT 0` 列。

若热推送部署回滚，旧版写入省略 `input` 时由 SQLite 自动填入 `DEFAULT 0`，旧版查询也会安全忽略新列。

统计中心在 SQL 查询中基于各模型配置的 `above_prompt_tokens` 阈值，在 `GROUP BY` 内对 `input + cache_read + cache_write` 构造参数化整数 `CASE` 档位表达式（与既有的峰谷时段分组并列）。

无阶梯模型的档位恒为 `0`，仍按模型引用收敛为单行；有阶梯模型按档位分别求和后再乘以对应单价。

十次 `30K` 短请求不会触发 `200K` 附加费，单次 `250K` 长请求则会准确按 `>200K` 档计费。

### 边界情况

- **零用量的失败请求**：记录为 `0` Token 的失败请求落入基础档并计为 `$0`。

- **阈值边界相等**：上游价目表将基础档定义为不超过 `200K`，加价档定义为超过 `200K`。

  恰好 `200,000` 提示词的请求因此通过严格 `>` 比较留在基础档。

- **工具用途请求**：`purpose` 非空的记录不带 `tiers` 且未用桶为 `0`。

  四桶公式保持其费用不变。

- **上下文压缩轮次**：运行级用量汇总会像常规轮次一样跨压缩尝试累加请求计数。

  `usage_records` 与逐请求的 `token_usage` 记录仍按单次模型调用落盘，每次调用按自身提示词长度独立选档。

## Invariants
[invariants]: #invariants

### 提示词用量四桶守恒

> 无论供应商如何报告缓存明细，[四桶用量统计](./PRFC-0041-tiered-cache-pricing.zh.md#guide-level-explanation) 始终将每个提示词唯一归入普通输入、缓存读取或缓存写入，并与输出相加等于总用量。

一旦把缓存写入重复计入普通输入，分桶直接计费与长上下文阈值判定都会算错。

漏算未缓存尾部提示词同样会导致两处一起算错。

四个互不重叠的桶构成了单次请求计费 Token 的精确划分。

### 阶梯选档按单次请求独立判定且与供应商解耦

> 无论会话累积多长，[长上下文阶梯费率](./PRFC-0041-tiered-cache-pricing.zh.md#guide-level-explanation) 始终仅凭单次请求自身的提示词总量与所配阈值选档，核心引擎不内嵌供应商规则。

若先跨轮次或跨天求和再匹配阈值，大量短请求就会被误收长上下文附加费。

若在核心引擎中按模型名硬编码阈值，则会破坏运行时与目录配置之间的边界。

### 缺省费率与既有记录保持原样可读

> 无论 [模型计费配置](./PRFC-0041-tiered-cache-pricing.zh.md#guide-level-explanation) 或旧记录省略了写入价、输入拆分还是 [长上下文阶梯费率](./PRFC-0041-tiered-cache-pricing.zh.md#guide-level-explanation)，求值都能还原费率，不改旧文件也不破坏 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation)。

大多数供应商没有独立的缓存写入溢价，用户配置无需被迫填写第四个数字。

既有 Project 磁盘上已存有三桶配置文件、数据库行与历史 Trace。

确定性的回退规则让新旧数据长期平稳共存。

## Drawbacks
[drawbacks]: #drawbacks

- 用量统计、费用计算、数据库聚合与模型设置表单都从三桶扩为四桶。

- 配有阶梯模型时，SQL 用量聚合会在峰谷时段分组之外多出一维 `CASE` 分档。

- 既有 Project 按设计保留创建时的 `.project_config.toml` 快照。

  已落盘的旧预设在所有者执行恢复默认或手动编辑条目之前，仍保留旧的三桶数值。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **显式可选 `cache_write` 对比倍率字段**。供应商对 5 分钟周期收 1.25 倍、对 1 小时周期收 2 倍，或由网关给出自定义小数单价。

  直接存储可选美元单价并在缺省时回退到 `input`，能避免舍入误差并适配任意价目表。

- **整单跳档对比超额累进切分**。主流云厂商在提示词跨过阈值后均对整次请求按高阶单价计费。

  整单跳档与真实账单一致，而不是只对越线部分加价。

- **使用 `above_prompt_tokens` 对比上界字段**。把基础档留在 `pricing` 顶层能让固定费率模型保持零额外字段。

  按 `above_prompt_tokens` 声明覆盖档位，也无需为最高档发明无穷大哨兵值。

- **SQL `CASE` 分档聚合对比在 `usage_records` 中存死美元**。写入时存死金额会让用户事后补填或修正单价时无法回溯生效。

  在 SQL 查询中按匹配的提示词档位分组求和，兼顾了逐单阈值判定与查询时动态计价。

- **维持现状**。Anthropic 与 GPT-6 用户的普通未缓存输入会持续被多算 25%。

  跨过 100K 至 512K 阈值的长会话则会持续少算 2 倍至 5 倍费用。

## Prior art
[prior-art]: #prior-art

- **Anthropic Messages API 与 Amazon Bedrock**。两者将提示词拆为互不重叠的 `input_tokens`、`cache_read_input_tokens` 与 `cache_creation_input_tokens` 三项。

  两者均按三项之和触发整单长上下文阶梯费率。

- **OpenAI Responses 与 Chat Completions API**。两者在每轮 `input_tokens` 内报告 `cached_tokens`。

  前沿推理模型与 GPT-6 系列在提示词超过 272K 时对整单应用倍率。

- **Google Gemini API**。Gemini 将缓存读取与普通输入分开计价。

  提示词超过 200K 后，输入与输出的每百万 Token 单价同步上调。

- **LiteLLM 与 OpenRouter 结构**。两者均同时定义 `input`、`cache_read`、`cache_creation` 与 `output` 费率以及带阈值的长上下文阶梯对象。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **单次请求混用多种缓存写入周期**。Anthropic 支持 5 分钟 1.25 倍与 1 小时 2 倍两种缓存创建周期。

  在 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 暴露多周期参数前，内置目录统一记录默认的 5 分钟档单价。

- **三桶 `.project_config.toml` 回退逻辑的保留周期**。缺省 `input` 回退到 `cache_write` 只是很小的读取期归一化规则。

  长期保留双格式容错还是在后续退役无 `input` 的 TOML 条目，由维护者决定。

- **阶梯模型在卡片上的紧凑摘要样式**。模型设置页中的模型卡片可显示基础价加阶梯标记或悬停详情。

  具体展示样式留待界面实现时敲定。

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
