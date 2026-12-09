## 概述

用户可以把正在运行的任务转到后台，自己接着做别的。等用户处理的任务会在会话列表、应用角标或标签页标题上标出来，并通知一次。用户回来时，已完成的任务先展示改了什么，而不是从第一步开始。

**适用于**

- 任务要跑好几分钟，用户离开去做别的事：同一个应用、另一个应用，或另一台设备。

**不适用于**

- 任务几秒就完：留在对话里。
- 你在决定用多大动静告诉用户：见[通知](/patterns/notification-hierarchy)。

## 用到的组件

- [Status](/docs/components/status)：每一行的运行中、需要你处理、已完成、失败。
- [Changes](/docs/components/changes)：已完成任务改动的文件。
- [Card](/docs/components/card)：摘要。
- [Toast](/docs/components/toast)：网页端标签页开着但不在前台时。

## 状态

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 运行中 | `RUN_STARTED`、`STEP_*` | 这一行运行中，显示用时 | 运行等待、结束或失败 |
| 需要你处理 | 带中断结果的 `RUN_FINISHED` | 这一行标为「需要你处理」；应用角标计数；通知一次 | 用户回应 |
| 已完成 | `RUN_FINISHED` | 这一行标为已完成；通知一次；摘要 | 用户打开 |
| 失败 | `RUN_ERROR` | 这一行标为失败，附错误；通知一次 | 用户打开 |

## 行为规则

1. 任何正在运行的任务都能转到后台（Ctrl+B），并继续运行。
2. 后台任务列表用文字写明状态：运行中 · 12 分钟、需要你处理、已完成、失败。
3. 等用户的任务标为「需要你处理」，绝不显示成仍在运行。在应用角标（桌面端）或标签页标题（网页端）上计数。
4. 只在任务需要用户、完成或失败时通知，绝不为某一步通知。
5. 桌面端用系统通知。网页端改标签页标题，标签页开着时再显示 Toast。开启浏览器通知前先征得同意。
6. 通知写明任务需要什么：「允许 `npm publish` 吗？」。点开直接定位到那个提问。
7. 打开已完成的任务时先显示摘要：改动的文件、跑过的检查、「审阅改动」。步骤收起放在下面。

## 文案

| 场景 | en | zh |
|---|---|---|
| 转到后台 | Run in background ⌃B | 转到后台 ⌃B |
| 行状态 | Running · 12 min / Needs you / Finished / Failed | 运行中 · 12 分钟 / 需要你处理 / 已完成 / 失败 |
| 通知标题 | “{task}” needs you | 「{task}」需要你处理 |
| 通知正文 | Allow `{cmd}`? | 是否允许 `{cmd}`？ |
| 标签页标题 | (1) Needs you · {task} | (1) 需要你处理 · {task} |
| 摘要：完成 | Finished in 14 min | 已完成，用时 14 分钟 |
| 摘要：文件 | 3 files changed | 改动了 3 个文件 |
| 摘要：检查 | All 24 tests pass | 24 个测试全部通过 |
| 摘要操作 | Show all 86 steps / Review changes | 显示全部 86 步 / 审阅改动 |

## 参考

- Claude Code，[Interactive mode](https://code.claude.com/docs/en/interactive-mode)：Ctrl+B 把命令或 Agent 转到后台。
- Claude Code，[Agent view](https://code.claude.com/docs/en/agent-view)：Working、Needs input、Idle、Completed、Failed、Stopped。
- Claude Code，[Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web)：离开后仍继续运行的任务。
- Visual Studio Code，[Agents overview](https://code.visualstudio.com/docs/agents/overview)：会话需要确认时发系统通知；会话列表上的角标。
- Cursor，[Background agents](https://cursor.com/docs/background-agent)：在远端运行并回报的 Agent。
