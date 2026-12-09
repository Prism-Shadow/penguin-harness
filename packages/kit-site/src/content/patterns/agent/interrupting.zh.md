## 概述

介入一次运行有五种方式，各有各的控件。停止（Esc）结束运行，保留已做的。引导是发一条消息，Agent 在下一步读到。取消只结束一次很慢的调用，运行继续。重新连接后，运行从当前位置接着走，期间运行过的内容会标出来。重试从失败的那一步重新开始。每种方式都留下一行字，说明保留了什么。

**适用于**

- Agent 一次运行超过几秒，用户可能想改变方向。

**不适用于**

- Agent 在等用户同意：见[工具审批](/patterns/tool-approval)。
- 用户想撤回已经做了的：见[审阅与撤销](/patterns/review-and-undo)。

## 用到的组件

- [Prompt Input](/docs/components/prompt-input)：`PromptInputSubmit` 配 `status="streaming"` 和 `onStop`。
- [Status](/docs/components/status)：停止后留下的那一行。
- [Message](/docs/components/message)：排队中的消息及其页脚。
- [Tool](/docs/components/tool) 和 `ToolAction`：单次调用上的「取消」；`output-cancelled` 状态。
- [Alert](/docs/components/alert) 及其中的 `AlertBanner`：重试与重新连接。
- [Separator](/docs/components/separator)：用户离开期间运行的内容。

## 状态

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 运行中 | `RUN_STARTED` | 输入框里的停止按钮、「按 Esc 停止」 | 运行结束或被停止 |
| 已停止 | 客户端中止；`RUN_FINISHED` 或 `RUN_ERROR` | 「已停止，已做的编辑保留。」、继续、撤销 | 用户继续或发送 |
| 排队中 | 客户端暂存消息 | 消息变淡，「这一步结束后发送」、立即发送 | `STEP_FINISHED`，然后带着这条消息开始新的运行 |
| 调用已取消 | 客户端取消一次调用；`TOOL_CALL_RESULT` | 那次调用显示「已取消」，运行继续 | – |
| 重新连接中 | 数据流中断 | 横幅：「正在重新连接…」；不重发任何内容 | 数据流恢复 |
| 已重新连接 | `MESSAGES_SNAPSHOT` 或 `STATE_SNAPSHOT` | 「你离开期间 · 3 步」，只标一次 | – |
| 失败 | `RUN_ERROR` | 错误、保留了什么、重试 | 用户重试 |

## 行为规则

停止：

1. 按 Esc 或停止按钮立刻停止运行。当前调用被取消，已完成的调用保留。
2. 停止后留下的那一行写明保留了什么：「已停止，已做的编辑保留。」，并提供「继续」和「撤销这处编辑」。
3. 只有运行时能把一步停住并原样恢复时，才提供「暂停」。否则「停止」加「继续」就是暂停。

引导：

4. Agent 工作时发的消息，要等当前这一步结束。在对话里显示为排队中：变淡，写「这一步结束后发送」。
5. 提供「立即发送」：停掉当前这一步并发送。用户可以修改或删除排队中的消息。

取消单次调用：

6. 调用超过 10 秒后，在它那一行显示「取消」。「取消」只结束这一次调用，Agent 会被告知并继续。

重新连接：

7. 连接断开时说明情况，屏幕上的内容保持不动。绝不重发最后一条消息。
8. 重新连接后，取回期间运行的内容并标一次：「你离开期间 · 3 步」。绝不再运行一遍。

重试：

9. 运行失败时，用平实的话说明原因，以及保留了什么。「重试」从失败的那一步开始。
10. 模型过载或被限流时自动重试，逐次延长间隔，最多 3 次，并说明正在重试；之后再问用户。

## 文案

| 场景 | en | zh |
|---|---|---|
| 提示 | Esc to stop | 按 Esc 停止 |
| 已停止 | Stopped. The edit made so far is kept. | 已停止，已做的编辑保留。 |
| 停止后 | Continue / Undo the edit | 继续 / 撤销这处编辑 |
| 排队中 | Sends after this step · Send now | 这一步结束后发送 · 立即发送 |
| 调用已取消 | Cancelled | 已取消 |
| 重新连接中 | Connection lost. Reconnecting… | 连接已断开，正在重新连接… |
| 离开期间 | While you were away · 3 steps | 你离开期间 · 3 步 |
| 失败 | The model is overloaded | 模型当前过载 |
| What was kept | The 2 edits so far are kept. Retry repeats only the failed step. | 之前的 2 处编辑都保留。重试只重做失败的那一步。 |
| Reconnected | Reconnected. | 已重新连接。 |
| 重试 | Retry | 重试 |

## 参考

- Claude Code，[Interactive mode](https://code.claude.com/docs/en/interactive-mode)：Esc 中断；工作时输入的消息会排队；Ctrl+X Ctrl+K 停止后台子 Agent。
- Claude Code，[Sessions](https://code.claude.com/docs/en/sessions)：`--continue` 和 `--resume`。
- Visual Studio Code，[Get the agent back on track](https://code.visualstudio.com/docs/agents/guides/get-agent-back-on-track)：Add to Queue、Steer with Message、Stop and Send；引导会等当前工具调用结束。
- Cursor，[Agent overview](https://cursor.com/docs/agent/overview)：可拖动排序的排队消息；Send now 在下一次工具调用时生效。
