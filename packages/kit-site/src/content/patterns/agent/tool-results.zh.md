## 概述

Agent 的一轮工作大多是工具调用：读取、搜索、命令、编辑。每次调用在对话里留下一行，写明运行了什么、结果如何，展开后是输入和输出。同类调用合成一行，失败的调用保持展开，只有需要用户操作的结果（比如待审查的改动）才画成卡片。

**适用于**

- 你在对话记录里渲染工具调用。
- 你在决定某个工具的结果要不要单独画成卡片。

**不适用于**

- 调用在等用户同意：见[工具审批](/patterns/tool-approval)。
- 工具启动了另一个 Agent：见[子 Agent](/patterns/subagents)。

## 用到的组件

- [Tool](/docs/components/tool)：一次调用占一行，展开后是输入和输出。
- [Trace](/docs/components/trace)：本轮的各行，以及把几次调用合成一行的分组行。
- [Code Block](/docs/components/code-block)：原样显示输出。
- [Changes](/docs/components/changes)：改动文件的卡片。

## 状态

对应 [AG-UI 事件](https://docs.ag-ui.com/concepts/events)。

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 参数传输中 | `TOOL_CALL_START`、`TOOL_CALL_ARGS` | 这一行显示待处理，带工具名 | `TOOL_CALL_END` |
| 运行中 | `TOOL_CALL_END` | 这一行有微光效果；超过 2 秒显示计时 | `TOOL_CALL_RESULT` |
| 已完成 | `TOOL_CALL_RESULT` | 这一行改为过去时，带简短结果（「24 个通过」），收起 | — |
| 失败 | `content` 报告错误的 `TOOL_CALL_RESULT` | 这一行用正文颜色并带失败标记，展开显示输出 | — |
| 已拒绝 | 用户或规则拒绝了它 | 见[工具审批](/patterns/tool-approval) | — |
| 需要用户处理的结果 | 结果带卡片的工具返回 `TOOL_CALL_RESULT` | 这一行下方出现卡片 | 用户处理完 |

## 行为规则

调用行：

1. 每次调用一行：完成后用过去时的动词（运行了、读取了、编辑了、搜索了），对象用代码字体。不要只写工具的内部名称。
2. 工具给出结果时，在行后附简短结果：「24 个通过」「3 处匹配」「+12 −3」。
3. 连续的同类调用（读取、搜索、列目录）合成一行并计数：「读取了 6 个文件」。展开后每次调用一行。
4. 失败、编辑和改变了状态的命令都不合并进分组。

输出：

5. 输出按工具原样显示在代码区里，不要转述。过长的输出只保留开头和结尾几行，注明省略了多少行，并提供查看全部的方法。
6. 失败的调用保持展开并显示输出；成功的调用默认收起。
7. 展开时显示完整输入：完整的命令、路径或查询。

卡片：

8. 只有需要用户操作的结果才画成卡片：待审查的文件、可打开的预览、要做的选择。其他都保持为一行。
9. 卡片有标题，操作最多两个，放在末尾。卡片不重复上方那一行已经说过的内容。
10. Agent 对结果的说明写在各行之后，不放进卡片里。

## 文案

| 时刻 | en | zh |
|---|---|---|
| 命令，完成 | Ran `{command}` | 运行了 `{command}` |
| 命令，运行中 | Running `{command}` | 正在运行 `{command}` |
| 命令，运行后失败 | Ran `{command}` · {outcome} (1 failed) | 运行了 `{command}` · {outcome}（1 个失败） |
| 命令，无法启动 | Couldn’t run `{command}` | 无法运行 `{command}` |
| 读取，合并 | Read {count} files | 读取了 {count} 个文件 |
| 搜索，合并 | Searched {count} times | 搜索了 {count} 次 |
| 编辑 | Edited `{path}` | 编辑了 `{path}` |
| 输出被截断 | {count} more lines | 还有 {count} 行 |
| 改动卡片 | {count} files changed · Review | 改动了 {count} 个文件 · 审查 |

## 参考

- OpenAI，[Apps SDK UI guidelines](https://developers.openai.com/apps-sdk/concepts/ui-guidelines)：只有可视交互确实有帮助时才用行内卡片；操作最多两个；不写与卡片重复的内容。
- AI Elements，[Tool](https://elements.ai-sdk.dev/components/tool)：工具行及其状态。
- AG-UI，[Events](https://docs.ag-ui.com/concepts/events)：工具调用事件。
- SetProduct，[AI agent UI design patterns](https://www.setproduct.com/blog/ai-agent-ui-design-patterns)：工具卡片和步骤记录。
