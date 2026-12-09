## 概述

模型一次只能看到固定数量的 Token。会话一长，窗口就会填满，总得有所取舍：Harness 把对话压缩成摘要，否则下一轮就会失败。用户应该在还有余量时就看到窗口快满了，看到压缩发生在哪里、丢掉了什么，并且能保住那些不能被概括的内容。

**适用于**

- 会话可能长到用满模型的上下文窗口。
- Harness 会自行压缩对话、裁剪工具结果，或从上下文里移除文件。

**不适用于**

- 你要展示的是花费而不是空间：费用属于本次运行的用量（明细见[上下文 Context](/docs/components/context)）。
- 用户按窗口大小挑选模型：那是模型选择器里的说明。

## 用到的组件

- [Context](/docs/components/context)：输入框旁的用量指示。达到 80%（`CONTEXT_WARNING`）变为橙色，达到 95%（`CONTEXT_DANGER`）变为红色，展开后是输入、输出、思考和缓存的明细。
- [Compaction](/docs/components/compaction)：压缩留下的一行，写明压缩前后的大小，展开后是已固定、原样保留、已概括和已丢弃的内容。
- [Trace](/docs/components/trace)：这一行和本轮的其他行排在一起。
- [Toast](/docs/components/toast)：取消固定后提供「撤销」。

## 状态

| 状态 | 触发 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 未测量 | 还没有上报用量 | 用量指示显示「–」 | 第一个在 `metadata` 里带用量的 `RUN_FINISHED` |
| 平稳 | 低于 80% | 中性颜色的用量指示 | 超过 80% |
| 将满 | 80% 到 95% | 用量指示变为橙色，旁边写明何时压缩（「达到 95% 时压缩」） | 用户手动压缩，或超过 95% |
| 压缩中 | Harness 开始压缩（`STEP_STARTED`，或自定类型的 `ACTIVITY_SNAPSHOT`） | 一行运行中的压缩，没有数字；输入框照常可用 | 摘要生成完毕 |
| 已压缩 | 压缩完成 | 压缩行写明前后大小，默认收起；用量指示回落 | 下一次压缩 |
| 失败 | 压缩出错 | 「上下文压缩失败」；上下文保持不变 | 用户重试，或新建会话 |

AG-UI 没有压缩事件：把它当作一个步骤或一项活动上报，并带上压缩前后的数量。

## 行为规则

用量指示：

1. 会话打开时，始终在输入框旁显示用量指示，写明窗口已用的百分比。
2. 达到 80% 变为橙色，达到 95% 变为红色。低于 80% 不用任何颜色。
3. 从 80% 起，在用量指示旁说明接下来会发生什么：何时压缩；如果 Harness 不压缩，就说明下一轮可能放不下。
4. 用量按下一次请求要发送的内容计算，而不是按已经花掉的。

压缩：

5. 在压缩发生的位置留下一行压缩记录，不要只弹一个 Toast。
6. 完成后在这一行写明压缩前后的大小。
7. 这一行默认收起。展开后按顺序分四组：已固定、原样保留、已概括、已丢弃。空的组不显示。
8. 每一项都用用户认得出的名字：文件路径、带命令的工具调用、「前 40 轮对话」，并写明大小。
9. 压缩失败时直接说明，并保持上下文原样。不要改为悄悄丢掉一部分。

固定：

10. 让用户固定文件、指令或消息。固定的内容在每次压缩后都原样发送。
11. 默认固定项目的指令文件（`AGENTS.md`、`CLAUDE.md`），并显示在「已固定」下。
12. 在用量明细里显示固定内容的总量。如果仅固定内容就超过窗口的 50%，在用户固定时说明。
13. 取消固定从下一次压缩起生效，并在 Toast 里提供「撤销」。

## 文案

| 时刻 | en | zh |
|---|---|---|
| 用量指示，将满 | Compacts at 95% | 达到 95% 时压缩 |
| 用量指示，不会压缩 | The next turn may not fit | 下一轮可能放不下 |
| 运行中 | Compacting the context | 正在压缩上下文 |
| 完成 | Compacted the context · `{before} → {after} tokens` | 已压缩上下文 · `{before} → {after} Token` |
| 失败 | Couldn’t compact the context | 上下文压缩失败 |
| 分组 | Pinned / Kept / Summarized / Dropped | 已固定 / 原样保留 / 已概括 / 已丢弃 |
| 固定 | Pin to context | 固定到上下文 |
| 已取消固定 | Unpinned {name} · Undo | 已取消固定 {name} · 撤销 |

## 参考

- Claude Code，[Manage costs effectively](https://code.claude.com/docs/en/costs)：自动压缩、`/compact` 和 `/context`。
- AI Elements，[Context](https://elements.ai-sdk.dev/components/context)：用量指示及其明细。
- NN/g，[Agent harness](https://www.nngroup.com/articles/agent-harness/)：上下文是用户应当看得见的限制。
- AG-UI，[Events](https://docs.ag-ui.com/concepts/events)：步骤和活动事件，这里用来表示压缩。
