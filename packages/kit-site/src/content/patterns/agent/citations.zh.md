## 概述

Agent 的结论来自它读过的文件和抓取过的网页。每个结论后面紧跟一个带编号的标注，点开就是来源。代码按文件和行号引用，打开后跳到那一行；网页按标题和网站引用。所有来源在回答下方各列一次，编号与正文一致。

**适用于**

- Agent 陈述的事实来自代码库、文档或网页。

**不适用于**

- 你只是列出 Agent 读了什么，没有对应到结论：那是工具调用行（[工具结果](/patterns/tool-results)）。
- 你在报告 Agent 运行过的检查：见[验证](/patterns/verification)。

## 用到的组件

- [Citation](/docs/components/citation)：带编号的标注及其打开的卡片。
- [Trace](/docs/components/trace)：回答下方可收起的来源列表。
- [Markdown](/docs/components/markdown)：渲染后回答里的标注。

## 状态

| 状态 | 触发 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 流式输出 | 带标注的 `TEXT_MESSAGE_CONTENT` | 标注一输出就带编号出现 | — |
| 已解析 | 来源已知 | 标注打开卡片：网站或路径、标题、引用的原文 | — |
| 来源不可用 | 文件已改动或网页已失效 | 卡片里说明，并保留引用的原文 | — |

AG-UI 没有引用事件：把来源随消息发送，或作为一项活动发送，由客户端按编号对应到标注。

## 行为规则

1. 标注紧跟在它支持的结论后面，放在结束这个结论的标点之前。
2. 来源按首次出现的顺序编号。同一来源再次引用时沿用原编号。
3. 代码按路径和行号引用（`src/auth/token.ts:12`），或行号范围（`:12-18`）。打开后跳到编辑器或文件视图里的那一行。
4. 网页按标题和网站引用（会话与 Token · docs.acme.dev）。不要只放链接，也不要写「这里」「这个页面」。
5. 卡片显示结论所依据的那一行或那一段原文，而不只是标题。
6. 在回答下方列出所有来源，每个一次，默认收起，编号相同。
7. 不要引用 Agent 在本会话里没读过的来源。来自模型自身知识的结论不加标注。
8. 如果文件在 Agent 读取后改动过，在卡片里说明，并保留它当时读到的内容。

## 文案

| 时刻 | en | zh |
|---|---|---|
| 标注的读屏内容 | Source `{index}` | 来源 `{index}` |
| 来源列表 | `{count}` sources | `{count}` 个来源 |
| 文件已改动 | This file changed after it was read. | 读取后这个文件已改动。 |
| 网页已失效 | This page is no longer available. | 这个网页已无法访问。 |

## 参考

- AI Elements，[Inline Citation](https://ui.shadcn.com/docs/ai-elements/inline-citation) 和 [Sources](https://ui.shadcn.com/docs/ai-elements/sources)：标注和来源列表。
- Shape of AI，[Citations](https://www.shapeof.ai/patterns/citations)：把结论与来源对应起来。仅链接和引用：其内容采用 CC BY-NC-SA 许可。
