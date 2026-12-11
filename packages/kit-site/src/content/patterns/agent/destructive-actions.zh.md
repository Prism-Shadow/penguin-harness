## 概述

在问「确定吗？」之前，先问这个操作能不能撤销。能撤销，就立即执行并提供「撤销」：确认对话框会拖慢每一次操作，而它要防的失误「撤销」已经能补救。不能撤销，就用警示对话框确认一次，写明会失去多少，并在按钮上写明操作。只有一次会失去很多东西时（一个工作区、一个 Project 的所有会话），才要求输入名称。

**适用于**

- 用户删除、移除、重置、吊销或覆盖某样东西。

**不适用于**

- Agent 请求执行某个操作：那是对话记录里的一次决定，见[工具审批](/patterns/tool-approval)。
- 离开有未保存修改的表单：那是关于修改的对话框，不是关于删除。

## 用到的组件

- 带「撤销」操作的 [Toast](/docs/components/toast)：可以撤销的操作。
- [警示对话框 Alert dialog](/docs/components/alert-dialog)：`AlertDialogTitle`、`AlertDialogDescription`、`AlertDialogCancel`、`AlertDialogAction variant="destructive"`。
- [字段 Field](/docs/components/field) 与[输入框 Input](/docs/components/input)：警示对话框里用来输入名称。
- `variant="destructive"` 的[按钮 Button](/docs/components/button)：当它是所在视图的主要操作时，作为触发按钮。

## 状态

| 操作 | 是否先确认 | 之后 |
|---|---|---|
| 可以撤销（归档、从列表中移除、移到回收站） | 否 | 带「撤销」的 Toast，保留 10 秒；也可以到它去的地方恢复 |
| 不能撤销，单个条目 | 警示对话框，写明会失去多少 | 结果不在视线内时，发一条安静的 Toast |
| 不能撤销，一次失去很多（工作区、Project、超过 10 个条目、与他人共用的东西） | 警示对话框，并输入名称 | Toast；共用的东西要通知其他人 |

## 行为规则

1. 操作可以撤销时，立即执行，并显示带「撤销」的 Toast（`duration: 10000`），不要先确认。以第一条匹配的为准：可撤销 → Toast；不可撤销且影响很大 → 输入名称确认；不可撤销 → 警示对话框。
2. 能把操作做成可撤销（归档、保留 30 天的回收站），就不要靠确认对话框。
3. 不能撤销时，用 `AlertDialog` 确认。标题是带动词和名称的问句：「删除『起草 0.3 的发布说明』？」。描述写明会失去多少（「它的 48 条消息和 3 个检查点都会被删除」），并以「无法恢复」结尾。
4. 确认按钮写明动作和对象（「删除会话」），用 `variant="destructive"`，「取消」放在它前面。不要写「是」「否」或「确定」。
5. 对话框打开时，焦点绝不放在危险按钮上，这样打开后立刻按 Enter 不会误删。需要输入名称时，焦点放在输入框；否则放在对话框本身（DESIGN.md §Focus and state）。Esc 和「取消」都只关闭对话框。
6. 只有一次会失去很多时，才要求输入名称：工作区、Project、超过 10 个条目，或其他人也在用的东西。在标签里用等宽字体写出要输入的名称，名称一致时才启用危险按钮。
7. 删除单个普通条目时不要求输入名称：这只会让人习惯不看内容就照着输入。
8. 批量操作把数量写进标题（「删除 `{count}` 个会话？」），不要只写在描述里。
9. 操作完成后，把焦点移到列表中的下一项；列表空了就移到列表上。
10. 同一个操作不要确认两次，也不要事后确认（「已删除。确定吗？」）。

## 文案

| 场景 | en | zh |
|---|---|---|
| 可撤销 | Archived “`{name}`” · Undo | 已归档「`{name}`」 · 撤销 |
| 确认标题 | Delete “`{name}`”? | 删除「`{name}`」？ |
| 确认描述 | Its 48 messages and 3 checkpoints will be deleted. This can’t be undone. | 它的 48 条消息和 3 个检查点都会被删除，无法恢复。 |
| 确认按钮 | Delete session | 删除会话 |
| 批量标题 | Delete `{count}` sessions? | 删除 `{count}` 个会话？ |
| 输入名称确认 | Type `{name}` to confirm | 输入 `{name}` 以确认 |
| Project 描述 | Its 4 sessions, their messages and every checkpoint will be deleted. | 其中的 4 个会话、它们的消息和所有检查点都会被删除。 |

## 参考

- Carbon Design System，[Dialogs](https://carbondesignsystem.com/patterns/dialog-pattern/)：危险对话框、在按钮上写明操作、高影响删除时输入名称确认。
- GitHub Docs，[Deleting a repository](https://docs.github.com/en/repositories/creating-and-managing-repositories/deleting-a-repository)：删除仓库要输入仓库名。
- Nielsen Norman Group，[Confirmation dialogs can prevent user errors (if not overused)](https://www.nngroup.com/articles/confirmation-dialog/)。
