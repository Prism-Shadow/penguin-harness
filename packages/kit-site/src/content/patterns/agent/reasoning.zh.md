## 概述

有些模型在回答前会先思考。思考内容先流式输出，可能持续好几分钟，但它不是回答。它只占安静的一行，带实时计时，内容以次要文字在下方流式显示，开始回答后收起为「思考了 12s」。模型不公开思考内容时，这一行会直接说明。

**适用于**

- 模型流式输出思考内容（`REASONING_*` 事件），或报告它思考过但不公开内容。

**不适用于**

- Agent 说明自己接下来要做什么（「我来运行测试」）：那是回答的一部分。
- 你在展示需要用户批准的计划：那是计划，不是思考过程。

## 用到的组件

- [Reasoning](/docs/components/reasoning)：这一行、计时、自动收起，以及次要颜色、缩进的内容。
- [Trace](/docs/components/trace)：这一行与本轮的工具调用排在一起。

## 状态

对应 [AG-UI 事件](https://docs.ag-ui.com/concepts/events)。`THINKING_*` 事件已弃用，由下面这些替代。

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 思考中 | `REASONING_START`、`REASONING_MESSAGE_START`、`REASONING_MESSAGE_CONTENT` | 「思考中」带实时计时，展开，内容在下方流式显示 | `REASONING_MESSAGE_END` |
| 回答中 | `REASONING_END`，随后 `TEXT_MESSAGE_START` | 这一行收起为「思考了 12s」 | — |
| 已展开 | 用户展开 | 完整的思考内容，次要颜色并缩进，位于回答上方 | 用户收起 |
| 不公开 | `REASONING_ENCRYPTED_VALUE`，或只有思考 Token 没有内容 | 「思考了 12s」，展开后一句话说明模型不公开思考内容 | — |
| 已停止 | 思考时运行被停止 | 「思考了 12s」，保留已经输出的内容 | — |

## 行为规则

1. 思考内容流式输出时展开这一行，并实时计时：让用户看到正在工作。
2. 开始回答一秒后自动收起。如果用户自己展开或收起过，就保持用户的设置。
3. 收起后的这一行写明用时：「思考了 12s」。不到一秒写「简单思考了一下」。
4. 思考内容用次要颜色，缩进在这一行下方，不用回答的样式，也不放进回答的气泡里。
5. 复制、导出和下一次提示词都不包含思考内容，除非用户要求。
6. 模型不公开思考内容时，保留这一行和用时，展开后用一句话说明。不要显示空白面板或编造内容。
7. 思考中途运行停止时，保留已输出的内容和用时。停止后不再显示加载图标。
8. 每段思考各占一行。模型在两次工具调用之间思考时，每段各有一行，按顺序与调用排在一起。

## 文案

| 时刻 | en | zh |
|---|---|---|
| 流式输出 | Thinking | 思考中 |
| 收起 | Thought for `{duration}` | 思考了 `{duration}` |
| 不到一秒 | Thought briefly | 简单思考了一下 |
| 不公开 | This model doesn’t share its thinking. | 这个模型不公开思考内容。 |

## 参考

- AI Elements，[Reasoning](https://ui.shadcn.com/docs/ai-elements/reasoning) 和 [Chain of Thought](https://ui.shadcn.com/docs/ai-elements/chain-of-thought)：这一行、流式输出时自动展开、结束后自动收起。
- AG-UI，[Events](https://docs.ag-ui.com/concepts/events)：`ReasoningStart`、`ReasoningMessageContent`、`ReasoningEnd` 和 `ReasoningEncryptedValue`。
- Shape of AI，[Stream of Thought](https://www.shapeof.ai/patterns/stream-of-thought)：展示思考过程而不与回答混淆。仅链接和引用：其内容采用 CC BY-NC-SA 许可。
