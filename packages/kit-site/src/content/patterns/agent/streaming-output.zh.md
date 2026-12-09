## 概述

只有读者停在末尾时，视图才跟随新内容。一旦往上翻，正在读的内容就不再挪动，「跳到最新」按钮可以把人带回末尾。代码块、日志和 Diff 边收边渲染，不等结束。

**适用于**

- 回复、命令输出或 Diff 要花几秒到几分钟才到齐。

**不适用于**

- 输出一次就到齐：直接渲染。
- 用户只要结果、不看过程：用一行状态，见[工具调用](/patterns/tool-calls)。

## 用到的组件

- [Message Scroller](/docs/components/message-scroller) 和 `MessageScrollerButton`：跟随与跳转。
- [Markdown](/docs/components/markdown) 的 `streaming`：流式输出时先替未闭合的代码块补上结尾。
- [Log View](/docs/components/log-view)：运行中命令的输出，放在固定高度的框里，`highlightLast`。
- [Diff](/docs/components/diff)：边写边显示的补丁。
- [Tool](/docs/components/tool)：装日志的那一行。

## 状态

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 跟随 | `TEXT_MESSAGE_CONTENT`、`TOOL_CALL_ARGS` | 新内容到达时视图停在末尾 | 用户往上翻 |
| 阅读 | 同上 | 视图不动，显示「跳到最新」 | 用户跳回或翻回末尾 |
| 代码块未闭合 | 代码块内的 `TEXT_MESSAGE_CONTENT` | 按代码渲染，暂时闭合 | 代码块结束 |
| 日志运行中 | 每段一个 `CUSTOM`（`name: "tool_output"`） | 在工具行的框里追加，最后一行高亮 | 命令退出时的 `TOOL_CALL_RESULT` |
| Diff 写入中 | 编辑调用的 `TOOL_CALL_ARGS` | 补丁逐渐变长，带「正在写入」 | `TOOL_CALL_END` |

## 行为规则

1. 只有读者离末尾不到一行时才跟随新内容。
2. 读者往上翻时立刻停止跟随，正在读的文字绝不挪动。
3. 下方有新内容时显示「跳到最新」，点了回到跟随。
4. 代码块在流式输出时就按代码渲染：渲染时补上未闭合的结尾，绝不露出原始反引号。
5. 运行中的日志留在工具行里，固定高度、自动换行，最新一行高亮。绝不把长日志贴进回复。
6. Diff 边写边按 Diff 显示，标明仍在写入，写完才提供保留或撤销。
7. 对读屏软件，在每段结束时礼貌播报，不逐个 Token 播报。

## 文案

| 场景 | en | zh |
|---|---|---|
| 跳转 | Jump to latest | 跳到最新 |
| Diff 写入中 | Writing | 正在写入 |
| 日志运行中 | Running `npm test` | 正在运行 `npm test` |

## 参考

- Claude Code，[Fullscreen](https://code.claude.com/docs/en/fullscreen)：往回翻时对话记录保持读者的位置。
- Visual Studio Code，[Chat overview](https://code.visualstudio.com/docs/agents/run/chat-view)：回复流式输出，工具输出可折叠。
- Cursor，[Terminal](https://cursor.com/docs/agent/tools/terminal)：命令输出在对话中流式显示。
