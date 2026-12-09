## 概述

一个 Agent 可以启动其他 Agent，把旁支任务分给它们。用户仍然只面对一个对话，但工作分散在好几个里。用户需要看到有哪些 Agent、谁启动了谁、哪一个在等自己、每个花了多少，以及眼前读到的内容是哪个 Agent 写的。

**适用于**

- Agent 会启动子 Agent，无论并行还是串行。
- 用户在读主 Agent 的对话时，子 Agent 可能发来审批或提问。

**不适用于**

- 工具只是运行一个固定程序然后返回：那是工具调用（[工具结果](/patterns/tool-results)）。
- 几个互不相关的会话并排运行：那是会话列表，不是一次运行。

## 用到的组件

- [Subagent Tree](/docs/components/subagent-tree)：本次运行的所有 Agent，挂在启动它的 Agent 下面，附状态、花费和进入入口。
- [Subagent Chip](/docs/components/subagent-chip)：子 Agent 在父对话里留下的一行。
- [Confirmation](/docs/components/confirmation)：从子 Agent 带上来的审批，写明是谁。
- [Trace](/docs/components/trace)：用户就地展开子 Agent 那一行时，显示它的步骤。

## 状态

对应 [AG-UI 事件](https://docs.ag-ui.com/concepts/events)。

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 已启动 | `SUBAGENT_STARTED`（`subagentRunId`、`name`、`parentSubagentRunId`、`parentToolCallId`） | 树里在父节点下多一行；父对话里在启动它的工具调用处多一个子 Agent 行 | 完成或失败 |
| 运行中 | 子 Agent 自己的文本和工具事件 | 行尾的加载图标；父行汇总这一状态 | `SUBAGENT_FINISHED` 或 `SUBAGENT_ERROR` |
| 等待中 | 带 `outcome: { type: "suspended", interruptIds }` 的 `SUBAGENT_FINISHED`，或子运行内的中断 | 它的行和上面每个收起的行都有警示圆点；审批或提问出现在用户所在的位置，写明是哪个 Agent | 用户作答 |
| 已完成 | 带 `outcome: { type: "success" }` 的 `SUBAGENT_FINISHED` | 没有标记；子 Agent 行显示结果 | — |
| 失败 | `SUBAGENT_ERROR`（`message`、`code`） | 失败标记；父 Agent 的下一步说明它改做什么 | — |
| 已停止 | 用户或父 Agent 停止了它 | 停止标记 | — |

## 行为规则

树：

1. 一次运行的所有 Agent 放在一棵树里，挂在启动它的 Agent（`parentSubagentRunId`）下面。默认展开主 Agent 及其子节点。
2. 用树，不用并排的泳道。泳道只适合用户要比较的、数量固定的并行兄弟节点；即便如此，也保留树作为索引。
3. 每一行都有名字和一个短标签，用来区分同一个 Agent 的两次运行。
4. 父行显示其子树里最紧急的状态：等待中，其次失败、运行中、已停止、已完成（`rollupSubagentStatus`）。收起的行也必须显示下面有审批在等。
5. 选中一行就打开那个 Agent 自己的对话。树保持在旁边可见，并选中这一行。

审批和提问：

6. 把子 Agent 的审批或提问带到用户所在的位置：主 Agent 的对话，以及等待审批的队列。
7. 写明是哪个 Agent：标题里放它的名字和头像（「允许迁移者运行这条命令吗？」），并链接到它的对话。
8. 子 Agent 的审批与主 Agent 按同样的规则决定（[工具审批](/patterns/tool-approval)）。用户保存的规则适用于本次运行的所有 Agent。

归属和花费：

9. 子 Agent 写进主对话的内容都带上它的子 Agent 行。没有标记的文字属于主 Agent。
10. 每个 Agent 的行上显示它的花费和用时，父 Agent 自己的花费与子节点分开。整次运行的合计只在根节点显示一次。
11. 子 Agent 失败时，在它的行上显示失败，并由父 Agent 的下一步说明改做什么。不要因为父 Agent 补救了就隐藏失败。

## 文案

| 时刻 | en | zh |
|---|---|---|
| 树的名称 | Sub-agents | 子 Agent |
| 主 Agent | Lead | 主 Agent |
| 审批标题 | Allow `{agent}` to run this command? | 允许 `{agent}` 运行这条命令吗？ |
| 读屏内容 | `{agent}`, Awaiting approval | `{agent}`，等待审批 |
| 子 Agent 行，等待中 | Waiting for approval | 等待审批 |
| 子 Agent 行，失败 | Failed: `{reason}` | 失败：`{reason}` |
| 打开 | Open `{agent}`’s conversation | 打开 `{agent}` 的对话 |
| 合计 | Total `{cost}` | 合计 `{cost}` |

## 参考

- AG-UI，[Events](https://docs.ag-ui.com/concepts/events)：`SubagentStarted`、`SubagentFinished`（含 suspended 结果）和 `SubagentError`。
- Claude Code，[Subagents](https://code.claude.com/docs/en/sub-agents)：有独立上下文的子 Agent，前台和后台运行，以及权限。
- Visual Studio Code，[Subagents](https://code.visualstudio.com/docs/copilot/chat/subagents)：从对话里运行子 Agent 及其结果。
- SetProduct，[AI agent UI design patterns](https://www.setproduct.com/blog/ai-agent-ui-design-patterns)：交接和后台工作。
