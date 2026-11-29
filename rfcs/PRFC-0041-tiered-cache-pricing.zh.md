# PRFC-0041 缓存写入与阶梯上下文模型计费

[English](PRFC-0041-tiered-cache-pricing.md)

- Feature Name: `tiered-cache-pricing`
- Start Date: 2026-11-30
- PRFC PR: none yet (native to this repository)
- Design Issue: [Prism-Shadow/penguin-harness#1960](https://github.com/Prism-Shadow/penguin-harness/issues/1960)
- Implementation PR: —（本 RFC 落地后由它自己的实现 PR 承载）

## Summary
[summary]: #summary

本 RFC 在用量统计与模型计费中拆开普通输入与缓存写入。

同时为模型计费增加可选的长上下文阶梯费率。

用量记录与 [AMSP](./PRFC-0018-amsp.zh.md#reference-level-explanation) 的 `TokenCounts` 新增可选 `input` 桶。

该字段与原有三桶并列，不破坏 `/v1` 线上兼容性。

`ModelPricing` 新增 `input`，并将写入价设为可选。

省略 `cache_write` 时默认回退为 `input`。

`ModelPricing` 另支持有序的 `tiers` 阶梯列表。

既有配置文件、`web.db` 行与三桶 Trace 均可原样读取。

## Motivation
[motivation]: #motivation

### 普通未缓存输入与缓存写入今天挤在同一个桶里

当前只分三桶：`cache_read`、`cache_write` 与 `output`。

系统没有单独存放普通未缓存输入的 `input` 桶。

在上游 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 中，客户端把普通输入与缓存创建并入 `prompt_tokens`。

[`generative-model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/llm/generative-model.ts) 的 `usageToTokenCounts` 把整个 `prompt_tokens` 归入 `cache_write`。

而 [`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) 为 Claude 与 GPT-6 存了 1.25 倍价。

例如 `claude-sonnet-5-5` 普通输入价为 `$2.00`。

其缓存写入价为 `$2.50`，目录在 `cache_write` 中存了 `2.5`。

[`cost.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/trace/src/cost.ts) 的 `requestCostUsd` 随后把整桶未命中输入按 1.25 倍计费。

短请求、断点后尾部输入与 OpenAI 常规未命中都会被多算 25%。

例如在该模型上发送 `10,100` 普通输入与 `105` 输出。

该次请求零缓存写入，真实费用为 `$0.0213`，界面却显示 `$0.0263`。

若把 `cache_write` 改为 `$2.00`，真正的缓存创建请求又会被少算。

### 长上下文阶梯涨价尚未计入

主流模型在单次提示词超过阈值后，会同步上调各桶单价。

Claude Haiku 5.5 在提示词超过 100K 后全桶涨至 5 倍。

Gemini 3.1 Pro 在超过 200K 后进入高阶单价。

OpenAI 前沿模型在超过 272K 后上调输入与输出倍率。

MiniMax M3 在超过 512K 后所有单价翻倍。

目前 [`project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts) 里的计费配置只存一套固定单价。

[`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) 也只记录了各模型的基础档单价。

长会话跨过阈值后，单轮 Trace 分析与统计中心汇总都会少算费用。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

### 核心概念

- **四桶用量统计**。每次请求将用量拆入互不重叠的四个桶。

  `input` 记普通输入，`cache_read` 记缓存命中。

  `cache_write` 记缓存写入，`output` 记思考与回复输出。

- **模型计费配置**。模型在四个桶上的每百万 Token 目录单价。

  `cache_write` 为可选项，省略时默认采用 `input` 单价。

- **长上下文阶梯费率**。挂在模型计费配置下的可选有序阈值列表。

  每次请求按自身的提示词总量独立选档。

### 简洁的三数配置与独立的缓存写入溢价

仅采用隐式缓存且无写入溢价的模型保持三数配置：

```toml
[[models]]
provider = "google"
model_id = "gemini-4-neon"
pricing = { unit = "usd_per_mtok", input = 3, cache_read = 0.15, output = 15 }
```

由于省略了 `cache_write`，缓存写入自动按 `$3.00` 计费。

对缓存创建单独加价的供应商则同时声明 `input` 与 `cache_write`：

```toml
[[models]]
provider = "anthropic"
model_id = "claude-sonnet-5-5"
pricing = { unit = "usd_per_mtok", input = 2, cache_read = 0.1, cache_write = 2.5, output = 10 }
```

发送 `10,100` 普通输入与 `105` 输出且零写入时，普通输入落入 `input`。

普通输入按 `$2.00` 计费，输出落入 `output` 按 `$10.00` 计费。

界面统计结果回到准确的 `$0.0213`，不再是 `$0.0263`。

若下一轮写入 `20,000` 缓存并带 `500` 尾部输入。

前一部分按 `$2.50` 计费，尾部输入按 `$2.00` 计费。

### 声明长上下文阶梯费率

带有上下文长度溢价的模型可在 `pricing` 下声明有序的 `tiers` 列表：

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

若某次请求含 `180K` 缓存命中与 `20K` 普通输入，提示词共 `200K`。

因未超过 `272,000`，整次请求适用基础档单价。

若同一 Session 稍后发送 `260K` 缓存命中与 `25K` 普通输入。

其提示词合计达 `285,000`，跨过了 `272,000` 阈值。

该次请求的四个桶全部改按高阶档单价计费。

这种整单跳档规则与上游云厂商的真实账单保持一致。

### Web 模型设置界面的渐进展示

[`model-dialog-details.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/models/model-dialog-details.tsx) 的详细配置折叠区保留三个主输入框。

它们分别是 `输入单价`、`缓存命中单价` 与 `输出单价`。

[`models-page.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/models/models-page.tsx) 通过两个按需控件保持界面清爽：

- 可选的 `缓存写入单价` 在无溢价模型上默认收起。

  当 `cache_write` 与 `input` 不同或用户手动开启时，该框自动展开。

- 可选的 `长上下文阶梯` 列表在固定费率模型上保持隐藏。

  当模型带有 `tiers` 或用户点击添加阶梯时，列表才展开。

[`seed.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/seed.ts) 在添加新模型与恢复默认时自动写入 `input`、`cache_write` 与 `tiers`。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 上游 MMSP 与核心层 Token 映射

待 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 在 `UsageMetadata` 上暴露缓存写入计数。

[`generative-model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/llm/generative-model.ts) 的 `usageToTokenCounts` 随即按四桶转换：

```ts
input = usage.prompt_tokens ?? 0;
cache_read = usage.cached_tokens ?? 0;
cache_write = usage.cache_write_tokens ?? 0;
output = (usage.thoughts_tokens ?? 0) + (usage.response_tokens ?? 0);
total = input + cache_read + cache_write + output;
```

若 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 客户端未报告缓存创建数，该字段值为空或 `0`。

此时所有未命中缓存的输入都会归入 `input`。

### AMSP `/v1` 与磁盘 Trace 兼容性

[`types.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/records/types.ts) 中的 `TokenCounts` 新增一个可选字段：

```ts
export interface TokenCounts {
  input?: number;
  cache_read: number;
  cache_write: number;
  output: number;
  total: number;
}
```

按照 [PRFC-0018](./PRFC-0018-amsp.zh.md#reference-level-explanation) 的 `/v1` 规则，既有记录负载允许新增可选字段。

`/api/amsp/v1` 直接流出 `AmspRecord` 信封。

其中 `token_usage` 记录承载 `TokenUsagePayload` 快照。

[`builders.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/records/builders.ts) 的 `emptyTokenCounts` 与 `addTokenCounts` 按缺省值 `0` 累加 `input`。

[`collect.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/amsp/src/collect.ts) 的 `RunCollector` 照常汇总 `RunResult.usage` 与 `RunResult.sessionUsage`。

整条链路保持 `/v1` 线上兼容性。

磁盘上的旧三桶 Trace 不含 `input` 字段。

读取方统一按缺省值 `0` 归一化，无需改写历史文件。

新旧格式下单次提示词总量均等于三项输入桶之和：

```ts
const promptTokens = (counts.input ?? 0) + counts.cache_read + counts.cache_write;
```

长上下文阶梯计价对历史 Trace 立即生效，不阻塞于 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 更新。

### `.project_config.toml` 中的 `ModelPricing` 结构与归一化

[`project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts) 扩展 `ModelPricing`，不在 [`packages/core`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core) 引入供应商信息：

```ts
export interface ModelPricingTier {
  above_prompt_tokens: number;
  input: number;
  cache_read: number;
  cache_write?: number;
  output: number;
}

export interface ModelPricing {
  unit: "usd_per_mtok";
  input?: number;
  cache_read: number;
  cache_write?: number;
  output: number;
  tiers?: ModelPricingTier[];
}
```

读取时的校验与归一化规则如下：

- 所有出现的费率字段都必须是大于或等于 `0` 的有限数值。

- 全 `0` 费率继续表示免费模型，省略整个 `pricing` 仍表示未计价。

- 顶层配置中 `input` 与 `cache_write` 至少须存在其一。

- 声明 `input` 而省略 `cache_write` 时，写入价默认取 `input`。

- 旧三桶配置省略 `input` 时，普通输入价回退为 `cache_write`。

- 非空 `tiers` 必须按正整数阈值严格递增排列。

- 每个阶梯内部省略 `cache_write` 时，默认取该阶梯自己的 `input`。

若写入价等于普通输入价且未单独覆写，保存时会省略 `cache_write`。

存量 `.project_config.toml` 文件无需任何磁盘迁移即可正常加载。

### 与供应商解耦的费率求值及折扣叠加

[`model.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model.ts) 将 `PricingRates` 扩展为 `input`、`cacheRead`、`cacheWrite` 与 `output` 四项。

`TieredRates` 同时携带基础档费率与解析后的提示词长度阶梯。

对单次请求求值时依次执行四步：

1. 将三项输入桶相加，得到单次提示词总量 `promptTokens`。

2. 按升序扫描 `tiers`，取满足 `promptTokens` 严格大于阈值的最高一档。

   若均不满足或未配置阶梯，则取基础档。

3. 将促销折扣与 [`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) 的错峰折扣按乘法叠加到选中档位。

   磁盘配置文件始终只保存目录原价。

4. 在 [`cost.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/trace/src/cost.ts) 中统一计算美元费用：

```ts
(counts.input * rates.input +
  counts.cacheRead * rates.cacheRead +
  counts.cacheWrite * rates.cacheWrite +
  counts.output * rates.output) / 1e6
```

[`packages/core`](https://github.com/Prism-Shadow/penguin-harness/tree/main/packages/core) 不读取任何模型 ID、供应商名称或硬编码阈值。

所有预设单价与阈值均存于 [`catalog.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/model/src/model-catalog/catalog.ts) 与项目配置文件中。

### `web.db` 迁移与统计中心 SQL 分桶聚合

[`schema.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/db/src/schema.ts) 的 `SCHEMA_SQL` 为 `usage_records` 新增 `input` 整数列。

[`steps`](https://github.com/Prism-Shadow/penguin-harness/tree/main/library/db/src/migrations/steps) 下的配套迁移沿用 [`2026-11-19-usage-records-purpose.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/db/src/migrations/steps/2026-11-19-usage-records-purpose.ts) 的幂等写法：

```ts
ensureColumn(db, "usage_records", "input", "INTEGER NOT NULL DEFAULT 0");
```

按照 [PRFC-0007](./PRFC-0007-schema-migrations.zh.md#guide-level-explanation) 的判据，该迁移标记为 `swapSafe: true`。

若热推送回滚到旧版平台，旧版 `INSERT` 不写 `input` 列。

此时 SQLite 自动填入默认值 `0`，旧版查询也不碰该列。

[`usage.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/observability/src/repos/usage.ts) 的 `UsageRepo` 会在单条 SQL 中跨模型聚合整个 Project 的用量。

[`usage-service.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/observability/src/usage-service.ts) 的 `UsageService` 将各模型阈值传入 `UsageRepo`，与 `peakExpr` 同构。

`UsageRepo` 在 `GROUP BY` 中按三项输入之和生成参数化 `CASE`。

无阶梯模型恒得 `prompt_tier = 0`，仍按模型引用收敛为单行。

有阶梯模型按档位分别求和，再由 `UsageService` 乘对应单价。

十次 `30K` 短请求不会触发 `200K` 附加费。

同一天内的单次 `250K` 长请求则会准确按高阶档计费。

### 边界情况

- **零用量的失败请求**。记录为 `0` 的失败请求落入基础档并计为 `$0`。

- **阈值边界相等**。上游文档将基础档定义为不超过阈值，高阶档定义为超过阈值。

  因此恰好等于 `200,000` 的请求通过严格大于比较留在基础档。

- **插件工具请求**。`purpose` 非空的请求没有 `tiers`，未用桶填 `0`，费用不变。

- **上下文压缩请求**。`RunCollector` 照常累加压缩期间各次请求的用量。

  `usage_records` 与每条请求记录仍按单次尝试落盘，各自独立选档。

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

- [`library/model`](https://github.com/Prism-Shadow/penguin-harness/tree/main/library/model) 与 [`library/trace`](https://github.com/Prism-Shadow/penguin-harness/tree/main/library/trace) 都从三桶扩为四桶。

- [`usage.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/observability/src/repos/usage.ts) 与 [`models-page.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/models/models-page.tsx) 的汇总与表单同步扩为四桶。

- 配有阶梯模型时，[`usage.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/observability/src/repos/usage.ts) 会在 `peakExpr` 外多出一维分组。

- 既有 Project 按惯例保留创建时的配置文件快照。

  已落盘的旧预设在执行恢复默认或手动改价前仍保留旧的三桶数值。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **显式可选 `cache_write` 对比倍率字段**。供应商可能收 1.25 倍、2 倍或自定义小数价。

  直接存可选美元单价并在缺省时回退到 `input`，能避免舍入误差并适配任意价目表。

- **整单跳档对比超额累进切分**。主流云厂商在跨过阈值后均对整次请求按高阶单价计费。

  整单跳档与真实账单一致，而超额累进切分与上游账单不符。

- **使用 `above_prompt_tokens` 对比上界字段**。把基础档留在顶层能让无阶梯模型保持零额外字段。

  按严格下界声明高阶档，也无需为最高档发明无穷大哨兵值。

- **SQL `CASE` 分档聚合对比写入时存死美元**。写入时存死金额会让事后修正单价无法回溯生效。

  在 [`usage.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/library/observability/src/repos/usage.ts) 中按档位分组求和，兼顾了按单判定与实时计价。

- **维持现状的代价**。Anthropic 与 GPT-6 用户的普通未缓存输入会持续被多算 25%。

  跨过 100K 至 512K 阈值的长会话则会持续少算 2 倍至 5 倍费用。

## Prior art
[prior-art]: #prior-art

- **Anthropic Messages API 与 Amazon Bedrock**。两者将提示词拆为普通输入、缓存命中与缓存创建三项。

  两者均按三项之和触发整单长上下文阶梯费率。

- **OpenAI API**。各接口在输入计数中附带缓存命中数。

  前沿推理模型与 GPT-6 系列在提示词超过 272K 时对整单应用倍率。

- **Google Gemini API**。Gemini 将缓存读取与普通输入分开计价，并在超过 200K 后上调单价。

- **LiteLLM 与 OpenRouter**。两者的定价结构均同时定义四项基础费率与提示词阈值阶梯对象。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

- **单次请求混用多种缓存写入周期**。Anthropic 支持 5 分钟 1.25 倍与 1 小时 2 倍两种周期。

  在 [MMSP](https://github.com/Prism-Shadow/model-message-stream-protocol) 暴露多周期参数前，目录统一记录默认的 5 分钟档单价。

- **三桶配置回退逻辑的保留周期**。[`project-config.ts`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/core/src/state/project-config.ts) 中的回退逻辑仅占两行代码。

  长期保留双格式容错还是在后续版本退役旧格式，留由仓库维护者决定。

- **模型卡片上的阶梯价格摘要样式**。[`models-page.tsx`](https://github.com/Prism-Shadow/penguin-harness/blob/main/packages/web/src/features/models/models-page.tsx) 卡片可只显示基础价加标记，或悬停展示档位。

  具体样式留待前端实现阶段敲定。

## Future possibilities
[future-possibilities]: #future-possibilities

- **快速模式独立费率**。开启 `fast_mode = true` 的请求往往适用更高的优先队列单价。

  未来在 `usage_records` 记录该标记后，可复用同一套按请求选档流水线。

- **异步批处理折扣档**。半价批处理运行可像促销与错峰折扣一样接入乘法修饰链。

- **上下文进度条的跳档刻度**。配置携带阈值后，输入框进度条可在跨入高阶区间前给出刻度提示。

---

## Changes

### v1.0.0

- 初始版本。
