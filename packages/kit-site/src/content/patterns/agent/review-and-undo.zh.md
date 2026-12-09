## 概述

Agent 完成后，用户先看到改了什么：文件和它们的 Diff。用户可以逐个文件保留或撤销，也可以一次全部处理。每条消息处都是一个检查点；回退到那里可以恢复代码、对话或两者，回退前先列出撤不回的操作。

**适用于**

- Agent 改了文件，由用户决定留下什么。

**不适用于**

- 什么都没改：显示回复即可。
- 改动还没做：见[计划预览](/patterns/plan-preview)。

## 用到的组件

- [Changes](/docs/components/changes) 和 `ChangesAction`：改动的文件、「全部撤销」和「全部保留」。
- [Diff](/docs/components/diff) 和 `DiffActions`：单个文件的补丁、「撤销」和「保留」。
- [Message](/docs/components/message)：消息旁检查点的回退按钮。
- [Dropdown Menu](/docs/components/dropdown-menu)：回退选项和提醒。

## 主图的各部分

1. 先列出改动的文件
2. 逐个文件保留或撤销
3. 每条消息处都有检查点
4. 回退撤不回的操作

## 状态

| 状态 | AG-UI 事件 | 界面上显示 | 何时结束 |
|---|---|---|---|
| 改动待处理 | `RUN_FINISHED` | 先 Changes，再各个 Diff，最后是 Agent 的总结 | 每个文件都已保留或撤销 |
| 已保留 | 客户端操作 | 文件标为「已保留」 | – |
| 已撤销 | 客户端操作 | 文件已恢复，标为「已撤销」 | – |
| 回退中 | 客户端在检查点上操作 | 选项，以及撤不回的操作 | 用户选一项，或关闭 |
| 已回退 | `MESSAGES_SNAPSHOT`、`STATE_SNAPSHOT` | 对话和/或代码回到那条消息时的样子 | – |

## 行为规则

1. 先列出改动的文件和行数，再列每个 Diff，最后才是 Agent 的总结。
2. 每个文件都提供「保留」和「撤销」，另有「全部保留」和「全部撤销」。「撤销」把文件恢复到 Agent 编辑之前，而不是用户编辑之前。
3. 未审阅的改动留在磁盘上并标为未审阅，直到用户决定。绝不藏起来。
4. 每条消息都是一个检查点。回退提供：恢复代码和对话、只恢复代码、只恢复对话。
5. 回退之前，列出它撤不回的：运行过的命令（它们对文件的影响不在跟踪范围内）、推送、已发出的消息和部署。
6. 回退会保留用户在检查点之后自己做的编辑，或者先提醒会覆盖它们。

## 文案

| 场景 | en | zh |
|---|---|---|
| 标题栏 | 3 files changed · Undo all / Keep all | 改动了 3 个文件 · 全部撤销 / 全部保留 |
| 单个文件 | Undo / Keep | 撤销 / 保留 |
| 处理后 | Kept / Undone | 已保留 / 已撤销 |
| 回退标题 | Rewind to before this message | 回退到这条消息之前 |
| 选项 | Restore code and conversation / Restore code only / Restore conversation only | 恢复代码和对话 / 只恢复代码 / 只恢复对话 |
| 撤不回 | Can’t be undone: `{cmd}` ran after this point. | 无法撤销：`{cmd}` 已在这之后运行。 |

## 参考

- Claude Code，[Checkpointing](https://code.claude.com/docs/en/checkpointing)：`/rewind` 可恢复代码和对话、只恢复对话或只恢复代码，或从那里开始总结；Bash 造成的改动不在跟踪范围内。
- Visual Studio Code，[Review code edits](https://code.visualstudio.com/docs/agents/run/review-code-edits)：按文件、按改动保留或撤销；Restore Checkpoint。
- Cursor，[Checkpoints](https://cursor.com/docs/agent/overview)：Restore Checkpoint 只恢复文件。该地址现在会跳转到 Cursor 的新文档。
