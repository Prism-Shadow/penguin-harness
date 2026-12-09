## 概述

Agent 改动任何东西之前，先提出计划：步骤，以及这些步骤会改的文件。用户可以直接改、附上意见退回，或批准；每个批准按钮都写明 Agent 接下来怎么运行。修改后的计划标出改了什么。运行时，在计划自己的步骤上逐项打勾。

**适用于**

- 任务涉及多个文件或多个步骤，用户想先就做法达成一致。

**不适用于**

- 任务只是一处小改动：让 Agent 直接改，再审阅改动，见[审阅与撤销](/patterns/review-and-undo)。
- Agent 要用户在几个选项里选：用[问卷 Questionnaire](/docs/components/questionnaire)。

## 用到的组件

- [Plan](/docs/components/plan)：`PlanHeader`、`PlanSteps`、`PlanStep`、`PlanProgress`。
- [Badge](/docs/components/badge)：修改后步骤上的「新增」和「已修改」。
- 胶囊形 [Button](/docs/components/button)，以及表示 Ctrl+G 的 [Kbd](/docs/components/kbd)。

## 待批准（主图的各部分）

1. 步骤
2. 将改动的文件
3. 批准之前什么都不改
4. 编辑、继续规划，或批准并选好接下来怎么运行

## 状态

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 规划中 | `RUN_STARTED`、只读的 `TOOL_CALL_*` | 读取，以及逐步出现的计划 | 计划完成 |
| 待批准 | 带计划的 `STATE_SNAPSHOT`、带中断结果的 `RUN_FINISHED` | 步骤、文件、「批准之前不会改动任何文件。」、按钮 | 用户操作 |
| 已修改 | `STATE_DELTA` | 「第 2 版」、它回应的意见、步骤上的「新增」「已修改」 | 用户操作 |
| 运行中 | `RUN_STARTED`（继续）、`STEP_STARTED`、`STEP_FINISHED` | `PlanProgress`，当前步骤运行中，完成的打勾 | 全部步骤完成 |

## 行为规则

1. 计划模式下 Agent 只读。批准之前，不运行任何会改动内容的编辑或命令。
2. 改动之前，先列出步骤，再列出每一步会改的文件。
3. 用户可以把计划当文本直接改（Ctrl+G），也可以附上意见继续规划。
4. 每个批准按钮都写明 Agent 接下来怎么运行：「批准，编辑前询问」或「批准，放行编辑」。绝不只写「确定」。
5. Agent 修改计划时，标上版本号，引用它回应的意见，并把步骤标为「新增」或「已修改」。
6. 批准之后计划留在视野里，步骤完成一项勾一项。Agent 偏离计划时，在计划里说明。

## 文案

| 场景 | en | zh |
|---|---|---|
| 文件 | Will change | 将改动 |
| 尚未改动 | Nothing changes until you approve. | 批准之前不会改动任何文件。 |
| 按钮 | Edit ⌃G / Keep planning / Approve, ask before edits / Approve, allow edits | 编辑 ⌃G / 继续规划 / 批准，编辑前询问 / 批准，放行编辑 |
| 已修改 | Version 2 · Revised after your comment: “{comment}” | 第 2 版 · 按你的意见修改：“{comment}” |
| 步骤标记 | New / Changed | 新增 / 已修改 |
| 进度 | 1 of 3 done | 已完成 1/3 |

## 参考

- Claude Code，[Permission modes](https://code.claude.com/docs/en/permission-modes)：计划模式；批准选项有 “Yes, and use auto mode”“Yes, manually approve edits” 和 “No, keep planning”；Ctrl+G 编辑计划。
- Visual Studio Code，[Planning](https://code.visualstudio.com/docs/agents/run/planning)：先提计划再实现的规划 Agent。
- Cursor，[Plan mode](https://cursor.com/docs/agent/plan-mode)：动手前可编辑的计划。该地址现在会跳转到 Cursor 的新文档。
