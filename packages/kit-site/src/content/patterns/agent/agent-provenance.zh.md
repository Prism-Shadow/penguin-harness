## 概述

Agent 写的每样东西都带着它的名字：回复、改过的文件、提交。无论提交前还是提交后，用户都分得清哪些是 Agent 做的，哪些是自己做的。

**适用于**

- Agent 写的文字、改的文件或做的提交，和用户自己的工作放在一起。
- 同一个会话或分支里有多个 Agent，或者 Agent 和人一起在改。

**不适用于**

- Agent 只回答问题、什么都不改：回复上的署名就够了，见[消息 Message](/docs/components/message)。
- 要展示每次调用做了什么：见[工具调用](/patterns/tool-calls)。

## 用到的组件

- [Message](/docs/components/message) 和 Bubble：回复，带 Agent 的署名（名字和模型）。
- [Status](/docs/components/status)：Agent 此刻在做什么。
- [Changes](/docs/components/changes)：改动的文件，每个标明 Agent 或你。
- [Badge](/docs/components/badge)：Agent / 你 的标记。

## 状态

每个状态下用户看到什么，对应驱动它的 [AG-UI 事件](https://docs.ag-ui.com/concepts/events)。

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 回复中 | `TEXT_MESSAGE_START`、`TEXT_MESSAGE_CONTENT` | 署名下的回复 | `TEXT_MESSAGE_END` |
| 工作中 | `STEP_STARTED`、`TOOL_CALL_START` | 署名下一行状态：它此刻在做什么 | `STEP_FINISHED` |
| 改了文件 | 写入调用的 `TOOL_CALL_RESULT` | 文件出现在 Changes 里，标为 Agent | 用户也改了它：同时标 Agent 和你 |
| 已提交 | 提交调用的 `TOOL_CALL_RESULT` | 提交带 `Co-authored-by` 尾注，写明 Agent 和模型 | – |

## 行为规则

1. Agent 写的每条回复都带上它的名字和模型。子 Agent 用自己的名字。Agent 的名字不翻译。
2. 工作时，在这个名字下用文字说明它此刻在做什么。
3. 每个改动的文件都标明是谁改的：Agent、你，或两者。标记保留到改动被提交或撤销。
4. Agent 提交时，加上写明 Agent 名字和模型的 `Co-authored-by` 尾注。绝不只以用户的名义提交。
5. Agent 写进用户自己字段里的文字（PR 描述、Issue），在末尾用一行说明。
6. 绝不把 Agent 的产出说成是用户的：不替用户用第一人称说话，不用用户的账号发出未标注的草稿。
7. 用名字和图标标记 Agent，不用颜色，也不用光效：颜色只用来表示状态。

## 文案

| 场景 | en | zh |
|---|---|---|
| 署名（名字，后跟弱化显示的模型） | Fixer  Claude Opus 5.5 | Fixer  Claude Opus 5.5 |
| 工作中 | Running `npm test -- src/auth` | 正在运行 `npm test -- src/auth` |
| 文件标记 | Agent / You | Agent / 你 |
| 改动的文件 | 3 files changed | 改动了 3 个文件 |
| 提交尾注 | `Co-authored-by: Fixer (Claude Opus 5.5) <agent@penguin.ooo>` | 同左，不翻译 |
| Agent 撰写 | Written by Fixer. | 由 Fixer 撰写。 |

## 参考

- Claude Code，[Settings](https://code.claude.com/docs/en/settings)：`attribution.commit` 设置提交里的 `Co-Authored-By` 尾注，`attribution.pr` 设置 PR 描述里的署名行。
- Visual Studio Code，[Review code edits](https://code.visualstudio.com/docs/agents/run/review-code-edits)：Agent 的编辑在编辑器里保持标记，直到保留或撤销。
