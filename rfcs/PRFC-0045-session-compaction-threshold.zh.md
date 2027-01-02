# PRFC-0045 会话压缩阈值

[English](PRFC-0045-session-compaction-threshold.md)

- Feature Name: `session-compaction-threshold`
- Start Date: 2026-12-01
- Category: Harness / Agent

## Summary
[summary]: #summary

Agent 没有设置压缩阈值时，Session 的阈值为自动。自动值在使用时按服务该 Session 的模型窗口推导，从不写入 Agent 的配置。所有 Session 的触发点都不变：没有存值的 Agent 现在就按这个数运行。

## Motivation
[motivation]: #motivation

Session 在上一次请求达到 Agent 的 `compaction.max_context_length` 时压缩。新建 Agent 会预置 `256000`，由此带来三个问题：

- **默认值看起来像是一种选择。** 预置值与所有者填写的数无从区分。设置页把它显示成所有者的数，改过之后，除了重新填回预置值，或恢复 Agent 的整份默认配置，没有办法回到默认。
- **显示的数往往不是生效的数。** 模型窗口会限制它：200K 窗口上为 175,000，32K 窗口上为 24,576。输入框随后提示窗口小于阈值，而所有者从未设置过这个阈值。
- **默认值被冻结。** 要改默认值，就得改写所有者可能编辑过的文件。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

- **压缩预留**：压缩在窗口 `W` 之下保留的空间，取 `W` 的八分之一，至少 8,192、至多 32,768 Token，且不超过 `W` 的一半。
- **自动压缩阈值**：`min(256,000, W - reserve(W))`，`W` 为服务当前上下文的模型窗口。Agent 未设置 `max_context_length` 时生效。
- **手动压缩阈值**：Agent 上为正数的 `max_context_length`。它取代 256,000，可以更大，上限相同。

| 上下文窗口 | 自动阈值 |
| --- | --- |
| 1,000,000 | 256,000 |
| 200,000 | 175,000 |
| 32,768 | 24,576 |
| 未知（按 128,000 假定） | 112,000 |

Agent 设置中的阈值留空即为自动，显示「自动」而不是一个数，因为这个数取决于模型。在输入框的上下文面板中拖动阈值会设置手动阈值，同一面板也提供恢复自动的入口。`-1` 关闭按上下文大小的压缩。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

- **同一规则，所有读取方。** Agent 的压缩检查、Session 的上下文报告与输入框的圆环，都对当前模型的窗口套用同一推导。因此切换模型时，自动阈值随之变化。
- **缺省即自动。** 清空设置会从 Agent 的配置中删除该键。没有提到阈值的更新不改动它。
- **已有的 Agent。** 运行参数仍等于某个历史默认值时，更新内核会删除预置值。其他运行参数整体保留：所有者改动过的，以及创建时思考等级与预置值不同的 Agent 的（部分默认模型会这样设置）。其中存着的 `256000` 仍是手动阈值，直到所有者清空它。在任何窗口上，两者得出的阈值都相同。
- **未知窗口。** 没有可用窗口的模型条目按 128,000 计算。
- **窗口提示**只针对手动阈值，因为自动阈值总在窗口之内。

## Invariants
[invariants]: #invariants

### 自动阈值从不存储

> harness 的任何部分都不会把[自动压缩阈值](./PRFC-0045-session-compaction-threshold.zh.md#guide-level-explanation)写入 Agent 的配置。

存下来的默认值与所有者的选择无从区分，而这正是本 RFC 要消除的问题。

### 压缩始终在窗口之下保留预留

> 无论自动还是手动，[压缩阈值](./PRFC-0045-session-compaction-threshold.zh.md#guide-level-explanation)都不超过窗口减去[压缩预留](./PRFC-0045-session-compaction-threshold.zh.md#guide-level-explanation)。

离窗口更近时，请求可能在压缩触发之前就溢出，或者没有空间写摘要。

## Drawbacks
[drawbacks]: #drawbacks

- 所有者不设置数值时，1M 窗口的模型仍在约四分之一窗口处压缩。
- 已有 Agent 的预置值会显示为手动值，直到更新内核将其删除。更新内核保留运行参数时，即使所有者从未改动过任何设置，也需要自己清空该字段。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **只用窗口减预留。** 1M 窗口的模型会在 967,232 处压缩，所有运行中 Session 的成本与行为都会改变。
- **每个模型一个阈值。** 每个窗口旁边都要多维护一个数。
- **把存着的 `256000` 当作自动。** 这会推翻有意选择该数的所有者的设置。
- **什么都不做。** 默认值仍与选择无从区分，也无法调整。

## Prior art
[prior-art]: #prior-art

pi 在窗口减去固定预留处压缩，Codex CLI 在窗口的 90% 处，Gemini CLI 在一半处。三者都按当前模型推导触发点。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

无。

## Future possibilities
[future-possibilities]: #future-possibilities

以后调整 256,000 不必改动任何 Agent 的配置，例如随模型的价格分档变化。

---

## Changes

### v1.0.0

- 初始版本。
