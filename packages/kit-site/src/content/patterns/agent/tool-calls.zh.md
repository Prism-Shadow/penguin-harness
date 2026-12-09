## 概述

每次工具调用占一行，用文字说明做了什么，目标用代码字体。连续的读取合成一行。失败的调用自动展开并显示错误。慢的调用显示已运行多久，并能单独取消。

**适用于**

- Agent 读取、编辑、运行或抓取，用户在旁边跟着看。

**不适用于**

- 调用在等用户同意：见[工具审批](/patterns/tool-approval)。
- 用户要介入整次运行：见[中断与重试](/patterns/interrupting)。

## 用到的组件

- [Tool](/docs/components/tool)：一次调用，`ToolHeader`、`ToolTitle`、`ToolDescription`、`ToolContent`，以及用于「取消」的 `ToolAction`。
- [Trace](/docs/components/trace)：一步里的所有调用，可分组。
- [Elapsed Time](/docs/components/elapsed-time)：调用已运行多久。

## 状态

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 开始 | `TOOL_CALL_START`、`TOOL_CALL_ARGS` | 这一行待处理，动词用「正在…」 | `TOOL_CALL_END` |
| 运行中 | `TOOL_CALL_END` | 这一行，10 秒后显示用时和「取消」 | `TOOL_CALL_RESULT` |
| 完成 | `TOOL_CALL_RESULT` | 动词用「…了」，后面跟简短结果（+2 −1、6 个文件） | – |
| 失败 | 带错误的 `TOOL_CALL_RESULT` | 这一行自动展开，显示错误和前几行 | – |
| 已取消 | 客户端取消这次调用 | 「已取消」，运行继续 | – |

## 行为规则

1. 每次调用的标题是动词加目标：「读取了 `src/auth.ts`」「运行了 `npm test`」。绝不显示工具的内部名称或原始 JSON。
2. 运行时用「正在…」，完成后用「…了」。
3. 标题后跟一个简短结果：改了几行、读了几个文件、几个测试失败。
4. 连续的读取和搜索合成一行：「读取了 6 个文件」，展开能看到每一个。
5. 失败的调用自动展开并显示错误，其他的保持收起。
6. 超过 10 秒后，在这一行显示用时和「取消」。「取消」只结束这一次调用。
7. 输入和完整输出都放在这一行里，点开就能看。

## 文案

| 场景 | en | zh |
|---|---|---|
| 读取 | Read `{path}` | 读取了 `{path}` |
| 分组 | Read 6 files | 读取了 6 个文件 |
| 编辑 | Edited `{path}` | 编辑了 `{path}` |
| 运行 | Running `{cmd}` / Ran `{cmd}` | 正在运行 `{cmd}` / 运行了 `{cmd}` |
| 失败 | 1 test failed | 1 个测试失败 |
| 取消 | Cancel | 取消 |
| 已取消 | Cancelled | 已取消 |

## 参考

- Claude Code，[Interactive mode](https://code.claude.com/docs/en/interactive-mode)：工具调用逐行显示，Ctrl+O 展开对话记录。
- Visual Studio Code，[Use tools with agents](https://code.visualstudio.com/docs/agents/run/tools)：每次调用可折叠，带输入和输出。
- Cursor，[Agent overview](https://cursor.com/docs/agent/overview)：工具调用直接显示在对话里。该地址现在会跳转到 Cursor 的新文档。
