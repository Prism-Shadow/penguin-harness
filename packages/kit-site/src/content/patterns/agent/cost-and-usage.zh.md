## 概述

输入框旁显示本会话目前花了多少，对照用户设的上限。到 80% 时数字提醒一次。到达上限时，运行在两步之间暂停，保留已做的工作，再问用户要不要继续花。按工具和子 Agent 拆分的明细说明钱花在了哪里。

**适用于**

- 运行按用量计费，用户或团队设了上限。

**不适用于**

- 要显示上下文窗口用了多少：见[上下文 Context](/docs/components/context)。
- 用量是包月且没有上限：改在设置里显示套餐额度。

## 用到的组件

- [Prompt Input](/docs/components/prompt-input)：发送按钮旁的费用，用等宽数字。
- [Alert](/docs/components/alert) 和胶囊形 [Button](/docs/components/button)：到达上限时的暂停。
- [Usage Bar](/docs/components/usage-bar)：按工具和子 Agent 拆分的费用。

## 状态

每个状态下用户看到什么，对应驱动它的 [AG-UI 事件](https://docs.ag-ui.com/concepts/events)。

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 运行中 | `RUN_STARTED`，每步之后一个 `CUSTOM`（`name: "usage"`） | `$0.42 / $2.00`，每步后更新 | 到 80% |
| 接近上限 | 同上 | 费用前加提醒图标，数字改用前景色 | 到上限 |
| 到达上限 | 某一步之后带中断结果的 `RUN_FINISHED` | 「已在 $2.00 上限处暂停」、保留了什么、「到此为止」和「上限提到 $4.00 并继续」 | 用户决定 |
| 已提高 | `RUN_STARTED`（继续） | 新的上限 | – |
| 已结束 | – | 运行结束，工作保留 | – |

## 行为规则

1. 在输入框旁显示本会话目前的费用，对照上限，用账户的币种和等宽数字。每步之后更新，不逐个 Token 更新。
2. 到上限的 80% 时，在数字前加提醒图标。只提醒一次，不弹对话框，运行照常继续。
3. 到达上限时，等当前这一步做完再暂停。绝不在编辑或命令进行到一半时停下。
4. 暂停时写明保留了什么，并提供「到此为止」和写明新金额的提高选项：「上限提到 $4.00 并继续」。
5. 提高上限只对本会话生效，除非用户去设置里改。
6. 按回复与思考、每个工具、每个子 Agent 拆分费用，并写明金额。
7. 组织设的上限要说明来源，只有管理员能提高。

## 文案

| 场景 | en | zh |
|---|---|---|
| 费用 | $0.42 / $2.00 | $0.42 / $2.00 |
| 接近上限 | Near the limit | 接近上限 |
| 已暂停 | Paused at your $2.00 limit | 已在 $2.00 上限处暂停 |
| 保留 | The run paused after its last step. The 3 edits so far are kept. | 运行在上一步结束后暂停，之前的 3 处编辑都保留。 |
| 操作 | End here / Raise to $4.00 and continue | 到此为止 / 上限提到 $4.00 并继续 |
| 明细 | This session / Replies and thinking / Bash / File reads / Sub-agent “Researcher” | 本会话 / 回复与思考 / Bash / 读取文件 / 子 Agent「Researcher」 |
| 组织上限 | Your organization’s limit. Ask an admin to raise it. | 这是组织设的上限，请联系管理员提高。 |

## 参考

- Claude Code，[Costs](https://code.claude.com/docs/en/costs)：`/usage` 显示本会话的估算费用，订阅套餐下还会按技能、子 Agent、插件和 MCP Server 显示用量占比。
- Claude Code，[CLI reference](https://code.claude.com/docs/en/cli-reference)：`--max-budget-usd` 为 print 模式下的一次运行设花费上限。
- Claude Code，[Status line](https://code.claude.com/docs/en/statusline)：状态栏里的会话费用。
- Visual Studio Code，[Optimize usage](https://code.visualstudio.com/docs/agents/guides/optimize-usage)：每月的 AI 额度，以及怎样少花一些。
