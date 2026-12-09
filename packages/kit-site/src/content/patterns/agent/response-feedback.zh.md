## 概述

用户可以复制回复、评价它、要求换一个版本，或编辑自己的消息从那里重新开始。这些操作都不会丢掉原来的内容：重试增加一个版本，编辑开一个分支，用箭头在它们之间切换。点了「回复得不好」之后，给几个可点选的原因，不弹必填表单。

**适用于**

- 与模型的对话里，用户可能想评价、重试或分支某条回复。

**不适用于**

- 回复改动了文件或运行了命令：重试撤销不了这些。改为提供回退到检查点，并说明会恢复什么。

## 用到的组件

- [Message](/docs/components/message)：回复及其底部的操作。
- [Button](/docs/components/button)：带名称和提示的图标按钮。
- [Bubble](/docs/components/bubble)：用户的消息，带「编辑」。
- [Copy Button](/docs/components/copy-button)：复制及其确认。
- [Suggestions](/docs/components/suggestions)：点了「回复得不好」之后可点选的原因。

## 状态

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 空闲 | `RUN_FINISHED` | 回复下方的复制、「回复得好」、「回复得不好」、重试 | — |
| 已评价 | 没有对应事件：由客户端记录并上报（草案中的 `META` 事件，`metaType` 为 `thumbs_up` / `thumbs_down`，原因放在 `payload` 里） | 图标显示为按下；点了「回复得不好」之后，显示一行可选的原因 | 用户再点一次、点了某个原因，或继续别的操作 |
| 重试中 | 对同一输入的新 `RUN_STARTED` | 新版本就地流式输出；箭头显示 `2 / 2` | 它的 `RUN_FINISHED` |
| 多个版本 | 一条消息有多次运行 | 底部显示 `‹ 2 / 3 ›` | — |
| 已分支 | 从编辑后的消息发出、带 `parentRunId` 的新 `RUN_STARTED` | 从这条消息开出新分支；消息上显示 `‹ 2 / 2 ›` | — |

## 行为规则

1. 操作放在对应回复的下方，依次为复制、「回复得好」、「回复得不好」、重试。用图标按钮，每个都有名称和提示。
2. 最后一条回复始终显示操作；之前的回复在悬停或聚焦时显示。
3. 重试增加一个版本，不替换原回复：显示 `‹ 2 / 2 ›`，保留每个版本。
4. 编辑消息就从它开一个分支。箭头显示在消息上；旧分支保持原样。
5. 如果这一轮运行过改变状态的工具，重试和编辑要说明不会撤销那些改动，并提供检查点。
6. 点了「回复得不好」后显示一行 2 到 4 个可点选的原因，以及补充说明的入口。都不是必填，用户不回答也能继续。
7. 评价后屏幕上只有被按下的图标会变化（点了「回复得不好」还会显示原因）。不要用 Toast 道谢。

## 文案

| 时刻 | en | zh |
|---|---|---|
| 操作 | Copy / Good response / Bad response / Retry | 复制 / 回复得好 / 回复得不好 / 重试 |
| 版本 | Previous version / Next version / {current} / {total} | 上一个版本 / 下一个版本 / {current} / {total} |
| 编辑消息 | Edit | 编辑 |
| 原因 | What was wrong? / Not correct / Didn’t follow the request / Too long | 哪里不好？/ 不正确 / 没有按要求做 / 太长 |
| 运行过工具 | Retrying won’t undo the 2 files it changed. | 重试不会撤销它改动的 2 个文件。 |

## 参考

- Apple，[Human Interface Guidelines: Generative AI](https://developer.apple.com/design/human-interface-guidelines/generative-ai)：完善结果和提供反馈。
- AI Elements，[Message](https://elements.ai-sdk.dev/components/message)：消息下方的操作和分支。
- assistant-ui，[Docs](https://www.assistant-ui.com/docs)：编辑和重新生成时的分支。
- Shape of AI，[AI UX patterns](https://www.shapeof.ai/)：重新生成和分支。仅链接和引用：CC BY-NC-SA。
